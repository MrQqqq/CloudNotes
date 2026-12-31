import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { launch } from './fixture.mjs'
import { insertBook, shelf } from '../src/bookShelf.ts'
import { parseTxt } from '../src/bookFormat.ts'
import { strToU8 } from 'fflate'
import {
  dropBookHighlights,
  highlightNoteBody,
  listHighlights,
  mergeHighlights,
  saveHighlight,
  splitParagraph,
} from '../src/ebookHighlights.ts'
import {
  addReadingTime,
  formatDuration,
  mergeStats,
  readingStreak,
  summarizeStats,
  weekTrend,
} from '../src/ebookStats.ts'
import { collectShelfBackup, restoreShelfBackup } from '../src/ebookBackup.ts'
import { inspectBackup } from '../src/importDoc.ts'
import { missingParts, prepareUpload, loadUpload, sha256Hex } from '../src/ebookUpload.ts'
import { chapterParagraphs, nextParagraph, preferredVoice, speechAvailable, ttsRates } from '../src/ebookTts.ts'

const novel = parseTxt(strToU8('第一章 远山\n青山入梦\n第二章 归途\n小桥流水'), '旅行')

test('划线与批注写入 IndexedDB，重开后仍可按书籍读取，删除书籍时一并清除', async () => {
  const book = await insertBook('reader', 'bk1', novel)
  const saved = await saveHighlight('reader', {
    id: 'hl1',
    bookId: book.id,
    index: 0,
    start: 0,
    end: 4,
    text: '青山入梦',
    color: 'yellow',
    note: '记住这一句',
    stamp: 10,
  })
  assert.equal(saved.color, 'yellow')
  const again = await listHighlights('reader', book.id)
  assert.equal(again.length, 1)
  assert.equal(again[0].note, '记住这一句')
  assert.deepEqual(await listHighlights('other', book.id), [])
  const pieces = splitParagraph('青山入梦', 0, again, 0)
  assert.equal(pieces[0].color, 'yellow')
  const note = highlightNoteBody('旅行', again, novel.chapters)
  assert.match(note, /青山入梦/)
  assert.match(note, /记住这一句/)
  const merged = mergeHighlights(again, [{ ...saved, note: '更新想法', stamp: 20 }])
  assert.equal(merged[0].note, '更新想法')
  await dropBookHighlights('reader', book.id)
  assert.deepEqual(await listHighlights('reader', book.id), [])
})

test('阅读统计汇总今日时长、近七日趋势、连续天数和已读书籍', () => {
  const today = '2026-12-31'
  let stats = { days: [], books: [] }
  stats = addReadingTime(stats, 'bk1', 120000, 40, Date.parse('2026-12-29T12:00:00'))
  stats = addReadingTime(stats, 'bk1', 180000, 70, Date.parse('2026-12-30T12:00:00'))
  stats = addReadingTime(stats, 'bk1', 90000, 100, Date.parse('2026-12-31T12:00:00'))
  const summary = summarizeStats(stats, 1, today)
  assert.equal(summary.todayMs, 90000)
  assert.equal(summary.weekMs, 390000)
  assert.equal(summary.streak, 3)
  assert.equal(summary.finishedBooks, 1)
  assert.equal(weekTrend(stats.days, today).length, 7)
  assert.equal(readingStreak(stats.days, today), 3)
  assert.equal(formatDuration(90000), '1 分钟')
  const merged = mergeStats(stats, {
    days: [{ date: today, ms: 30000 }],
    books: [{ bookId: 'bk1', ms: 1000, lastRead: 1, progress: 10, finished: false }],
  })
  assert.equal(merged.days.find((item) => item.date === today).ms, 90000)
})

test('个人备份预检列出书架、划线和统计，并可写回本机记录', async () => {
  const book = await insertBook('backup', 'bk2', novel)
  await saveHighlight('backup', {
    id: 'hl2',
    bookId: book.id,
    index: 1,
    start: 0,
    end: 4,
    text: '小桥流水',
    color: 'blue',
    note: '',
    stamp: 11,
  })
  const payload = await collectShelfBackup('backup')
  assert.equal(payload.books[0].title, '旅行')
  assert.equal(payload.highlights.length, 1)
  const file = new File(
    [JSON.stringify({ app: 'cloudnotes', version: 1, items: [], shelf: payload })],
    'backup.json',
    { type: 'application/json' },
  )
  const inspected = await inspectBackup(file)
  assert.equal(inspected.preview.books, 1)
  assert.equal(inspected.preview.highlights, 1)
  assert.ok(inspected.preview.bytes > 0)
  assert.ok(inspected.shelf)
  await dropBookHighlights('backup', book.id)
  const restored = await restoreShelfBackup('backup', inspected.shelf)
  assert.equal(restored.books, 1)
  assert.equal((await listHighlights('backup', book.id))[0].text, '小桥流水')
  assert.equal((await shelf('backup'))[0].id, book.id)
})

test('分段上传可查询已收分段，中断后只补传缺失部分并完成入库', async (t) => {
  const { client } = await launch(t)
  const pc = client('电脑')
  await pc.auth()
  const chapters = Array.from({ length: 10 }, (_, i) => ({
    title: '第' + (i + 1) + '章',
    text: '星光下的小路'.repeat(4500),
  }))
  const bytes = Buffer.from(JSON.stringify({ title: '山川', author: '测试', kind: 'EPUB', chapters }))
  const chunk = 512 * 1024
  const parts = Math.ceil(bytes.length / chunk)
  assert.ok(parts >= 2)
  const upload = 'resume1'
  const partBody = (part) => ({
    action: 'part',
    upload,
    part,
    chunk: bytes.subarray(part * chunk, (part + 1) * chunk).toString('base64'),
  })
  await pc.api('library', partBody(0))
  const status = await pc.api('library', { action: 'status', upload })
  assert.deepEqual(status.parts, [0])
  assert.deepEqual(missingParts(parts, status.parts), Array.from({ length: parts - 1 }, (_, i) => i + 1))
  for (let part = 1; part < parts; part++) await pc.api('library', partBody(part))
  const created = await pc.api('library', {
    action: 'commit',
    upload,
    parts,
    reading: { index: 0, ratio: 0, progress: 0, marks: [] },
  })
  assert.equal(created.created, true)
  const again = await pc.api('library', { action: 'status', upload })
  assert.deepEqual(again.parts, [])
})

test('客户端上传中断后再次入库会续传缺失分段', async (t) => {
  const { client } = await launch(t)
  const pc = client('电脑')
  const original = globalThis.fetch
  globalThis.window = Object.assign(new EventTarget(), { setTimeout })
  globalThis.document = new EventTarget()
  globalThis.BroadcastChannel = undefined
  globalThis.fetch = pc.request
  t.after(() => {
    globalThis.fetch = original
  })
  const app = await import('../src/data.ts')
  const local = await import('../src/bookShelf.ts')
  const cloud = await import('../src/libraryClient.ts')
  const { example } = await import('./fixture.mjs')
  await app.signIn({ ...example, mode: 'register' })
  await app.flush()
  await pc.auth('login')
  const space = app.current().space
  const chapters = Array.from({ length: 10 }, (_, i) => ({
    title: '第' + (i + 1) + '章',
    text: '星光下的小路'.repeat(4500),
  }))
  const book = await local.insertBook(space, app.uid(), {
    title: '续传样书',
    author: '测试',
    kind: 'EPUB',
    chapters,
  })
  let partsSent = 0
  globalThis.fetch = async (url, opts) => {
    const body = opts?.body ? JSON.parse(opts.body) : null
    if (body?.action === 'part') {
      partsSent++
      if (partsSent === 2) throw Error('network')
    }
    return pc.request(url, opts)
  }
  await assert.rejects(cloud.uploadBook(space, book, () => {}), /暂未连接|network/)
  const session = await loadUpload(space, book.id)
  assert.ok(session)
  const status = await pc.api('library', { action: 'status', upload: session.upload })
  assert.ok(status.parts.length >= 1)
  globalThis.fetch = pc.request
  const before = partsSent
  await cloud.uploadBook(space, book, () => {})
  assert.ok((await local.shelf(space))[0].cloudId)
  assert.equal(await loadUpload(space, book.id), undefined)
  await app.signOut()
  assert.ok(before >= 2)
})

test('客户端续传会话按摘要复用上传编号，听书段落可顺序前进', async () => {
  const data = new TextEncoder().encode('同一本书的上传内容')
  const first = await prepareUpload('guest', 'bk3', data, () => 'upload-a')
  const second = await prepareUpload('guest', 'bk3', data, () => 'upload-b')
  assert.equal(second.upload, 'upload-a')
  assert.equal((await loadUpload('guest', 'bk3')).digest, await sha256Hex(data))
  const changed = await prepareUpload('guest', 'bk3', new TextEncoder().encode('另一份内容'), () => 'upload-c')
  assert.equal(changed.upload, 'upload-c')
  assert.deepEqual(
    chapterParagraphs('第一段\n\n第二段').map((item) => item.text),
    ['第一段', '第二段'],
  )
  assert.equal(nextParagraph('第一段\n第二段', 0).text, '第二段')
  assert.equal(preferredVoice([{ id: 'v1', name: 'Ting', lang: 'zh-CN' }]), 'v1')
  assert.equal(ttsRates[0], 0.75)
  assert.equal(ttsRates.at(-1), 2)
  assert.equal(typeof speechAvailable(), 'boolean')
})

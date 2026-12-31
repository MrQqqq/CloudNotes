import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { zipSync, strToU8 } from 'fflate'
import { parseEpub, readBook } from '../src/bookFormat.ts'
import {
  mergeReading,
  mergeMarks,
  furtherPoint,
} from '../src/ebookAutoSync.ts'
import { articleTextOffset, mapCompactOffset, renderChapterHtml } from '../src/ebookIllustrations.ts'
import { JSDOM } from 'jsdom'
import { reminderKind } from '../server/teamReminders.mjs'
import { runRestoreDrill } from '../scripts/restore-drill.mjs'
import { launch } from './fixture.mjs'

globalThis.DOMParser = DOMParser

const png = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (ch) => ch.charCodeAt(0),
)

test('EPUB 保留内嵌插图、标题、引用、列表和强调，并去掉脚本与外链图片', async () => {
  const book = zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      '<container><rootfile full-path="OEBPS/content.opf"/></container>',
    ),
    'OEBPS/content.opf': strToU8(
      '<package><metadata><title>画册</title></metadata><manifest><item id="c" href="chapter.xhtml"/><item id="p" href="pic.png" media-type="image/png"/></manifest><spine><itemref idref="c"/></spine></package>',
    ),
    'OEBPS/chapter.xhtml': strToU8(
      '<html><body><h1>出发</h1><p>看见<strong>灯塔</strong>。</p><blockquote>潮水退去。</blockquote><ul><li>带上地图</li></ul><img src="pic.png" alt="灯塔"/><img src="https://example.invalid/x.png"/><script>alert(1)</script></body></html>',
    ),
    'OEBPS/pic.png': png,
  })
  const novel = await parseEpub(book, '画册')
  assert.equal(novel.chapters[0].text.includes('灯塔'), true)
  assert.match(novel.chapters[0].html || '', /<strong>灯塔<\/strong>/)
  assert.match(novel.chapters[0].html || '', /<blockquote>/)
  assert.match(novel.chapters[0].html || '', /<li>带上地图<\/li>/)
  assert.match(novel.chapters[0].html || '', /data-illust="img1"/)
  assert.equal(Object.keys(novel.illustrations || {}).length, 1)
  assert.match(novel.illustrations.img1, /^data:image\/png;base64,/)
  assert.doesNotMatch(novel.chapters[0].html || '', /script|example\.invalid/)
})

test('HTML 书籍保留内嵌 data 图片和段落结构', async () => {
  const html =
    '<html><head><title>手记</title></head><body><h1>海边</h1><p>风<em>很大</em>。</p><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" alt="浪"></body></html>'
  const novel = await readBook(new File([html], 'sea.html'))
  assert.match(novel.chapters[0].html || '', /<em>很大<\/em>/)
  assert.equal(Object.keys(novel.illustrations || {}).length, 1)
})

test('插图正文里的空白节点不会让划线偏移到错误文字', () => {
  const chapterText = '看见灯塔，潮水已经退去。\n把地图放进背包。'
  const html = renderChapterHtml(
    ' <h1>出发</h1> <p>看见<strong>灯塔</strong>，潮水已经退去。</p> <blockquote>把地图放进背包。</blockquote> ',
    {},
    '出发',
  )
  assert.doesNotMatch(html, /<h1>/)
  const dom = new JSDOM('<article><div class="reader-html">' + html + '</div></article>')
  globalThis.document = dom.window.document
  globalThis.NodeFilter = dom.window.NodeFilter
  const article = dom.window.document.querySelector('article')
  const strong = article.querySelector('strong').firstChild
  const compact = articleTextOffset(article, strong, 0)
  const start = mapCompactOffset(chapterText, compact)
  assert.equal(chapterText.slice(start, start + 2), '灯塔')
})

test('阅读进度按更远位置、较高进度和书签并集合并', () => {
  const local = {
    index: 1,
    ratio: 0.2,
    anchor: 4,
    progress: 40,
    stamp: 20,
    marks: [{ id: 'a', index: 1, ratio: 0.2, snippet: '本地' }],
  }
  const remote = {
    index: 2,
    ratio: 0.1,
    anchor: 1,
    progress: 70,
    stamp: 10,
    marks: [{ id: 'b', index: 2, ratio: 0.1, snippet: '云端' }],
  }
  assert.equal(furtherPoint(local, remote).index, 2)
  assert.deepEqual(
    mergeMarks(local.marks, remote.marks).map((mark) => mark.id),
    ['b', 'a'],
  )
  const merged = mergeReading(local, remote)
  assert.equal(merged.index, 2)
  assert.equal(merged.progress, 70)
  assert.equal(merged.marks.length, 2)
})

test('团队提醒区分指派、即将截止和逾期，完成或取消指派后不再保留', async (t) => {
  assert.equal(reminderKind({ assignee: 'u1', status: 'todo', due: '' }, '2026-12-31'), 'assigned')
  assert.equal(reminderKind({ assignee: 'u1', status: 'todo', due: '2026-12-31' }, '2026-12-31'), 'upcoming')
  assert.equal(reminderKind({ assignee: 'u1', status: 'todo', due: '2026-12-30' }, '2026-12-31'), 'overdue')
  assert.equal(reminderKind({ assignee: 'u1', status: 'done', due: '2026-12-30' }, '2026-12-31'), '')
  const { client } = await launch(t)
  const owner = client('桌面')
  const editor = client('手机')
  await owner.auth()
  const bob = await editor.auth('register', { email: 'remind@example.test' })
  const room = (await owner.api('team', { action: 'create', title: '提醒演练' })).id
  await owner.api('team', { action: 'invite', room, email: bob.email, role: 'editor' })
  await editor.api('team', { action: 'answer', room, accept: true })
  await owner.api('team', {
    action: 'task',
    room,
    text: '提交提纲',
    assignee: bob.id,
    due: '2020-01-01',
    status: 'todo',
  })
  const first = await editor.api('team/reminders')
  assert.equal(first.unread, 1)
  assert.equal(first.items[0].kind, 'overdue')
  await editor.api('team/reminders', { ids: [first.items[0].id] })
  assert.equal((await editor.api('team/reminders')).unread, 0)
  const task = (await editor.api('team')).tasks[0]
  await editor.api('team', { action: 'task', room, ...task, status: 'done' })
  assert.equal((await editor.api('team/reminders')).items.length, 0)
})

test('恢复演练可备份、清空并还原带图文档、协作任务和私人书库', async () => {
  const report = await runRestoreDrill()
  assert.equal(report.ok, true)
  assert.ok(report.docs >= 2)
  assert.ok(report.rooms >= 1)
  assert.ok(report.books >= 1)
})

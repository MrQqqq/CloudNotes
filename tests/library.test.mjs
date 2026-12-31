import 'fake-indexeddb/auto'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { launch, example } from './fixture.mjs'

const reading = { index: 0, ratio: 0, progress: 0, marks: [] }
const changes = {
  index: 1,
  ratio: 0.5,
  anchor: 4,
  progress: 75,
  marks: [{ id: 'abc', index: 1, ratio: 0.5, anchor: 4, snippet: '星光' }],
}
const novel = {
  title: '山川',
  author: '测试',
  kind: 'EPUB',
  chapters: Array.from({ length: 10 }, (_, i) => ({
    title: '第' + (i + 1) + '章',
    text: '星光下的小路'.repeat(4500),
  })),
}
const bytes = Buffer.from(JSON.stringify(novel))
const chunk = 512 * 1024
const part = (part, upload = 'a') => ({
  action: 'part',
  upload,
  part,
  chunk: bytes.subarray(part * chunk, (part + 1) * chunk).toString('base64'),
})
const commit = { action: 'commit', upload: 'a', parts: 2, reading }

test('私人书库要求登录，上传和读取分段按账号隔离，跨设备下载中文正文', async (t) => {
  const { client, store } = await launch(t)
  const pc = client('电脑'),
    mobile = client('手机'),
    other = client('其他人')
  await pc.api('library', undefined, 401)
  await pc.api('catalog', { action: 'download', id: 7337 }, 401)
  const { id: uid } = await pc.auth()
  await mobile.auth('login')
  await other.auth('register', { email: 'another@example.test' })
  await pc.api('library', { ...part(0), chunk: 'invalid!' }, 400)
  await pc.api('library', part(1))
  await pc.api('library', commit, 409)
  await pc.api('library', part(0))
  await other.api('library', commit, 409)
  await pc.api('library', { ...commit, reading: { ...reading, index: 10 } }, 400)
  const created = await pc.api('library', commit)
  assert.equal(created.created, true)
  const { book } = created
  const id = book.id
  assert.equal(book.chapters, 10)
  assert.equal((await mobile.api('library')).books[0].id, id)
  assert.deepEqual((await other.api('library')).books, [])
  for (const req of [
    { action: 'body', part: 0 },
    { action: 'get' },
    { action: 'progress', reading, revision: 1 },
    { action: 'remove', revision: 1 },
  ])
    await other.api('library', { ...req, id }, 404)
  const data = []
  for (let part = 0; part < 2; part++)
    data.push(Buffer.from((await mobile.api('library', { action: 'body', id, part })).chunk, 'base64'))
  assert.deepEqual(JSON.parse(Buffer.concat(data)), novel.chapters)
  await mobile.api('library', { action: 'body', id, part: 2 }, 404)
  await pc.api('library', part(0))
  await pc.api('library', part(1))
  const copy = await pc.api('library', { ...commit, reading: changes })
  assert.equal(copy.created, false)
  assert.deepEqual(copy.book, book)
  await pc.api('library', part(0, 'unfinished'))
  await pc.api('account', { action: 'erase', password: example.password })
  for (const table of ['library_books', 'library_uploads'])
    assert.equal(store.get('SELECT count(*) AS n FROM ' + table + ' WHERE uid=?', uid).n, 0)
})

test('私人书库可将书籍移入回收站，恢复后继续阅读，永久删除后不可再取回', async (t) => {
  const { client } = await launch(t)
  const pc = client('电脑')
  await pc.auth()
  await pc.api('library', part(0))
  await pc.api('library', part(1))
  const {
    book: { id, revision },
  } = await pc.api('library', commit)
  await pc.api('library', { action: 'trash', id, revision })
  const listed = await pc.api('library')
  assert.deepEqual(listed.books, [])
  assert.equal(listed.trash[0].id, id)
  await pc.api('library', { action: 'get', id }, 404)
  await pc.api('library', { action: 'restore', id, revision: listed.trash[0].revision })
  assert.equal((await pc.api('library')).books[0].id, id)
  const current = (await pc.api('library')).books[0]
  await pc.api('library', { action: 'trash', id, revision: current.revision })
  const again = (await pc.api('library')).trash[0]
  await pc.api('library', { action: 'purge', id, revision: again.revision })
  assert.deepEqual((await pc.api('library')).books, [])
  assert.deepEqual((await pc.api('library')).trash, [])
  await pc.api('library', { action: 'get', id }, 404)
})

test('两端进度和书签按版本更新，重试幂等，旧版本不能覆盖或删除新记录', async (t) => {
  const { client, store } = await launch(t)
  const pc = client('电脑'),
    mobile = client('手机')
  await pc.auth()
  await mobile.auth('login')
  await pc.api('library', part(0))
  await pc.api('library', part(1))
  const {
    book: { id },
  } = await pc.api('library', commit)
  const update = { action: 'progress', reading: changes, revision: 1, id }
  const updated = await mobile.api('library', update)
  assert.equal(updated.revision, 2)
  assert.deepEqual((await pc.api('library', { action: 'get', id })).reading, changes)
  assert.deepEqual(await mobile.api('library', update), updated)
  await pc.api('library', { ...update, reading }, 409)
  await pc.api('library', { action: 'remove', id, revision: 1 }, 409)
  await pc.api('library', { action: 'remove', id, revision: 2 })
  await mobile.api('library', update, 404)
  assert.deepEqual((await pc.api('library')).books, [])
  await pc.api('library', part(0, 'cancelled'))
  await pc.api('library', { action: 'abort', upload: 'cancelled' })
  assert.equal(store.get('SELECT count(*) AS n FROM library_uploads').n, 0)
  await pc.api('library', part(0, 'partial'))
  store.run('UPDATE library_uploads SET stamp=0')
  store.cleanup()
  assert.equal(store.get('SELECT count(*) AS n FROM library_uploads').n, 0)
})

const ebook = (id) =>
  'Title: TEST [eBook #' +
  id +
  ']\n*** START OF THE PROJECT GUTENBERG EBOOK TEST ***\n第一章 标题\n虚构正文\n*** END OF THE PROJECT GUTENBERG EBOOK TEST ***\n测试许可'
test('公开目录筛除受限书籍和非文本，检索缓存、固定镜像、下载归属与去重', async (t) => {
  const urls = []
  const { client } = await launch(t, {}, async (url, opts) => {
    urls.push(url)
    assert.equal(opts.redirect, 'error')
    if (url.startsWith('https://gutendex.com/books/?')) {
      const ok = {
        id: 987654,
        title: '测试',
        copyright: false,
        media_type: 'Text',
        formats: { 'text/plain': 'https://example.invalid/book' },
      }
      return Response.json({
        next: 'more',
        results: [
          ok,
          { ...ok, id: 8, copyright: true },
          { ...ok, id: 9, copyright: null },
          { ...ok, id: 10, formats: {} },
          { ...ok, id: 12, media_type: 'Audio' },
        ],
      })
    }
    return new Response(ebook(987654))
  })
  const pc = client('电脑'),
    other = client('其他人')
  await pc.auth()
  await other.auth('register', { email: 'other@example.test' })
  const list = await pc.api('library')
  assert.ok(list.featured.some((b) => b.id === 7337 && b.alias.includes('道德经')))
  assert.equal(urls.length, 0)
  const search = { action: 'search', term: '山水 & 天空' }
  const found = await pc.api('catalog', search)
  assert.deepEqual(
    found.books.map((b) => b.id),
    [987654],
  )
  assert.equal(found.more, true)
  assert.deepEqual(await pc.api('catalog', search), found)
  assert.equal(urls.length, 1)
  assert.equal(new URL(urls[0]).searchParams.get('search'), search.term)
  const task = { action: 'download', id: 987654 }
  const { job } = await pc.api('catalog', task)
  const status = { action: 'status', job }
  await other.api('catalog', status, 404)
  const { book } = await pc.api('catalog', status)
  assert.equal(book.source, 987654)
  const body = await pc.api('library', { action: 'body', id: book.id, part: 0 })
  assert.match(Buffer.from(body.chunk, 'base64').toString(), /测试许可/)
  assert.equal((await pc.api('catalog', task)).book.id, book.id)
  const missing = await pc.api('catalog', { action: 'download', id: 8 })
  await pc.api('catalog', { action: 'status', job: missing.job }, 404)
  assert.equal(urls[1], 'https://gutenberg.pglaf.org/cache/epub/987654/pg987654.txt')
  assert.equal(urls.length, 2)
})

test('外部搜索不可用、正文不完整或发起下载的会话已退出时不入库', async (t) => {
  let finish
  const { client } = await launch(t, {}, async (url) => {
    if (url.includes('gutendex')) throw Error('offline')
    if (url.includes('7337')) return new Response('incomplete')
    return await new Promise((resolve) => {
      finish = resolve
    })
  })
  const pc = client('电脑'),
    mobile = client('手机')
  await pc.auth()
  await mobile.auth('login')
  await pc.api('catalog', { action: 'search', term: '西游记' }, 502)
  const invalid = await pc.api('catalog', { action: 'download', id: 7337 })
  await pc.api('catalog', { action: 'status', job: invalid.job }, 502)
  const pending = await pc.api('catalog', { action: 'download', id: 23839 })
  assert.deepEqual(await pc.api('catalog', { action: 'download', id: 23839 }), pending)
  await pc.api('catalog', { action: 'download', id: 7337 }, 409)
  await pc.api('logout', {})
  finish(new Response(ebook(23839)))
  await mobile.api('catalog', { action: 'status', job: pending.job }, 401)
  assert.deepEqual((await mobile.api('library')).books, [])
})

test('完整客户端上传、重新缓存、离线标记、冲突选择和仅删云端', async (t) => {
  const { client } = await launch(t)
  const pc = client('电脑'),
    mobile = client('手机')
  const original = globalThis.fetch
  globalThis.window = Object.assign(new EventTarget(), { setTimeout })
  globalThis.document = new EventTarget()
  globalThis.BroadcastChannel = undefined
  globalThis.fetch = pc.request
  t.after(() => {
    globalThis.fetch = original
    delete globalThis.confirm
  })
  const app = await import('../src/data.ts')
  const local = await import('../src/bookShelf.ts')
  const cloud = await import('../src/libraryClient.ts')
  await app.signIn({ ...example, mode: 'register' })
  await app.flush()
  await mobile.auth('login')
  const space = app.current().space
  const book = await local.insertBook(space, app.uid(), novel)
  const show = () => {}
  await cloud.uploadBook(space, book, show)
  const [listing] = (await cloud.library(space)).books
  assert.equal(listing.id, (await local.shelf(space))[0].cloudId)
  await local.removeBook(space, book.id)
  const cached = await cloud.cacheBook(space, await cloud.getBook(space, listing.id), show)
  assert.deepEqual(await local.loadChapters(space, cached.id), novel.chapters)
  await assert.rejects(cloud.library('guest'), /登录/)
  globalThis.fetch = async () => {
    throw Error('offline')
  }
  const offline = { ...cached, ...changes, pending: true, stamp: cached.stamp + 1 }
  await local.saveBook(space, offline)
  await assert.rejects(cloud.syncProgress(space, offline, false))
  assert.equal((await local.shelf(space))[0].pending, true)
  globalThis.fetch = pc.request
  const saved = await cloud.syncProgress(space, offline, false)
  assert.equal(saved.pending, false)
  assert.deepEqual((await mobile.api('library', { action: 'get', id: listing.id })).reading, changes)
  await mobile.api('library', { action: 'progress', id: listing.id, reading, revision: 2 })
  const newer = { ...saved, progress: 87, pending: true, stamp: saved.stamp + 1 }
  await local.saveBook(space, newer)
  const picked = await cloud.pickProgress(space, (await local.shelf(space))[0], 'cloud')
  assert.equal(picked.progress, 0)
  assert.equal(picked.pending, false)
  const again = { ...picked, progress: 87, pending: true, stamp: picked.stamp + 1 }
  await local.saveBook(space, again)
  await mobile.api('library', {
    action: 'progress',
    id: listing.id,
    reading: { ...reading, progress: 12, marks: [{ id: 'cloud-mark', index: 0, ratio: 0, snippet: '云端' }] },
    revision: (await mobile.api('library', { action: 'get', id: listing.id })).revision,
  })
  const merged = await cloud.syncProgress(space, (await local.shelf(space))[0], false)
  assert.equal(merged.pending, false)
  assert.equal(merged.progress, 87)
  assert.ok(merged.marks.some((mark) => mark.id === 'cloud-mark'))
  await cloud.removeCloud(space, (await cloud.library(space)).books[0])
  assert.equal((await local.shelf(space))[0].cloudId, undefined)
  assert.deepEqual(await local.loadChapters(space, cached.id), novel.chapters)
  assert.equal((await cloud.library(space)).books.length, 0)
  await app.signOut()
})

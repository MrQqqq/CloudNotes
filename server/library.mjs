import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import { key } from '../shared/model.mjs'
import { day, fail } from './db.mjs'
import { catalog } from './catalog.mjs'
import { bookKinds } from '../shared/bookKinds.mjs'

const MB = 1024 * 1024
const block = 512 * 1024
const novel = z.object({
  title: z.string().trim().min(1).max(300),
  author: z.string().max(240),
  kind: z.enum(bookKinds),
  chapters: z
    .array(
      z.object({
        title: z.string().max(200),
        text: z.string().min(1).max(32000),
        html: z.string().max(80000).optional(),
      }),
    )
    .min(1)
    .max(10000),
  illustrations: z.record(z.string().max(40), z.string().max(3_000_000)).optional(),
})
const point = z.object({
  index: z.number().int().min(0),
  ratio: z.number().min(0).max(1),
  anchor: z.number().int().min(0).max(100000).optional(),
})
const reading = point.extend({
  progress: z.number().int().min(0).max(100),
  marks: z.array(point.extend({ id: key, snippet: z.string().max(180) })).max(3000),
})
const seq = z.number().int().min(1)
const part = z.number().int().min(0).max(127)
const actions = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('part'),
    upload: key,
    part,
    chunk: z
      .string()
      .min(1)
      .max(Math.ceil(block / 3) * 4),
  }),
  z.object({ action: z.literal('abort'), upload: key }),
  z.object({ action: z.literal('status'), upload: key }),
  z.object({ action: z.literal('commit'), upload: key, parts: seq.max(128), reading }),
  z.object({ action: z.literal('get'), id: key }),
  z.object({ action: z.literal('body'), id: key, part }),
  z.object({ action: z.literal('progress'), id: key, revision: seq, reading }),
  z.object({ action: z.literal('remove'), id: key, revision: seq }),
  z.object({ action: z.literal('trash'), id: key, revision: seq }),
  z.object({ action: z.literal('restore'), id: key, revision: seq }),
  z.object({ action: z.literal('purge'), id: key, revision: seq }),
])
const sources = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('search'),
    term: z.string().trim().min(1).max(100),
    page: seq.max(50).default(1),
  }),
  z.object({ action: z.literal('download'), id: seq.max(9999999) }),
  z.object({ action: z.literal('status'), job: key }),
])
function checkReading(value, count) {
  if ([value, ...value.marks].some((p) => p.index >= count)) fail(400, '阅读位置超出章节范围')
}
const fields = 'id,title,author,kind,source,bytes,chapters,revision,stamp,deleted'
export function registerLibrary(app, store, { extract, limit, request = fetch }) {
  const { get, all, run, transaction, db } = store
  db.exec(`
    CREATE TABLE IF NOT EXISTS library_books(
      uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,id TEXT NOT NULL,
      title TEXT NOT NULL, author TEXT NOT NULL,kind TEXT NOT NULL,source INTEGER,
      digest TEXT NOT NULL,body BLOB NOT NULL,bytes INTEGER NOT NULL,chapters INTEGER NOT NULL,
      reading TEXT NOT NULL,revision INTEGER NOT NULL,stamp INTEGER NOT NULL,
      PRIMARY KEY(uid,id), UNIQUE(uid,digest), UNIQUE(uid,source)
    );
    CREATE TABLE IF NOT EXISTS library_uploads(
      uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,upload TEXT NOT NULL,
      part INTEGER NOT NULL,chunk BLOB NOT NULL,stamp INTEGER NOT NULL, PRIMARY KEY(uid,upload,part)
    );
    CREATE INDEX IF NOT EXISTS library_expiry ON library_uploads(stamp);
  `)
  const columns = all('PRAGMA table_info(library_books)')
  if (!columns.some((column) => column.name === 'deleted'))
    db.exec('ALTER TABLE library_books ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0')
  const source = catalog(request)
  const jobs = new Map()
  function clean() {
    run('DELETE FROM library_uploads WHERE stamp<?', Date.now() - 1800000)
    run('DELETE FROM library_books WHERE deleted>0 AND deleted<?', Date.now() - 30 * day)
    for (const [id, j] of jobs) if (j.until < Date.now()) jobs.delete(id)
  }
  clean()
  function info(uid, id, trashed = false) {
    const row = get(
      'SELECT ' + fields + ',reading FROM library_books WHERE uid=? AND id=? AND deleted' + (trashed ? '>0' : '=0'),
      uid,
      id,
    )
    if (!row) fail(404, '私人书库里没有这本书，请刷新书库')
    return { ...row, reading: JSON.parse(row.reading) }
  }
  function save(uid, raw, state, origin = null) {
    const b = extract(novel, raw)
    checkReading(state, b.chapters.length)
    const packed =
      b.illustrations && Object.keys(b.illustrations).length
        ? { chapters: b.chapters, illustrations: b.illustrations }
        : b.chapters.some((chapter) => chapter.html)
          ? { chapters: b.chapters, illustrations: b.illustrations || {} }
          : b.chapters
    const body = Buffer.from(JSON.stringify(packed))
    if (body.length > 64 * MB) fail(413, '解析后的书籍超过 64 MiB，请分册上传')
    const digest = createHash('sha256').update(body).digest('hex')
    const same = get(
      'SELECT id,deleted FROM library_books WHERE uid=? AND (digest=? OR source=?)',
      uid,
      digest,
      origin,
    )
    if (same) {
      if (same.deleted)
        run('UPDATE library_books SET deleted=0,stamp=? WHERE uid=? AND id=?', Date.now(), uid, same.id)
      return { created: false, book: info(uid, same.id) }
    }
    const used = get(
      'SELECT count(*) AS count, coalesce(sum(bytes),0) AS bytes FROM library_books WHERE uid=?',
      uid,
    )
    if (used.count >= 1000 || used.bytes + body.length > 512 * MB)
      fail(413, '私人书库已满，每个账号最多 1,000 本、512 MiB 正文')
    const id = randomUUID()
    run(
      'INSERT INTO library_books(uid,id,title,author,kind,source,digest,body,bytes,chapters,reading,revision,stamp,deleted) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0)',
      uid,
      id,
      b.title,
      b.author,
      b.kind,
      origin,
      digest,
      body,
      body.length,
      b.chapters.length,
      JSON.stringify(state),
      1,
      Date.now(),
    )
    return { created: true, book: info(uid, id) }
  }
  app.get('/api/library', (req, res) => {
    const books = all(
      'SELECT ' +
        fields +
        ",json_extract(reading,'$.progress') AS progress FROM library_books WHERE uid=? AND deleted=0 ORDER BY stamp DESC",
      req.s.uid,
    )
    const trash = all(
      'SELECT ' +
        fields +
        ",json_extract(reading,'$.progress') AS progress FROM library_books WHERE uid=? AND deleted>0 ORDER BY deleted DESC",
      req.s.uid,
    )
    res.json({ books, trash, limit: 512 * MB, featured: source.featured() })
  })
  app.post('/api/library', (req, res) => {
    const { uid } = req.s
    const a = extract(actions, req.body)
    if (a.action === 'get') return res.json(info(uid, a.id))
    if (a.action === 'body') {
      const row = get(
        'SELECT substr(body,?,?) AS chunk FROM library_books WHERE uid=? AND id=? AND deleted=0',
        a.part * block + 1,
        block,
        uid,
        a.id,
      )
      if (!row?.chunk?.length) fail(404, '正文分段不存在，请刷新书库')
      return res.json({ chunk: Buffer.from(row.chunk).toString('base64') })
    }
    res.json(
      transaction(() => {
        if (a.action === 'abort') {
          run('DELETE FROM library_uploads WHERE uid=? AND upload=?', uid, a.upload)
          return { ok: true }
        }
        if (a.action === 'status') {
          clean()
          const rows = all(
            'SELECT part FROM library_uploads WHERE uid=? AND upload=? ORDER BY part',
            uid,
            a.upload,
          )
          if (rows.length)
            run('UPDATE library_uploads SET stamp=? WHERE uid=? AND upload=?', Date.now(), uid, a.upload)
          return { parts: rows.map((row) => row.part) }
        }
        if (a.action === 'part') {
          clean()
          const data = Buffer.from(a.chunk, 'base64')
          if (!data.length || data.length > block || data.toString('base64') !== a.chunk)
            fail(400, '上传分段格式错误')
          const staging = get(
            'SELECT count(*) AS parts,coalesce(sum(length(chunk)),0) AS bytes FROM library_uploads WHERE uid=? AND NOT(upload=? AND part=?)',
            uid,
            a.upload,
            a.part,
          )
          if (staging.parts >= 256 || staging.bytes + data.length > 64 * MB)
            fail(413, '待上传内容过多，请稍后重试')
          run(
            'INSERT OR REPLACE INTO library_uploads VALUES(?,?,?,?,?)',
            uid,
            a.upload,
            a.part,
            data,
            Date.now(),
          )
          return { ok: true }
        }
        if (a.action === 'commit') {
          const rows = all(
            'SELECT part,chunk FROM library_uploads WHERE uid=? AND upload=? ORDER BY part',
            uid,
            a.upload,
          )
          if (rows.length !== a.parts || rows.some((r, i) => r.part !== i))
            fail(409, '上传不完整，请重新上传')
          let data
          try {
            data = JSON.parse(
              new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(rows.map((x) => x.chunk))),
            )
          } catch {
            fail(400, '电子书内容无法读取')
          }
          const result = save(uid, data, a.reading)
          run('DELETE FROM library_uploads WHERE uid=? AND upload=?', uid, a.upload)
          return result
        }
        if (a.action === 'restore' || a.action === 'purge') {
          const book = info(uid, a.id, true)
          if (book.revision !== a.revision) fail(409, '书籍进度有更新，请刷新后重试')
          if (a.action === 'restore') {
            run('UPDATE library_books SET deleted=0,stamp=? WHERE uid=? AND id=?', Date.now(), uid, a.id)
            return info(uid, a.id)
          }
          run('DELETE FROM library_books WHERE uid=? AND id=?', uid, a.id)
          return { ok: true }
        }
        const book = info(uid, a.id)
        if (a.action === 'progress') {
          checkReading(a.reading, book.chapters)
          if (JSON.stringify(book.reading) === JSON.stringify(a.reading)) return book
          if (book.revision !== a.revision) fail(409, '另一台设备已有新进度，请选择保留哪一份')
          run(
            'UPDATE library_books SET reading=?,revision=revision+1,stamp=? WHERE uid=? AND id=?',
            JSON.stringify(a.reading),
            Date.now(),
            uid,
            a.id,
          )
          return info(uid, a.id)
        }
        if (book.revision !== a.revision) fail(409, '书籍进度有更新，请刷新后重试')
        if (a.action === 'trash') {
          run(
            'UPDATE library_books SET deleted=?,stamp=? WHERE uid=? AND id=?',
            Date.now(),
            Date.now(),
            uid,
            a.id,
          )
          return { ok: true }
        }
        run('DELETE FROM library_books WHERE uid=? AND id=?', uid, a.id)
        return { ok: true }
      }),
    )
  })

  // Return immediately on slow networks, without retaining an open mobile HTTP request.
  app.post('/api/catalog', limit(180, 1), async (req, res) => {
    const { uid, id: sid } = req.s
    const a = extract(sources, req.body)
    if (a.action === 'search') return res.json(await source.search(a.term, a.page))
    for (const [id, j] of jobs) if (j.until < Date.now()) jobs.delete(id)
    if (a.action === 'status') {
      const j = jobs.get(a.job)
      if (!j || j.uid !== uid) fail(404, '下载记录已过期，请刷新私人书库')
      if (j.error) fail(j.error.status || 502, j.error.message)
      return res.json(j.result ? { created: j.result.created, book: info(uid, j.result.id) } : { job: a.job })
    }
    const prior = get('SELECT id,deleted FROM library_books WHERE uid=? AND source=?', uid, a.id)
    if (prior) {
      if (prior.deleted)
        run('UPDATE library_books SET deleted=0,stamp=? WHERE uid=? AND id=?', Date.now(), uid, prior.id)
      return res.json({ created: false, book: info(uid, prior.id) })
    }
    for (const [id, j] of jobs) {
      if (j.uid === uid && !j.result && !j.error) {
        if (j.source === a.id) return res.json({ job: id })
        fail(409, '已有下载进行中，请等待完成')
      }
    }
    if ([...jobs.values()].filter((j) => !j.result && !j.error).length >= 5)
      fail(429, '下载服务忙，请稍后再试')
    const id = randomUUID(),
      job = { uid, source: a.id, until: Date.now() + 180000 }
    jobs.set(id, job)
    void source
      .download(a.id)
      .then((data) => {
        if (!get('SELECT 1 FROM sessions WHERE uid=? AND id=? AND expires>?', uid, sid, Date.now()))
          fail(401, '请重新登录后再下载')
        const result = transaction(() =>
          save(uid, data, { index: 0, ratio: 0, progress: 0, marks: [] }, a.id),
        )
        job.result = { created: result.created, id: result.book.id }
      })
      .catch((e) => {
        job.error = e.status ? e : { status: 500, message: '保存失败，请检查服务器空间' }
      })
    res.json({ job: id })
  })
  return clean
}

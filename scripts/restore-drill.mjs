import { createApp } from '../server/index.mjs'
import { randomUUID } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'

const password = 'restore-drill-123'
const email = 'drill@example.test'
const editorEmail = 'editor-drill@example.test'
const picture =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='

function cookieJar() {
  let cookie = ''
  let account = ''
  return {
    get account() {
      return account
    },
    async request(url, path, body) {
      const res = await fetch(url + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          cookie,
          connection: 'close',
          'x-xuye': '1',
          'x-account': account,
          'content-type': 'application/json',
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      const session = res.headers.get('set-cookie')
      if (session) cookie = session.split(';')[0]
      const data = await res.json()
      if (!res.ok) throw Error(path + ' ' + (data.error || res.status))
      if (path === '/api/auth') account = data.id
      return data
    },
  }
}

async function withServer(home, fn) {
  const { app, store } = createApp({ home, env: { ...process.env, XY_DATA: home } })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  try {
    return await fn({ url, store })
  } finally {
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(resolve))
    try {
      store.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
    } catch {
      /* closed stores skip checkpoint */
    }
    store.db.close()
  }
}

function copyDir(from, to) {
  mkdirSync(to, { recursive: true })
  cpSync(from, to, { recursive: true })
}

function inspect(home) {
  const db = new DatabaseSync(join(home, 'xuye.sqlite'), { readOnly: true })
  const check = db.prepare('PRAGMA quick_check').all()
  const fk = db.prepare('PRAGMA foreign_key_check').all()
  db.close()
  if (check.length !== 1 || check[0].quick_check !== 'ok') throw Error('数据库完整性检查未通过')
  if (fk.length) throw Error('数据库外键检查未通过')
}

async function populate(url) {
  const owner = cookieJar()
  const editor = cookieJar()
  await owner.request(url, '/api/auth', { mode: 'register', email, password, device: '演练主机' })
  await editor.request(url, '/api/auth', { mode: 'register', email: editorEmail, password, device: '演练编辑' })
  const doc = {
    id: randomUUID(),
    kind: 'doc',
    title: '带图手记',
    body: '封面 ![图](assets/cover.png)',
    created: Date.now(),
    time: Date.now(),
    deleted: 0,
    folder: '',
    tags: ['演练'],
    star: true,
    archived: false,
    mode: 'rich',
    tasks: [],
    assets: { 'cover.png': picture },
  }
  const saved = await owner.request(url, '/api/save', { op: randomUUID(), base: 0, item: doc })
  const trash = { ...doc, id: randomUUID(), title: '回收站样例', body: '稍后删除', assets: {}, star: false }
  const trashSaved = await owner.request(url, '/api/save', { op: randomUUID(), base: 0, item: trash })
  await owner.request(url, '/api/save', {
    op: randomUUID(),
    base: trashSaved.seq,
    item: { ...trash, deleted: 1 },
  })
  const room = await owner.request(url, '/api/team', {
    action: 'create',
    title: '演练协作',
    source: doc.id,
    seq: saved.seq,
  })
  await owner.request(url, '/api/team', {
    action: 'invite',
    room: room.id,
    email: editorEmail,
    role: 'editor',
  })
  await editor.request(url, '/api/team', { action: 'answer', room: room.id, accept: true })
  await owner.request(url, '/api/team', {
    action: 'comment',
    room: room.id,
    text: '请核对封面图',
    quote: '封面',
  })
  const editorAccount = await editor.request(url, '/api/me')
  await owner.request(url, '/api/team', {
    action: 'task',
    room: room.id,
    text: '核对备份',
    assignee: editorAccount.account.id,
    due: '2027-01-02',
    status: 'todo',
  })
  const novel = {
    title: '演练书',
    author: 'CloudNotes',
    kind: 'TXT',
    chapters: [{ title: '第一章', text: '灯塔还亮着。' }],
  }
  const payload = Buffer.from(JSON.stringify(novel)).toString('base64')
  await owner.request(url, '/api/library', { action: 'part', upload: 'drillbook', part: 0, chunk: payload })
  const book = await owner.request(url, '/api/library', {
    action: 'commit',
    upload: 'drillbook',
    parts: 1,
    reading: { index: 0, ratio: 0.2, progress: 20, marks: [] },
  })
  return {
    ownerId: owner.account,
    docId: doc.id,
    trashId: trash.id,
    roomId: room.id,
    bookId: book.book.id,
    picture,
  }
}

async function verify(url, expected) {
  const owner = cookieJar()
  const editor = cookieJar()
  await owner.request(url, '/api/auth', { mode: 'login', email, password, device: '恢复主机' })
  await editor.request(url, '/api/auth', { mode: 'login', email: editorEmail, password, device: '恢复编辑' })
  const pulled = await owner.request(url, '/api/pull?after=0')
  const doc = pulled.items.find((row) => row.id === expected.docId)?.item
  const trash = pulled.items.find((row) => row.id === expected.trashId)?.item
  if (!doc || doc.title !== '带图手记' || doc.assets['cover.png'] !== expected.picture)
    throw Error('带图文档未能完整恢复')
  if (!trash || !trash.deleted) throw Error('回收站条目未能恢复')
  const team = await owner.request(url, '/api/team')
  const room = team.rooms.find((item) => item.id === expected.roomId)
  if (!room || room.title !== '演练协作') throw Error('协作文档未能恢复')
  const live = await owner.request(url, '/api/team/live', { room: expected.roomId, tab: 'drill', after: -1 })
  if (live.doc.body.indexOf('封面') < 0) throw Error('协作正文未能恢复')
  if (!live.comments.some((item) => item.text === '请核对封面图')) throw Error('讨论未能恢复')
  if (!live.tasks.some((item) => item.text === '核对备份' && item.assignee)) throw Error('任务未能恢复')
  const library = await owner.request(url, '/api/library')
  if (!library.books.some((item) => item.id === expected.bookId && item.title === '演练书'))
    throw Error('私人书库未能恢复')
  const body = await owner.request(url, '/api/library', { action: 'body', id: expected.bookId, part: 0 })
  const chapters = JSON.parse(Buffer.from(body.chunk, 'base64').toString())
  if (chapters[0].text !== '灯塔还亮着。') throw Error('书库正文未能恢复')
  const again = await owner.request(url, '/api/save', {
    op: randomUUID(),
    base: pulled.items.find((row) => row.id === expected.docId).seq,
    item: { ...doc, body: doc.body + '\n恢复后继续写' },
  })
  if (!again.seq) throw Error('恢复后的实例无法继续写入')
  return { docs: pulled.items.length, rooms: team.rooms.length, books: library.books.length }
}

export async function runRestoreDrill(root = mkdtempSync(join(tmpdir(), 'cloudnotes-drill-'))) {
  const source = join(root, 'source')
  const backup = join(root, 'backup')
  const restored = join(root, 'restored')
  mkdirSync(source, { recursive: true })
  const started = Date.now()
  const expected = await withServer(source, ({ url }) => populate(url))
  inspect(source)
  copyDir(source, backup)
  inspect(backup)
  if (existsSync(source)) rmSync(source, { recursive: true, force: true })
  mkdirSync(source, { recursive: true })
  copyDir(backup, restored)
  inspect(restored)
  const summary = await withServer(restored, ({ url }) => verify(url, expected))
  return {
    ok: true,
    ms: Date.now() - started,
    root,
    ...summary,
  }
}

if (process.argv[1] && process.argv[1].endsWith('restore-drill.mjs')) {
  const report = await runRestoreDrill(process.argv[2])
  console.log('恢复演练通过')
  console.log(JSON.stringify(report, null, 2))
}

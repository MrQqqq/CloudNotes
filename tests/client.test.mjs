import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, example } from './fixture.mjs'

// Each simulated browser has an independent storage factory and a separate cookie jar.
// Requests still run through the real HTTP API and SQLite storage.
const nativeFetch = globalThis.fetch
const timers = new Set()
test.afterEach(() => {
  globalThis.fetch = nativeFetch
  for (const timer of timers) clearTimeout(timer)
  timers.clear()
})
globalThis.window = Object.assign(new EventTarget(), {
  setTimeout(fn, delay) {
    const t = setTimeout(fn, delay)
    timers.add(t)
    return t
  },
})
globalThis.document = new EventTarget()
globalThis.BroadcastChannel = undefined
const nativeInterval = globalThis.setInterval
globalThis.setInterval = (f, ms) => {
  const t = nativeInterval(f, ms)
  timers.add(t)
  return t.unref()
}
let n = 0
async function browser(factory = new IDBFactory()) {
  globalThis.indexedDB = factory
  const mod = await import('../src/data.ts?instance=' + ++n)
  await mod.localDB
  return mod
}
test('两台设备独立缓存，访客迁移、断网重开、冲突复制和恢复同步', async (t) => {
  const { client } = await launch(t)
  const phone = client('手机'),
    pc = client('电脑')
  const storage = new IDBFactory()
  const a = await browser(storage)
  globalThis.fetch = phone.request
  await a.boot()
  const memo = a.blank('memo', { body: '路上记下的提醒' })
  await a.put(memo)
  await a.signIn({ ...example, mode: 'register' })
  assert.equal(a.current().offer, true)
  assert.equal((await a.localEntries('guest')).length, 1)
  await a.importGuest()
  assert.equal((await a.localEntries('guest')).length, 0)
  const b = await browser()
  globalThis.fetch = pc.request
  await b.signIn({ ...example, mode: 'login' })
  await b.flush()
  assert.equal(b.current().entries[memo.id].item.body, memo.body)
  globalThis.fetch = async () => {
    throw Error('offline')
  }
  await a.put({ ...memo, body: '手机断网时写的内容' })
  await a.sync()
  assert.equal(a.pending().length, 1)
  assert.ok(a.current().offline)
  const restarted = await browser(storage)
  await restarted.boot()
  await restarted.sync()
  assert.equal(restarted.pending()[0].item.body, '手机断网时写的内容')
  globalThis.fetch = pc.request
  await b.put({ ...memo, body: '电脑续写', title: '大纲', kind: 'doc' })
  await b.flush()
  globalThis.fetch = phone.request
  await restarted.flush()
  await restarted.flush()
  assert.equal(restarted.current().entries[memo.id].item.body, '电脑续写')
  assert.equal(restarted.pending().length, 0)
  globalThis.fetch = pc.request
  await b.flush()
  const all = Object.values(b.current().entries)
  assert.equal(all.length, 2)
  assert.equal(all.find((d) => d.item.title.startsWith('[冲突副本]')).item.body, '手机断网时写的内容')
  const account = b.current().space
  await b.signOut()
  assert.equal((await b.localEntries(account)).length, 0)
  assert.equal(b.current().space, 'guest')
})
test('服务端已收稿但响应中断，客户端重开后保留新修改且不重复生成历史', async (t) => {
  const { client, store } = await launch(t)
  const api = client('手机端')
  const storage = new IDBFactory()
  const a = await browser(storage)
  globalThis.fetch = api.request
  await a.signIn({ ...example, mode: 'register' })
  await a.flush()
  const doc = a.blank('doc', { body: '第一稿' })
  await a.put(doc)
  globalThis.fetch = async (path, opts) => {
    const res = await api.request(path, opts)
    if (path === '/api/save') {
      await res.text()
      throw Error('interrupted after commit')
    }
    return res
  }
  await a.sync()
  assert.equal(a.pending().length, 1)
  assert.equal(store.all('SELECT * FROM history').length, 1)
  await a.put({ ...doc, body: '第二稿' })
  clearTimeout([...timers].at(-1))
  globalThis.fetch = api.request
  const restarted = await browser(storage)
  await restarted.boot()
  await restarted.flush()
  assert.equal(restarted.pending().length, 0)
  assert.equal(restarted.current().entries[doc.id].item.body, '第二稿')
  assert.equal(store.all('SELECT * FROM history').length, 2)
  assert.equal(store.all('SELECT * FROM entries').length, 1)
})
test('无效修改可更正重试，不会阻止其他文档同步', async (t) => {
  const { client, store } = await launch(t)
  const api = client('手机端')
  const a = await browser()
  globalThis.fetch = api.request
  await a.signIn({ ...example, mode: 'register' })
  await a.flush()
  const invalid = a.blank('doc', { title: 'a'.repeat(601) })
  await a.put(invalid)
  await a.put(a.blank('memo', { body: '正常记录' }))
  await a.sync()
  assert.equal(a.pending().length, 1)
  assert.equal(store.all('SELECT * FROM entries').length, 1)
  await a.put({ ...invalid, title: '有效标题' })
  await a.flush()
  assert.equal(a.pending().length, 0)
  assert.equal(store.all('SELECT * FROM entries').length, 2)
})
test('重排段落、文档改名和任务改名会保留关联，复制清单行不会增加提醒', async () => {
  const a = await browser()
  const raw = '复习阅读材料'
  const doc = a.blank('doc', {
    body: '- [ ] ' + raw,
    tasks: [{ ...a.task(raw), line: 0, raw, at: Date.now() + 300000 }],
  })
  const moved = a.reconcile({ ...doc, title: '学习笔记', folder: 'study' }, '段落一\n段落二\n' + doc.body)
  assert.equal(moved.tasks[0].line, 2)
  const done = a.withTask(moved, { ...moved.tasks[0], done: true })
  assert.ok(done.body.includes('[x] 复习阅读材料'))
  const renamed = a.withTask(done, { ...done.tasks[0], text: '阅读第二篇' })
  assert.ok(renamed.body.includes('[x] 阅读第二篇'))
  const clone = a.reconcile(renamed, renamed.body + '\n- [ ] 阅读第二篇')
  assert.equal(clone.tasks.length, 1)
  assert.equal(clone.tasks[0].detached, false)
  assert.ok(clone.tasks[0].anchor)
  const rewritten = a.reconcile(clone, clone.body.replace('阅读第二篇', '阅读第三篇'))
  assert.equal(rewritten.tasks[0].text, '阅读第三篇')
  assert.equal(rewritten.tasks[0].anchor, clone.tasks[0].anchor)
})

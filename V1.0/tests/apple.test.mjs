import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, example } from './fixture.mjs'

globalThis.BroadcastChannel = undefined
function host(t, platform, origin, postMessage) {
  globalThis.window = Object.assign(new EventTarget(), {
    setTimeout,
    CloudNotesApple: { platform, origin },
    webkit: { messageHandlers: { cloudNotes: { postMessage } } },
  })
  t.after(() => {
    delete globalThis.window
  })
}
const ok = { status: 200, json: '{}' }

test('iOS 未配置服务可离线进入，验证同步地址时不会附加登录信息', async (t) => {
  const sent = []
  host(t, 'iOS', '', async (message) => {
    sent.push(message)
    if (message.origin.includes('wrong')) return { status: 404, json: '{"error":"错误地址"}' }
    return ok
  })
  const app = await import('../src/native.ts?apple-guest')
  assert.equal(app.platform, 'iOS')
  assert.equal((await app.mobileRequest('me')).data.account, null)
  assert.equal(sent.length, 0)
  await assert.rejects(app.selectServer('https://wrong.example'), /错误地址/)
  await app.selectServer('  http://192.168.1.5:4178  ')
  assert.deepEqual(sent.at(-1), { action: 'connect', origin: 'http://192.168.1.5:4178' })
})

test('iPadOS 分块导出中文文件，写入失败时中止并允许重试', async (t) => {
  let fail = true
  const chunks = [],
    actions = []
  host(t, 'iPadOS', '', async (message) => {
    actions.push(message.action)
    if (message.action === 'begin') {
      assert.equal(message.mime, 'text/markdown')
      assert.equal(message.name, '笔记.md')
    }
    if (message.action === 'append') {
      if (fail) throw Error('空间不足')
      assert.ok(message.chunk.length <= 65536)
      chunks.push(Buffer.from(message.chunk, 'base64'))
    }
    return ok
  })
  const app = await import('../src/native.ts?apple-export')
  assert.equal(app.platform, 'iPadOS')
  const body = '第二章 🍎 海风和灯塔\n'.repeat(8200)
  const send = () => app.saveToPhone('笔记.md', body, 'text/markdown;charset=utf-8')
  await assert.rejects(send(), /空间不足/)
  assert.deepEqual(actions, ['begin', 'append', 'abort'])
  fail = false
  await send()
  assert.equal(actions.at(-1), 'finish')
  assert.ok(chunks.length > 1)
  assert.equal(Buffer.concat(chunks).toString(), body)
})

test('模拟 macOS 消息桥连接真实本机服务，登录、断线续传、网页接续编辑、团队协作与退出', async (t) => {
  const { client, url } = await launch(t)
  const web = client('网页版')
  const user = await web.auth()
  let cookie = '',
    online = true
  host(t, 'macOS', url, async function ({ action, path, payload, account }) {
    assert.equal(action, 'request')
    if (!online) throw Error('offline')
    const res = await fetch(url + '/api/' + path, {
      method: payload ? 'POST' : 'GET',
      headers: { 'X-CloudNotes': '1', 'X-Account': account, 'Content-Type': 'application/json', cookie },
      body: payload || undefined,
      redirect: 'error',
    })
    const set = res.headers.get('set-cookie')
    if (set) cookie = set.split(';')[0]
    return { status: res.status, json: await res.text() }
  })
  const app = await import('../src/data.ts?apple-sync')
  assert.equal((await app.localDB).name, 'cloudnotes-apple-v1')
  await app.signIn({ ...example, mode: 'login' })
  await app.flush()
  assert.equal(app.current().space, user.id)
  const doc = app.blank('doc', { title: '工作笔记', body: '断线时记下的内容', mode: 'md' })
  online = false
  await app.put(doc)
  await app.sync()
  assert.equal(app.pending().length, 1)
  online = true
  await app.flush()
  const pushed = (await web.api('pull')).items[0]
  assert.equal(pushed.device, 'macOS · CloudNotes')
  assert.equal(pushed.item.body, doc.body)
  await web.save({ ...pushed.item, body: '网页端续写' }, pushed.seq)
  await app.flush()
  assert.equal(app.current().entries[doc.id].item.body, '网页端续写')
  const team = await app.api('team', {
    action: 'create',
    title: doc.title,
    source: doc.id,
    seq: app.current().entries[doc.id].seq,
  })
  const room = await app.api('team/live', { room: team.id, tab: 'mac', after: -1 })
  assert.equal(room.doc.body, '网页端续写')
  assert.equal((await web.api('team/live', { room: team.id, tab: 'web', after: -1 })).doc.body, room.doc.body)
  await app.signOut()
  assert.equal(cookie, 'xy_session=')
  assert.equal(app.current().space, 'guest')
})

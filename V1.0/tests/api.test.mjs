import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { launch, item } from './fixture.mjs'
import { day } from '../server/db.mjs'
import { rowsOf, makeSnapshot } from '../shared/model.mjs'

test('清单解析会跳过代码块，隐藏清单的快照也会排除相应附件、标题与私有字段', () => {
  const body =
    '- [ ] 私事 ![图](assets/one.png)\n记录 ![图](assets/two.png)\n~~~md\n- [ ] 例子\n~~~\n\x60\x60\x60\n- [x] 完成样例\n\x60\x60\x60\n* [x] 已做'
  assert.deepEqual(
    rowsOf(body).map((x) => [x.line, x.done]),
    [
      [0, false],
      [8, true],
    ],
  )
  const s = makeSnapshot(
    item({ title: '', body, tags: ['秘密'], assets: { 'one.png': 'a', 'two.png': 'b', 'three.png': 'c' } }),
    true,
  )
  assert.deepEqual(Object.keys(s).sort(), ['assets', 'body', 'title'])
  assert.deepEqual(s.assets, { 'two.png': 'b' })
  assert.ok(!JSON.stringify(s).includes('私事') && s.body.includes('例子'))
})

test('两个登录设备增量同步，重复提交幂等，旧版提交不覆盖，支持历史恢复', async (t) => {
  const { client } = await launch(t)
  const a = client('手机'),
    b = client('电脑')
  const u = await a.auth()
  const v = await b.auth('login')
  assert.equal(u.id, v.id)
  assert.notEqual(u.sid, v.sid)
  const doc = item(),
    op = randomUUID()
  const first = await a.save(doc, 0, op)
  assert.equal((await a.save(doc, 0, op)).seq, first.seq)
  const result = await b.api('pull?after=0')
  assert.equal(result.items[0].item.body, '记录')
  assert.equal(result.items[0].device, '手机')
  const next = await b.save({ ...doc, body: '完成初稿' }, first.seq)
  const clash = await a.save({ ...doc, body: '离线改动' }, first.seq)
  assert.ok(clash.conflict)
  assert.equal(clash.current.item.body, '完成初稿')
  assert.deepEqual(
    (await a.api('pull?after=' + first.seq)).items.map((v) => v.seq),
    [next.seq],
  )
  const history = await a.api('history/' + doc.id)
  assert.equal(history.length, 2)
  const old = await a.api('history/' + doc.id + '/' + first.seq)
  assert.equal(old.body, '记录')
  assert.ok((await a.save(old, next.seq)).seq > next.seq)
})
test('账号隔离、注册限制、注销和设备撤销', async (t) => {
  const { client, store } = await launch(t, { INVITE_CODE: 'local' })
  const a = client('电脑'),
    b = client('手机'),
    c = client('另一账号')
  await a.auth('register', {}, 403)
  const u = await a.auth('register', { access: 'local' })
  await a.auth('register', { access: 'local' }, 409)
  await b.auth('login', { password: 'wrong-password' }, 401)
  const v = await b.auth('login')
  await c.auth('register', { email: 'other@example.test', access: 'local' })
  const doc = item()
  const { seq } = await a.save(doc)
  assert.equal((await c.api('pull')).items.length, 0)
  await c.api('history/' + doc.id + '/' + seq, undefined, 404)
  await c.api('share', { id: doc.id, seq, days: 1, hide: false }, 409)
  await c.api('drop', { id: v.sid })
  assert.equal((await b.api('devices')).length, 2)
  assert.equal((await c.request('/api/pull', { headers: { 'x-account': u.id } })).status, 401)
  assert.equal((await b.request('/api/logout', { method: 'POST' })).status, 403)
  await a.api('drop', { id: v.sid })
  await b.api('pull', undefined, 401)
  await a.api('account', { action: 'change', password: 'example-1234', next: 'second-1234' })
  await b.auth('login', {}, 401)
  await b.auth('login', { password: 'second-1234' })
  await a.api('account', { action: 'erase', password: 'second-1234' })
  await b.api('devices', undefined, 401)
  assert.equal(store.all('SELECT * FROM entries').length, 0)
  assert.equal(store.all('SELECT * FROM history').length, 0)
})
test('只读链接隔离后续修改和私人信息，过期、撤销和回收站自动失效', async (t) => {
  const { client, store } = await launch(t)
  const a = client('手机'),
    b = client('未登录浏览器')
  await a.auth()
  const doc = item({ body: '公开\n- [ ] 私事', tags: ['私人'] })
  let { seq } = await a.save(doc)
  const publish = () => a.api('share', { id: doc.id, seq, days: 7, hide: true })
  const { token } = await publish()
  const changed = { ...doc, body: '第二稿' }
  seq = (await a.save(changed, seq)).seq
  assert.deepEqual((await b.api('read/' + token)).body, { body: '公开', title: '手记', assets: {} })
  assert.equal((await publish()).token, token)
  assert.equal((await b.api('read/' + token)).body.body, '第二稿')
  await a.api('revoke', { token })
  await b.api('read/' + token, undefined, 404)
  const next = await publish()
  assert.notEqual(next.token, token)
  store.run('UPDATE shares SET expires=?', Date.now() - 1)
  await b.api('read/' + next.token, undefined, 404)
  const last = await publish()
  const deleted = await a.save({ ...changed, deleted: 1 }, seq)
  await b.api('read/' + last.token, undefined, 404)
  const clash = await a.save(changed, seq)
  assert.ok(clash.conflict && clash.current.item.deleted)
  const restored = await a.save(changed, deleted.seq)
  await a.save({ ...changed, deleted: 1 }, restored.seq)
  store.run('UPDATE entries SET trash=?', Date.now() - 31 * day)
  store.cleanup()
  assert.equal((await a.api('pull?after=' + restored.seq)).items[0].item, null)
  assert.equal((await a.api('history/' + doc.id)).length, 0)
})
test('安排提醒后打勾取消，改期和删除同步更新，拒绝无效文档', async (t) => {
  const { client, store } = await launch(t)
  const a = client('手机')
  await a.auth()
  const alarm = { id: 'task', text: '复习', date: '2026-12-31', due: '', at: Date.now() + day, done: false }
  const doc = item({ tasks: [alarm] })
  const first = await a.save(doc)
  assert.equal(store.get('SELECT * FROM alarms').at, alarm.at)
  const done = await a.save({ ...doc, tasks: [{ ...alarm, done: true }] }, first.seq)
  assert.equal(store.all('SELECT * FROM alarms').length, 0)
  const next = await a.save({ ...doc, tasks: [{ ...alarm, at: alarm.at + day }] }, done.seq)
  assert.equal(store.get('SELECT * FROM alarms').at, alarm.at + day)
  await a.save({ ...doc, deleted: Date.now() }, next.seq)
  assert.equal(store.all('SELECT * FROM alarms').length, 0)
  await a.api('save', { item: {}, op: 'test', base: 0 }, 400)
  await a.api(
    'notifications',
    { subscription: { endpoint: 'https://example.test/', keys: { auth: 'a', p256dh: 'b' } } },
    400,
  )
})
test('跨页增量拉取不会漏掉第 101 条记录', async (t) => {
  const { client, store } = await launch(t)
  const a = client('手机')
  const u = await a.auth()
  for (let i = 0; i < 101; i++)
    store.save({ uid: u.id, device: '手机' }, { op: randomUUID(), item: item(), base: 0 })
  const first = await a.api('pull')
  assert.equal(first.items.length, 100)
  assert.equal(first.more, true)
  const second = await a.api('pull?after=' + first.items.at(-1).seq)
  assert.equal(second.items.length, 1)
  assert.equal(second.more, false)
})
test('临时连接管理仅在本机启动模式下开放，未登录及非本地地址不能开启', async (t) => {
  const { client } = await launch(t, { DESKTOP: '1' })
  const a = client('电脑')
  assert.equal((await a.api('me')).desktop, true)
  await a.api('lan', undefined, 401)
  await a.auth()
  assert.equal((await a.api('lan')).active, null)
  await a.api('lan', { ip: '203.0.113.9' }, 400)
  assert.equal((await a.api('lan', { ip: null })).active, null)
  const production = await launch(t)
  const b = production.client('手机')
  assert.equal((await b.api('me')).desktop, false)
  await b.auth()
  await b.api('lan', undefined, 404)
})
test('首页、分享入口、应用清单和离线缓存中的文件均可用', { skip: !existsSync('dist/sw.js') }, async (t) => {
  const { client } = await launch(t)
  const a = client('电脑')
  const html = await (await a.request('/')).text()
  assert.ok(html.includes('manifest.webmanifest'))
  assert.equal(await (await a.request('/s/check')).text(), html)
  const manifest = await (await a.request('/manifest.webmanifest')).json()
  assert.equal(manifest.display, 'standalone')
  const sw = await (await a.request('/sw.js')).text()
  const list = JSON.parse(sw.match(/const files\s*=\s*(\[[^\n]+\])/)[1])
  assert.ok(list.includes('/index.html') && !list.some((name) => name.startsWith('/api')))
  for (const f of list) {
    const result = await a.request(f)
    assert.equal(result.status, 200, f)
    assert.ok((await result.arrayBuffer()).byteLength)
  }
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { launch, item } from './fixture.mjs'
import { TeamBuffer } from '../src/teamSync.ts'
import { randomUUID } from 'node:crypto'

async function setup(t) {
  const { client, store } = await launch(t)
  const a = client('Windows'),
    b = client('Android'),
    c = client('浏览器')
  const alice = await a.auth()
  const bob = await b.auth('register', { email: 'bob@example.test' })
  const seed = item({ title: '原文', body: '编写计划', tags: ['保密'], tasks: [], folder: 'personal' })
  const { seq } = await a.save(seed)
  const room = (await a.api('team', { action: 'create', title: '周会', source: seed.id, seq })).id
  const action = (who, action, fields = {}, status = 200) =>
    who.api('team', { action, room, ...fields }, status)
  const read = (who, after = -1, change = undefined, status = 200) =>
    who.api('team/live', { room, tab: 'active', after, change }, status)
  const join = async (role = 'editor') => {
    await action(a, 'invite', { email: bob.email, role })
    await action(b, 'answer', { accept: true })
  }
  return { a, b, c, alice, bob, store, room, action, read, join, seed }
}

test('按账号邀请，接受前不能读正文，角色变更和移除立即生效，个人原稿独立', async (t) => {
  const { a, b, c, alice, bob, room, action, read, seed } = await setup(t)
  await c.auth('register', { email: 'c@example.test' })
  assert.equal((await b.api('team')).rooms.length, 0)
  await action(a, 'invite', { email: bob.email, role: 'viewer' })
  const invited = await b.api('team')
  assert.equal(invited.rooms[0].pending, 1)
  assert.equal(invited.rooms[0].body, undefined)
  assert.deepEqual(invited.tasks, [])
  await read(b, -1, undefined, 403)
  await read(c, -1, undefined, 403)
  await action(c, 'answer', { accept: true }, 403)
  await action(b, 'answer', { accept: true })
  const session = await read(b)
  assert.deepEqual(session.doc, { title: '周会', body: '编写计划', assets: {} })
  assert.equal(session.role, 'viewer')
  await action(b, 'comment', { text: '评论' }, 403)
  await action(b, 'member', { user: alice.id, role: 'editor' }, 403)
  await action(b, 'archive', { value: true }, 403)
  await read(b, 0, { op: 'untrusted', title: [], body: [] }, 403)
  await action(a, 'member', { user: bob.id, role: 'commenter' })
  await action(b, 'comment', { text: '建议补充进度', quote: '计划' })
  const post = (await read(a)).comments[0]
  await action(a, 'comment', { text: '已添加', parent: post.id })
  await action(b, 'resolve', { id: post.id, done: true })
  const replies = (await read(b)).comments
  assert.equal(replies[0].done, 1)
  assert.equal(replies[1].parent, post.id)
  await action(b, 'comment', { text: '测试', parent: post.id }, 409)
  await action(b, 'task', { text: '计划', due: '', status: 'doing', assignee: null }, 403)
  await action(a, 'member', { user: bob.id, role: null })
  await read(b, -1, undefined, 403)
  await action(b, 'versions', {}, 403)
  assert.equal((await b.api('team')).rooms.length, 0)
  assert.equal((await a.api('pull?after=0')).items[0].item.body, seed.body)
  assert.equal((await b.api('pull?after=0')).items.length, 0)
  assert.equal((await a.api('team')).rooms[0].id, room)
})

test('两账号和同账号另一台设备同时打字，重发、重开、继续输入后收敛，历史版本可读', async (t) => {
  const { a, b, c, alice, bob, read, action, join } = await setup(t)
  await join()
  await c.auth('login')
  const page = await read(a)
  const devices = [a, b, c].map(() => new TeamBuffer({ ...page.doc, seq: 0, pending: [] }))
  const [one, two, three] = devices
  one.change({ title: '周会小结', body: '一起编写计划' }, randomUUID())
  two.change({ title: two.title, body: '编写计划 🌊' }, randomUUID())
  three.change({ title: three.title, body: '编写学习计划' }, randomUUID())
  const first = one.next()
  await read(a, 0, first)
  one.change({ title: one.title, body: '明天一起编写计划' }, randomUUID())
  const replay = await read(a, 0, first)
  assert.equal(replay.seq, 1)
  one.receive(replay.updates, alice.id)
  devices[1] = new TeamBuffer(two.draft())
  for (let i = 0; i < 6; i++) {
    for (const [j, who] of [b, c, a].entries()) {
      const tab = devices[[1, 2, 0][j]]
      const response = await read(who, tab.seq, tab.next())
      tab.receive(response.updates, j === 0 ? bob.id : alice.id)
    }
  }
  const result = await read(a)
  assert.equal(result.doc.body, '明天一起编写学习计划 🌊')
  assert.equal(result.doc.title, '周会小结')
  for (const tab of devices) {
    assert.equal(tab.body, result.doc.body)
    assert.equal(tab.title, result.doc.title)
    assert.equal(tab.seq, 4)
    assert.equal(tab.next(), undefined)
  }
  assert.equal(result.active.length, 3)
  await action(b, 'checkpoint', { seq: 4 })
  assert.equal((await action(b, 'versions'))[0].seq, 4)
  assert.equal((await action(a, 'readVersion', { seq: 0 })).body, '编写计划')
  await read(b, 4, { op: 'bad', title: [4], body: [-1] }, 400)
  assert.equal((await read(b)).seq, 4)
})

test('分工、日期校验、进度、并发保护、离开后解除指派及归档恢复', async (t) => {
  const { a, b, bob, action, read, join } = await setup(t)
  await join()
  const task = { text: '提交周报', assignee: bob.id, due: '2027-03-01', status: 'todo' }
  await action(a, 'task', { ...task, due: '2027-02-29' }, 400)
  await action(a, 'task', { ...task, assignee: 'other' }, 400)
  await action(a, 'task', task)
  const mine = (await b.api('team')).tasks[0]
  assert.equal(mine.assignee, bob.id)
  await action(b, 'task', { ...mine, status: 'doing' })
  await action(a, 'task', { ...mine, status: 'done' }, 409)
  const started = (await read(a)).tasks[0]
  assert.equal(started.status, 'doing')
  await action(b, 'task', { ...started, status: 'done' })
  assert.equal((await a.api('team')).tasks[0].status, 'done')
  await action(a, 'archive', { value: true })
  await read(b, -1, undefined, 403)
  assert.equal((await b.api('team')).rooms.length, 0)
  await action(a, 'archive', { value: false })
  await action(b, 'leave')
  const updated = (await read(a)).tasks[0]
  assert.equal(updated.assignee, null)
  await action(a, 'removeTask', { id: updated.id, version: updated.version })
  assert.equal((await read(a)).tasks.length, 0)
})

test('离线修改遇到撤销编辑权限会被拒绝，服务器正文保持原样', async (t) => {
  const { a, b, bob, action, read, join } = await setup(t)
  await join()
  const initial = await read(b)
  const phone = new TeamBuffer({ ...initial.doc, seq: initial.seq, pending: [] })
  phone.change({ ...initial.doc, body: '手机离线补充' }, randomUUID())
  await action(a, 'member', { user: bob.id, role: 'viewer' })
  await read(b, 0, phone.next(), 403)
  assert.equal((await read(a)).doc.body, initial.doc.body)
  assert.equal(new TeamBuffer(phone.draft()).body, '手机离线补充')
  await action(a, 'member', { user: bob.id, role: 'editor' })
  const result = await read(b, 0, phone.next())
  phone.receive(result.updates, bob.id)
  assert.equal(phone.next(), undefined)
  assert.equal((await read(a)).doc.body, '手机离线补充')
})

test('所有权交接需对方确认，注销创建者时把协作文档交给现有成员', async (t) => {
  const { a, b, c, alice, bob, room, action, read, join } = await setup(t)
  await join()
  await c.auth('register', { email: 'cara@example.test' })
  await action(b, 'handoff', { user: bob.id }, 403)
  await action(a, 'handoff', { user: alice.id }, 400)
  await action(a, 'handoff', { user: bob.id })
  const listed = (await b.api('team')).rooms[0]
  assert.equal(listed.handoffTo, bob.id)
  await action(a, 'cancelHandoff')
  await action(b, 'answerHandoff', { accept: true }, 409)
  await action(a, 'handoff', { user: bob.id })
  await action(b, 'answerHandoff', { accept: false })
  assert.equal((await read(a)).role, 'owner')
  await action(a, 'handoff', { user: bob.id })
  await action(b, 'answerHandoff', { accept: true })
  const after = await read(b)
  assert.equal(after.role, 'owner')
  assert.equal((await read(a)).role, 'editor')
  await action(a, 'archive', { value: true }, 403)
  await action(b, 'archive', { value: true })
  await action(b, 'archive', { value: false })
  await action(a, 'leave')
  await read(a, -1, undefined, 403)
  const successor = (await b.api('team')).rooms.find((item) => item.id === room)
  assert.equal(successor.role, 'owner')
  await a.api('account', { action: 'erase', password: 'example-1234' })
  const kept = await read(b)
  assert.equal(kept.doc.body, '编写计划')
  assert.equal(kept.role, 'owner')
})

test('创建者直接注销时，有其他成员的协作文档会自动交接', async (t) => {
  const { a, b, action, read, join } = await setup(t)
  await join()
  await action(a, 'task', { text: '保留任务', assignee: null, due: '', status: 'todo' })
  await a.api('account', { action: 'erase', password: 'example-1234' })
  const kept = await read(b)
  assert.equal(kept.role, 'owner')
  assert.equal(kept.doc.body, '编写计划')
  assert.equal(kept.tasks[0].text, '保留任务')
})

test('同一位置交叠输入、中文和表情修改经过重放不会重复，退出账号使会话失效', async (t) => {
  const { a, b, bob, alice, read, join } = await setup(t)
  await join()
  const page = await read(a)
  const left = new TeamBuffer({ ...page.doc, seq: 0, pending: [] })
  const right = new TeamBuffer({ ...page.doc, seq: 0, pending: [] })
  left.change({ ...page.doc, body: '📘编写计划' }, randomUUID())
  right.change({ ...page.doc, body: '📗编写计划' }, randomUUID())
  right.change({ ...page.doc, body: '📗编写计划\n明天' }, randomUUID())
  right.change({ ...page.doc, body: '📗编写计划\n明天分享' }, randomUUID())
  left.receive((await read(a, 0, left.next())).updates, alice.id)
  for (let i = 0; i < 3; i++) {
    const res = await read(b, right.seq, right.next())
    right.receive(res.updates, bob.id)
    right.receive(res.updates, bob.id)
  }
  left.receive((await read(a, left.seq)).updates, alice.id)
  assert.equal(left.body, right.body)
  assert.equal(left.body, '📘📗编写计划\n明天分享')
  assert.equal(left.body, (await read(b)).doc.body)
  await b.api('logout', {})
  await read(b, -1, undefined, 401)
})

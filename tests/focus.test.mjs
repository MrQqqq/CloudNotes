import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import test from 'node:test'
import assert from 'node:assert/strict'
import { schema } from '../shared/model.mjs'
import { launch, example, item } from './fixture.mjs'
import {
  applyTimeBlock,
  blocksOverlap,
  blocksOnDay,
  clampBlock,
  clearTimeBlock,
  findOverlaps,
  hasTimeBlock,
  moveTimeBlock,
  resizeTimeBlock,
} from '../src/timeBlockStore.ts'
import {
  closeHabitDB,
  currentStreak,
  loadHabits,
  longestStreak,
  saveHabits,
  toggleCompletion,
  weekHabitRate,
} from '../src/habitStore.ts'
import { clipItem } from '../server/clip.mjs'

globalThis.BroadcastChannel = undefined

const task = (extra = {}) => ({
  id: 'block-1',
  text: '写提纲',
  date: '2026-12-31',
  due: '',
  at: 0,
  done: false,
  ...extra,
})

test('时间块会吸附到刻度，重叠判断覆盖同一天的交叉时段', () => {
  assert.deepEqual(clampBlock(67, 80), { start: 60, end: 75 })
  const morning = applyTimeBlock(task(), '2026-12-31', 9 * 60, 10 * 60)
  const overlap = applyTimeBlock(task({ id: 'block-2' }), '2026-12-31', 9 * 60 + 30, 11 * 60)
  const later = applyTimeBlock(task({ id: 'block-3' }), '2026-12-31', 10 * 60, 11 * 60)
  const otherDay = applyTimeBlock(task({ id: 'block-4' }), '2027-01-01', 9 * 60, 10 * 60)
  assert.equal(hasTimeBlock(morning), true)
  assert.equal(blocksOverlap(morning, overlap), true)
  assert.equal(blocksOverlap(morning, later), false)
  assert.equal(blocksOverlap(morning, otherDay), false)
  const moved = moveTimeBlock(morning, '2026-12-31', 14 * 60)
  assert.equal(moved.start, 14 * 60)
  assert.equal(moved.end, 15 * 60)
  const resized = resizeTimeBlock(morning, 10 * 60 + 30)
  assert.equal(resized.end, 10 * 60 + 30)
  const cleared = clearTimeBlock(morning)
  assert.equal(hasTimeBlock(cleared), false)
  const parsed = schema.parse({
    id: 'doc-block',
    kind: 'task',
    title: '写提纲',
    body: '',
    created: 1,
    time: 1,
    deleted: 0,
    folder: '',
    tags: [],
    star: false,
    archived: false,
    mode: 'rich',
    tasks: [morning],
    assets: {},
  })
  assert.equal(parsed.tasks[0].start, 540)
  assert.equal(parsed.tasks[0].end, 600)
})

test('时间块写入计划后可以重新读出，并找出同一天的重叠项', async () => {
  globalThis.indexedDB = new IDBFactory()
  globalThis.window = Object.assign(new EventTarget(), { setTimeout })
  globalThis.document = new EventTarget()
  globalThis.BroadcastChannel = undefined
  const data = await import('../src/data.ts?time-blocks')
  const first = applyTimeBlock(data.task('晨间写作', '2026-12-31'), '2026-12-31', 8 * 60, 9 * 60)
  const second = applyTimeBlock(data.task('核对清单', '2026-12-31'), '2026-12-31', 8 * 60 + 30, 9 * 60 + 30)
  const doc = data.blank('task', { title: first.text, tasks: [first] })
  const other = data.blank('task', { title: second.text, tasks: [second] })
  await data.put(doc)
  await data.put(other)
  const stored = Object.values(data.current().entries).map((entry) => entry.item)
  const day = blocksOnDay(stored, '2026-12-31')
  assert.equal(day.length, 2)
  assert.equal(day[0].start, 480)
  assert.equal(findOverlaps(day, day[0]).length, 1)
  const again = await data.localEntries('guest')
  assert.equal(again.find((entry) => entry.item.id === doc.id).item.tasks[0].end, 540)
  ;(await data.localDB).close()
})

test('习惯连续天数按设定星期计算，并写入 IndexedDB', async () => {
  globalThis.indexedDB = new IDBFactory()
  const habit = {
    id: 'habitread',
    name: '晨读',
    days: [1, 2, 3, 4, 5],
    color: '#0f766e',
    icon: 'book',
    completions: ['2026-12-28', '2026-12-29', '2026-12-30'],
    created: 1,
    archived: false,
  }
  assert.equal(currentStreak(habit, '2026-12-31'), 3)
  const checked = toggleCompletion(habit, '2026-12-31')
  assert.equal(currentStreak(checked, '2026-12-31'), 4)
  assert.equal(longestStreak(checked), 4)
  const weekend = { ...habit, days: [6, 7], completions: ['2026-12-26', '2026-12-27'] }
  assert.equal(currentStreak(weekend, '2026-12-31'), 2)
  assert.equal(longestStreak(weekend), 2)
  const saved = await saveHabits('guest', [checked])
  assert.equal((await loadHabits('guest'))[0].name, '晨读')
  assert.equal(saved[0].completions.includes('2026-12-31'), true)
  const rate = weekHabitRate([checked], '2026-12-28', '2027-01-03', '2026-12-31')
  assert.equal(rate.expected, 4)
  assert.equal(rate.done, 4)
  assert.equal(rate.rate, 100)
  await closeHabitDB()
})

test('周复盘汇总完成计划、笔记和格式化正文', async () => {
  globalThis.BroadcastChannel = undefined
  const { collectCompletedTasks, collectNotes, formatWeeklyReview, weekBounds } = await import(
    '../src/weeklyReviewStore.ts'
  )
  const { start, end } = weekBounds('2026-12-31')
  assert.equal(start, '2026-12-28')
  assert.equal(end, '2027-01-03')
  const items = [
    {
      id: 'plan-a',
      kind: 'task',
      title: '交稿',
      deleted: 0,
      archived: false,
      created: Date.parse('2026-12-20T10:00:00'),
      time: Date.parse('2026-12-30T10:00:00'),
      tasks: [{ text: '交稿', done: true, date: '2026-12-30', due: '' }],
    },
    {
      id: 'note-a',
      kind: 'doc',
      title: '会议记录',
      body: '会议记录',
      deleted: 0,
      archived: false,
      created: Date.parse('2026-12-29T09:00:00'),
      time: Date.parse('2026-12-29T09:00:00'),
      tasks: [],
    },
    {
      id: 'note-b',
      kind: 'memo',
      title: '旧备忘',
      body: '旧备忘',
      deleted: 0,
      archived: false,
      created: Date.parse('2026-12-01T09:00:00'),
      time: Date.parse('2026-12-30T18:00:00'),
      tasks: [],
    },
  ]
  assert.deepEqual(collectCompletedTasks(items, start, end), [{ text: '交稿', date: '2026-12-30' }])
  const notes = collectNotes(items, start, end)
  assert.equal(notes.created[0].title, '会议记录')
  assert.equal(notes.updated[0].title, '旧备忘')
  const text = formatWeeklyReview({
    start,
    end,
    completedTasks: [{ text: '交稿', date: '2026-12-30' }],
    focusMinutes: 50,
    habitRate: 80,
    habitDone: 4,
    habitExpected: 5,
    readingMinutes: 35,
    notesCreated: notes.created,
    notesUpdated: notes.updated,
  })
  assert.match(text, /本周复盘/)
  assert.match(text, /番茄专注 50 分钟/)
  assert.match(text, /完成率 80%/)
  assert.match(text, /阅读 35 分钟/)
  assert.match(text, /新建 1 篇，更新 1 篇/)
  const data = await import('../src/data.ts')
  ;(await data.localDB).close()
})

test('网页剪藏接口支持本机队列、账号令牌和扩展来源', async (t) => {
  const { client, url } = await launch(t)
  const guest = client('剪藏')
  const local = await guest.request('/api/clip', {
    method: 'POST',
    headers: { 'x-cloudnotes': '1', 'content-type': 'application/json' },
    body: JSON.stringify({
      title: '本地文章',
      url: 'https://example.test/local',
      text: '选中的一段',
      destination: 'inbox',
    }),
  })
  assert.equal(local.status, 200)
  const queued = await local.json()
  assert.equal(queued.local, true)
  const pending = await (await guest.request('/api/clips')).json()
  assert.equal(pending.items[0].title, '本地文章')
  const ack = await guest.request('/api/clips/ack', {
    method: 'POST',
    headers: { 'x-cloudnotes': '1', 'content-type': 'application/json' },
    body: JSON.stringify({ ids: [queued.id] }),
  })
  assert.equal(ack.status, 200)
  assert.equal((await (await guest.request('/api/clips')).json()).items.length, 0)

  const user = client('电脑')
  await user.auth()
  const tokenRes = await user.request('/api/clip/token', {
    method: 'POST',
    headers: {
      origin: 'chrome-extension://cloudnotesclipper',
      'x-cloudnotes': '1',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: example.email, password: example.password }),
  })
  assert.equal(tokenRes.status, 200)
  const { token } = await tokenRes.json()
  const clipped = await fetch(url + '/api/clip', {
    method: 'POST',
    headers: {
      origin: 'chrome-extension://cloudnotesclipper',
      'x-cloudnotes': '1',
      'x-clip-token': token,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      title: '远程文章',
      url: 'https://example.test/remote',
      excerpt: '正文摘录',
      destination: 'reading',
    }),
  })
  assert.equal(clipped.status, 200)
  const saved = await clipped.json()
  assert.equal(saved.local, false)
  const pulled = await user.api('pull?after=0')
  const note = pulled.items.find((row) => row.item.id === saved.id).item
  assert.equal(note.kind, 'memo')
  assert.deepEqual(note.tags, ['待读'])
  assert.match(note.body, /远程文章/)
  const built = clipItem({
    title: '笔记页',
    url: 'https://example.test/note',
    text: '一段话',
    destination: 'notes',
  })
  assert.equal(built.kind, 'doc')
  await user.api('clip', { title: '', url: 'bad' }, 400)
})

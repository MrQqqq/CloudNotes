import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import test from 'node:test'
import assert from 'node:assert/strict'
import { rowsOf, splitAnchor, schema } from '../shared/model.mjs'
import {
  nextRepeatDay,
  nextOccurrence,
  advanceRecurring,
  completePlanTask,
  addMonths,
  repeatFromRrule,
  rruleOf,
} from '../src/planRecurrence.ts'
import { exportPlansIcs, importPlansIcs, eventsToTasks } from '../src/icsCalendar.ts'
import { comparePriority, filterByPriority, quadrantGroups, sortPlans } from '../src/planPriority.ts'
import {
  defaultFocusPrefs,
  loadFocusPrefs,
  saveFocusPrefs,
  logFocusSession,
  todayFocusStats,
  normalizePrefs,
  closeFocusDB,
} from '../src/pomodoroStore.ts'
import { taskInView } from '../src/calendar.ts'

const plan = (extra = {}) => ({
  id: 'plan-1',
  text: '复盘',
  date: '2026-12-31',
  due: '',
  done: false,
  at: 0,
  ...extra,
})

test('重复规则能算出每天、工作日、每周、每月和自定义间隔的下一次', () => {
  assert.equal(nextRepeatDay({ kind: 'daily' }, '2026-12-31'), '2027-01-01')
  assert.equal(nextRepeatDay({ kind: 'weekdays' }, '2026-12-31'), '2027-01-01')
  assert.equal(nextRepeatDay({ kind: 'weekdays' }, '2027-01-01'), '2027-01-04')
  assert.equal(nextRepeatDay({ kind: 'weekly' }, '2026-12-31'), '2027-01-07')
  assert.equal(nextRepeatDay({ kind: 'monthly' }, '2026-01-31'), '2026-02-28')
  assert.equal(addMonths('2028-01-31', 1), '2028-02-29')
  assert.equal(nextRepeatDay({ kind: 'interval', n: 3, unit: 'day' }, '2026-12-31'), '2027-01-03')
  assert.equal(nextRepeatDay({ kind: 'interval', n: 2, unit: 'week' }, '2026-12-31'), '2027-01-14')
  assert.equal(nextOccurrence({ kind: 'daily' }, '2026-12-28', '2026-12-31'), '2026-12-31')
})

test('完成重复任务会记下本次并推进到下一次，普通任务只切换完成状态', () => {
  const recurring = plan({ repeat: { kind: 'daily' }, date: '2026-12-30', due: '2026-12-31' })
  const next = completePlanTask(recurring, '2026-12-31')
  assert.equal(next.done, false)
  assert.equal(next.lastDone, '2026-12-31')
  assert.equal(next.doneCount, 1)
  assert.equal(next.date, '2026-12-31')
  assert.equal(next.due, '2027-01-01')
  const once = completePlanTask(plan(), '2026-12-31')
  assert.equal(once.done, true)
  assert.equal(completePlanTask(once, '2026-12-31').done, false)
  const advanced = advanceRecurring(plan({ repeat: { kind: 'weekly' }, date: '2026-12-31' }), '2026-12-31')
  assert.equal(advanced.date, '2027-01-07')
})

test('优先级筛选、排序和四象限分组保持 P1 到 P4 的对应关系', () => {
  const list = [
    { t: plan({ id: 'a', text: '低', priority: 4 }) },
    { t: plan({ id: 'b', text: '高', priority: 1 }) },
    { t: plan({ id: 'c', text: '无' }) },
    { t: plan({ id: 'd', text: '中', priority: 2 }) },
  ]
  assert.deepEqual(
    sortPlans(list, () => 0).map((x) => x.t.id),
    ['b', 'd', 'a', 'c'],
  )
  assert.deepEqual(
    filterByPriority(list, 1).map((x) => x.t.id),
    ['b'],
  )
  assert.deepEqual(
    filterByPriority(list, 0).map((x) => x.t.id),
    ['c'],
  )
  const groups = quadrantGroups(list)
  assert.equal(groups.p1[0].t.text, '高')
  assert.equal(groups.p2[0].t.text, '中')
  assert.equal(groups.p4[0].t.text, '低')
  assert.equal(groups.none[0].t.text, '无')
  assert.ok(comparePriority({ priority: 1 }, { priority: 3 }) < 0)
  assert.ok(taskInView(plan(), '四象限', '2026-01-01', '2026-01-01'))
})

test('日历导出再导入能保留标题、日期、优先级和重复规则', () => {
  const items = [
    {
      id: 'doc-1',
      kind: 'task',
      title: '提交评审稿',
      deleted: 0,
      tasks: [
        plan({
          id: 'taskics01',
          text: '提交评审稿',
          date: '2026-12-30',
          due: '2026-12-31',
          priority: 1,
          repeat: { kind: 'weekdays' },
        }),
      ],
    },
  ]
  const ics = exportPlansIcs(items, Date.UTC(2026, 11, 31, 2, 0, 0))
  assert.match(ics, /BEGIN:VCALENDAR/)
  assert.match(ics, /SUMMARY:提交评审稿/)
  assert.match(ics, /RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR/)
  const events = importPlansIcs(ics)
  assert.equal(events.length, 1)
  assert.equal(events[0].text, '提交评审稿')
  assert.equal(events[0].date, '2026-12-30')
  assert.equal(events[0].due, '2026-12-31')
  assert.equal(events[0].priority, 1)
  assert.deepEqual(events[0].repeat, { kind: 'weekdays' })
  const folded = 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nSUMMARY:跨行\r\n 标题\r\nDTSTART;VALUE=DATE:20270102\r\nRRULE:FREQ=DAILY;INTERVAL=3\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
  const again = importPlansIcs(folded)
  assert.equal(again[0].text, '跨行标题')
  assert.equal(again[0].date, '2027-01-02')
  assert.deepEqual(again[0].repeat, { kind: 'interval', n: 3, unit: 'day' })
  assert.equal(rruleOf({ kind: 'monthly' }), 'FREQ=MONTHLY')
  assert.deepEqual(repeatFromRrule('FREQ=WEEKLY;INTERVAL=2'), { kind: 'interval', n: 2, unit: 'week' })
  const tasks = eventsToTasks(events, () => 'imported01')
  assert.equal(tasks[0].task.id, 'imported01')
  assert.equal(schema.parse({
    id: 'imported01',
    kind: 'task',
    title: '提交评审稿',
    body: '',
    created: 1,
    time: 1,
    deleted: 0,
    folder: '',
    tags: [],
    star: false,
    archived: false,
    mode: 'rich',
    tasks: [tasks[0].task],
    assets: {},
  }).tasks[0].priority, 1)
})

test('番茄钟偏好和完成的专注记录会写入 IndexedDB，并汇总当天次数与分钟', async () => {
  globalThis.indexedDB = new IDBFactory()
  assert.deepEqual(normalizePrefs({ focus: 0, shortBreak: 99 }), { focus: 1, shortBreak: 60, longBreak: 15, rounds: 4 })
  const prefs = await saveFocusPrefs({ focus: 30, shortBreak: 6, longBreak: 18, rounds: 3 })
  assert.deepEqual(await loadFocusPrefs(), prefs)
  assert.equal(defaultFocusPrefs.focus, 25)
  await logFocusSession({
    started: Date.parse('2026-12-31T01:00:00'),
    ended: Date.parse('2026-12-31T01:25:00'),
    minutes: 25,
    kind: 'focus',
    day: '2026-12-31',
    taskText: '写提纲',
  })
  await logFocusSession({
    started: Date.parse('2026-12-31T01:30:00'),
    ended: Date.parse('2026-12-31T01:35:00'),
    minutes: 5,
    kind: 'short',
    day: '2026-12-31',
  })
  await logFocusSession({
    started: Date.parse('2026-12-30T01:00:00'),
    ended: Date.parse('2026-12-30T01:25:00'),
    minutes: 25,
    kind: 'focus',
    day: '2026-12-30',
  })
  const today = await todayFocusStats('2026-12-31')
  assert.equal(today.count, 1)
  assert.equal(today.minutes, 25)
  assert.equal(today.sessions[0].taskText, '写提纲')
  await closeFocusDB()
})

test('清单锚点在改写文字后仍能对上计划，旧的纯文本关联也会补上稳定编号', async () => {
  globalThis.indexedDB = new IDBFactory()
  globalThis.window = Object.assign(new EventTarget(), { setTimeout })
  globalThis.document = new EventTarget()
  globalThis.BroadcastChannel = undefined
  const data = await import('../src/data.ts?plan-links')
  const raw = '复习阅读材料'
  const doc = data.blank('doc', {
    body: '- [ ] ' + raw,
    tasks: [{ ...data.task(raw), line: 0, raw }],
  })
  const stamped = data.ensureAnchors(doc)
  assert.ok(stamped.tasks[0].anchor)
  assert.match(stamped.body, /<!--cn:[a-f0-9]+-->/)
  assert.equal(rowsOf(stamped.body)[0].raw, raw)
  assert.equal(splitAnchor('复习阅读材料 <!--cn:abcd1234-->').anchor, 'abcd1234')
  const edited = data.reconcile(stamped, stamped.body.replace('复习阅读材料', '精读第三章'))
  assert.equal(!!edited.tasks[0].detached, false)
  assert.equal(edited.tasks[0].text, '精读第三章')
  assert.equal(edited.tasks[0].anchor, stamped.tasks[0].anchor)
  const moved = data.reconcile(edited, '前言\n' + edited.body)
  assert.equal(moved.tasks[0].line, 1)
  assert.equal(moved.tasks[0].anchor, stamped.tasks[0].anchor)
  const legacy = data.reconcile(doc, '- [ ] 复习阅读材料')
  assert.ok(legacy.tasks[0].anchor)
  assert.equal(legacy.tasks[0].detached, false)
  const recurring = data.settlePlans(
    data.withTask(legacy, { ...legacy.tasks[0], done: true, repeat: { kind: 'daily' }, date: '2026-12-31' }),
    '2026-12-31',
  )
  assert.equal(recurring.tasks[0].done, false)
  assert.equal(recurring.tasks[0].date, '2027-01-01')
  assert.ok(recurring.body.includes('[ ]'))
  ;(await data.localDB).close()
})

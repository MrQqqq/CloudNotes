import test from 'node:test'
import assert from 'node:assert/strict'
import {
  monthDays,
  monthProgress,
  shiftMonth,
  pendingByDay,
  plannedForWeek,
  taskInView,
  overdue,
  onDay,
  scheduleTask,
  goalWeek,
  reminderTime,
  localMinute,
} from '../src/calendar.ts'

test('月历按周一到周日排列，覆盖闰日、跨年、四周与六周的月份', () => {
  const dec = monthDays('2026-12-29')
  assert.equal(dec[0], '2026-11-30')
  assert.equal(dec.at(-1), '2027-01-03')
  assert.equal(monthDays('2021-02-10').length, 28)
  assert.ok(monthDays('2028-02-15').includes('2028-02-29'))
  const long = monthDays('2026-03-02')
  assert.equal(long.length, 42)
  assert.equal(new Set(long).size, long.length)
})

test('月度进度按任务计数，跨月计划不重复，忽略未安排和月外任务', () => {
  const plans = [
    { date: '2028-01-31', due: '2028-03-01', done: false },
    { date: '2028-02-29', done: true },
    { due: '2028-01-30', done: false },
    { date: '', due: '', done: true },
  ].map((t) => ({ t }))
  const work = [
    { due: '2028-02-01', status: 'done' },
    { due: '2028-02-29', status: 'todo' },
    { due: '2028-03-01', status: 'todo' },
    { due: '', status: 'done' },
  ]
  assert.deepEqual(monthProgress('2028-02-08', plans, work), { total: 4, done: 2 })
  assert.deepEqual(monthProgress('2028-12-31', plans), { total: 0, done: 0 })
})

test('跨月份尽量保留选中日期，月底不跳到下下月', () => {
  assert.equal(shiftMonth('2028-01-31', 1), '2028-02-29')
  assert.equal(shiftMonth('2027-03-31', -1), '2027-02-28')
  assert.equal(shiftMonth('2026-12-29', 1), '2027-01-29')
})

test('计划日与截止日相同只计一次，完成或未安排时不标记', () => {
  const a = '2026-12-29',
    b = '2027-01-02'
  const pair = (date, due, done = false) => ({ t: { date, due, done } })
  const values = pendingByDay(
    [pair(a, a), pair(b, a), pair('', b), pair(a, b, true), pair('', '')],
    [a, b],
    '2026-12-01',
  )
  assert.deepEqual(
    [...values],
    [
      [a, 2],
      [b, 2],
    ],
  )
})

test('本周概览和周计划按同一规则统计，优先使用明确设置的目标周', () => {
  const start = '2026-12-28',
    end = '2027-01-03'
  const belongs = (date, due, goal) => plannedForWeek({ date, due, goal }, start, end)
  assert.ok(belongs(start, ''))
  assert.ok(belongs('', end))
  assert.ok(belongs('', '', start))
  assert.ok(!belongs('2027-01-04', ''))
  assert.ok(!belongs(start, '', '2027-01-04'))
})

test('团队分工按截止日进入日、周、月视图，逾期未完成项回到今天', async () => {
  const { teamTaskInView } = await import('../src/calendar.ts')
  const day = '2026-12-29'
  const match = (due, filter = '当天', status = 'todo') => teamTaskInView({ due, status }, filter, day, day)
  assert.ok(match(day, '月历'))
  assert.ok(match('2026-12-28'))
  assert.ok(!match('2026-12-28', '当天', 'done'))
  assert.ok(match('', '未安排'))
  assert.ok(match('2027-01-03', '本周'))
  assert.ok(!match('2027-01-04', '本周'))
  assert.ok(match('2027-01-05', '未来 7 天'))
  assert.ok(match('', '我的分工'))
})

const plan = (date, due = '') => ({ id: 'test', text: '复盘', date, due, done: false, at: 0 })

test('跨年任务在每个在途日期显示，截止日当天仍不逾期，完成后清空角标', () => {
  const t = plan('2026-12-31', '2027-01-05')
  const days = monthDays('2027-01-01')
  const counts = pendingByDay([{ t }], days, '2027-01-01')
  assert.equal(counts.size, 6)
  assert.equal(counts.get('2027-01-02'), 1)
  for (const d of days) {
    assert.equal(taskInView(t, '月历', d, '2027-01-01'), counts.has(d))
    assert.equal(taskInView(t, '当天', d, '2027-01-01'), counts.has(d))
  }
  assert.equal(overdue(t, '2027-01-04'), false)
  assert.equal(overdue(t, '2027-01-05'), false)
  assert.equal(overdue(t, '2027-01-06'), true)
  assert.equal(pendingByDay([{ t }], days, '2027-01-06').get('2027-01-06'), 1)
  assert.ok(!taskInView({ ...t, done: true }, '当天', '2027-01-06', '2027-01-06'))
  assert.equal(pendingByDay([{ t: { ...t, done: true } }], days, '2027-01-01').size, 0)
})

test('只选开始或截止、未安排、同日和横跨完整一周的计划都能按视图查询', () => {
  const day = '2028-02-29'
  for (const t of [plan(day), plan('', day), plan(day, day)]) {
    assert.ok(onDay(t, day))
    assert.ok(!onDay(t, '2028-02-28'))
    assert.ok(!overdue(t, day))
    assert.ok(overdue(t, '2028-03-01'))
    assert.equal(pendingByDay([{ t }], [day], day).get(day), 1)
  }
  assert.ok(taskInView(plan(''), '未安排', day, day))
  assert.ok(!taskInView(plan(''), '当天', day, day))
  const long = plan('2026-01-01', '2048-12-31')
  assert.ok(taskInView(long, '未来 7 天', day, day))
  assert.ok(taskInView(long, '本周', day, day))
  assert.equal(pendingByDay([{ t: long }], monthDays(day), day).size, monthDays(day).length)
})

test('拒绝反向新计划，旧记录两端可找回，改期同步更新勾选的目标周', () => {
  const t = { ...plan('2026-12-31', '2027-01-15'), goal: '2026-12-28' }
  const changed = { ...t, date: '2027-01-07' }
  assert.equal(scheduleTask(changed, '', t).goal, '2027-01-04')
  assert.equal(goalWeek(changed, '', t), '2027-01-04')
  assert.equal(scheduleTask({ ...changed, goal: undefined }, '', t).goal, undefined)
  const invalid = { ...t, due: '2026-12-01' }
  assert.throws(() => scheduleTask(invalid, '', t), /截止日期/)
  assert.ok(onDay(invalid, invalid.due))
  assert.ok(onDay(invalid, invalid.date))
  assert.ok(!onDay(invalid, '2026-12-15'))
})

test('提醒按设备本地时间保存，拒绝不存在的日期和过期的新提醒，编辑文字不丢原提醒', () => {
  const time = '2028-02-29T22:05'
  const stamp = reminderTime(time, 0, 0)
  assert.equal(localMinute(stamp), time)
  assert.throws(() => reminderTime('2027-02-29T10:00', 0, 0), /不存在/)
  assert.throws(() => reminderTime(time, 0, stamp), /未来/)
  assert.equal(reminderTime(time, stamp + 456, stamp + 5000), stamp + 456)
  const original = { ...plan(''), at: new Date('2018-05-01T13:59').getTime() }
  assert.throws(() => scheduleTask(original, localMinute(original.at), original, true), /未来/)
  assert.equal(scheduleTask(original, localMinute(original.at), original).at, original.at)
  assert.equal(scheduleTask(original, '', original).at, 0)
})

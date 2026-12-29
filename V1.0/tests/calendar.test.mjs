import test from 'node:test'
import assert from 'node:assert/strict'
import { monthDays, shiftMonth, pendingByDay, plannedForWeek } from '../src/calendar.ts'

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

test('跨月份尽量保留选中日期，月底不跳到下下月', () => {
  assert.equal(shiftMonth('2028-01-31', 1), '2028-02-29')
  assert.equal(shiftMonth('2027-03-31', -1), '2027-02-28')
  assert.equal(shiftMonth('2026-12-29', 1), '2027-01-29')
})

test('计划日与截止日相同只计一次，完成或未安排时不标记', () => {
  const a = '2026-12-29',
    b = '2027-01-02'
  const pair = (date, due, done = false) => ({ t: { date, due, done } })
  const values = pendingByDay([pair(a, a), pair(b, a), pair('', b), pair(a, b, true), pair('', '')])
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

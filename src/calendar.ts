import type { Task } from './data.ts'

export const iso = (date = new Date()) =>
  [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-')
export const shift = (day: string, n: number) => {
  const d = new Date(day + 'T12:00:00')
  d.setDate(d.getDate() + n)
  return iso(d)
}
export const monday = (day: string) => shift(day, -((new Date(day + 'T12:00:00').getDay() + 6) % 7))

export function monthDays(date: string) {
  const first = date.slice(0, 7) + '-01'
  const start = monday(first)
  const end = new Date(first + 'T12:00:00')
  end.setMonth(end.getMonth() + 1, 0)
  const last = shift(monday(iso(end)), 6)
  const days: string[] = []
  for (let day = start; day <= last && days.length < 42; day = shift(day, 1)) days.push(day)
  return days
}

export function shiftMonth(date: string, offset: number) {
  const base = new Date(date.slice(0, 7) + '-01T12:00:00')
  base.setMonth(base.getMonth() + offset)
  const end = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate()
  base.setDate(Math.min(Number(date.slice(-2)), end))
  return iso(base)
}

type Schedule = Pick<Task, 'date' | 'due'>
type Plan = Schedule & Pick<Task, 'done' | 'goal'>

export function overlaps(t: Schedule, start: string, end: string) {
  // Older clients allowed a deadline before the start. Keep both recorded days visible.
  if (t.date && t.due && t.date > t.due) return [t.date, t.due].some((d) => d >= start && d <= end)
  return !!(t.date || t.due) && (t.date || t.due) <= end && (t.due || t.date) >= start
}
export const onDay = (t: Schedule, day: string) => overlaps(t, day, day)
export function overdue(t: Plan, today = iso()) {
  const end = t.due || t.date
  return !t.done && !!end && end < today
}
export function plannedForWeek(t: Schedule & Pick<Task, 'goal'>, start: string, end: string) {
  return t.goal ? t.goal === start : overlaps(t, start, end)
}
export function taskInView(t: Plan, filter: string, day: string, today = iso()) {
  if (filter === '我的分工') return false
  if (filter === '四象限' || filter === '时间块' || filter === '习惯' || filter === '周复盘') return true
  if (filter === '未安排') return !t.date && !t.due
  if (filter === '未来 7 天') return overlaps(t, shift(today, 1), shift(today, 7))
  if (filter === '本周') return plannedForWeek(t, monday(day), shift(monday(day), 6))
  return onDay(t, day) || (day === today && overdue(t, today))
}

// Only visit the visible week/month, even for plans lasting many years.
export function pendingByDay(all: { t: Plan }[], days: string[], today = iso()) {
  const counts = new Map<string, number>()
  for (const { t } of all) {
    if (t.done || (!t.date && !t.due)) continue
    for (const day of days) if (taskInView(t, '当天', day, today)) counts.set(day, (counts.get(day) || 0) + 1)
  }
  return counts
}

// Count each plan once, including multi-day plans that start outside the visible month.
export function monthProgress(
  date: string,
  plans: { t: Plan }[],
  work: { due: string; status: string }[] = [],
) {
  const first = date.slice(0, 7) + '-01'
  const last = shift(shiftMonth(first, 1), -1)
  let total = 0
  let done = 0
  for (const { t } of plans) {
    if (!overlaps(t, first, last)) continue
    total++
    if (t.done) done++
  }
  for (const w of work) {
    if (!w.due || w.due < first || w.due > last) continue
    total++
    if (w.status === 'done') done++
  }
  return { total, done }
}

export const localMinute = (stamp: number) => {
  const d = new Date(stamp)
  return iso(d) + 'T' + d.toTimeString().slice(0, 5)
}

export function reminderTime(value: string, original = 0, now = Date.now()) {
  if (!value) return 0
  if (original && localMinute(original) === value) return original
  const stamp = new Date(value).getTime()
  if (!Number.isFinite(stamp) || localMinute(stamp) !== value) throw Error('这个时间不存在，请重新选择')
  if (stamp <= now) throw Error('请选择未来的提醒时间')
  return stamp
}

export function goalWeek(t: Task, at: string, original: Task, today = iso()) {
  const day = t.date || t.due || at.slice(0, 10)
  if (t.goal && t.goal === original.goal && day === (original.date || original.due)) return t.goal
  return monday(day || today)
}

export function scheduleTask(t: Task, at: string, original: Task, fresh = false) {
  const date = t.date || (!t.due ? at.slice(0, 10) : '')
  if (date && t.due && date > t.due) throw Error('截止日期不能早于开始日期')
  const goal = t.goal ? goalWeek(t, at, original) : undefined
  return { ...t, date, goal, at: reminderTime(at, fresh ? 0 : original.at) }
}

// Team tasks only have one deadline. Keep undated work visible in its own view.
export function teamTaskInView(
  w: { due: string; status: string },
  filter: string,
  date: string,
  today = iso(),
) {
  if (filter === '我的分工') return true
  if (filter === '未安排') return !w.due
  if (filter === '未来 7 天') return w.due > today && w.due <= shift(today, 7)
  if (filter === '本周') return w.due >= monday(date) && w.due <= shift(monday(date), 6)
  return w.due === date || (date === today && w.status !== 'done' && !!w.due && w.due < today)
}

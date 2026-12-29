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

export function pendingByDay(all: { t: Pick<Task, 'date' | 'due' | 'done'> }[]) {
  const counts = new Map<string, number>()
  for (const { t } of all) {
    if (t.done) continue
    for (const d of new Set([t.date, t.due])) if (d) counts.set(d, (counts.get(d) || 0) + 1)
  }
  return counts
}

export function plannedForWeek(t: Pick<Task, 'date' | 'due' | 'goal'>, start: string, end: string) {
  return t.goal ? t.goal === start : [t.date, t.due].some((date) => date >= start && date <= end)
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

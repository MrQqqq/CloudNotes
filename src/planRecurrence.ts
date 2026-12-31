import { iso, shift, monday, localMinute } from './calendar.ts'
import type { Task } from './data.ts'

export type RepeatKind = 'daily' | 'weekdays' | 'weekly' | 'monthly' | 'interval'
export type RepeatRule = {
  kind: RepeatKind
  n?: number
  unit?: 'day' | 'week'
}

export const repeatChoices: { kind: RepeatKind | ''; label: string }[] = [
  { kind: '', label: '不重复' },
  { kind: 'daily', label: '每天' },
  { kind: 'weekdays', label: '工作日' },
  { kind: 'weekly', label: '每周' },
  { kind: 'monthly', label: '每月' },
  { kind: 'interval', label: '自定义间隔' },
]

export function repeatLabel(rule?: RepeatRule) {
  if (!rule) return ''
  if (rule.kind === 'daily') return '每天'
  if (rule.kind === 'weekdays') return '工作日'
  if (rule.kind === 'weekly') return '每周'
  if (rule.kind === 'monthly') return '每月'
  const n = Math.max(1, rule.n || 1)
  return rule.unit === 'week' ? '每 ' + n + ' 周' : '每 ' + n + ' 天'
}

const weekday = (day: string) => new Date(day + 'T12:00:00').getDay()

export function addMonths(day: string, n: number) {
  const d = new Date(day + 'T12:00:00')
  const date = d.getDate()
  d.setDate(1)
  d.setMonth(d.getMonth() + n)
  const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  d.setDate(Math.min(date, last))
  return iso(d)
}

export function nextRepeatDay(rule: RepeatRule, from: string) {
  if (rule.kind === 'daily') return shift(from, 1)
  if (rule.kind === 'weekdays') {
    let next = shift(from, 1)
    while (weekday(next) === 0 || weekday(next) === 6) next = shift(next, 1)
    return next
  }
  if (rule.kind === 'weekly') return shift(from, 7)
  if (rule.kind === 'monthly') return addMonths(from, 1)
  const n = Math.max(1, rule.n || 1)
  return shift(from, rule.unit === 'week' ? n * 7 : n)
}

export function nextOccurrence(rule: RepeatRule, from: string, today = iso()) {
  let next = nextRepeatDay(rule, from)
  for (let i = 0; i < 4000 && next < today; i++) next = nextRepeatDay(rule, next)
  return next
}

function dayGap(from: string, to: string) {
  const a = new Date(from + 'T12:00:00').getTime()
  const b = new Date(to + 'T12:00:00').getTime()
  return Math.round((b - a) / 86400000)
}

function shiftStamp(at: number, from: string, to: string) {
  if (!at || !from || !to) return 0
  const stamp = new Date(to + localMinute(at).slice(10)).getTime()
  return Number.isFinite(stamp) && stamp > Date.now() ? stamp : 0
}

export function advanceRecurring(task: Task, today = iso()): Task {
  if (!task.repeat) return { ...task, done: true }
  const from = task.date || task.due || today
  const next = nextOccurrence(task.repeat, from, today)
  const gap = dayGap(from, next)
  const date = task.date ? shift(task.date, gap) : next
  const due = task.due ? shift(task.due, gap) : task.due
  return {
    ...task,
    done: false,
    date,
    due,
    at: shiftStamp(task.at, from, date || due || next),
    lastDone: today,
    doneCount: (task.doneCount || 0) + 1,
    goal: task.goal ? monday(date || due || next) : task.goal,
  }
}

export function completePlanTask(task: Task, today = iso()): Task {
  if (task.done) return { ...task, done: false }
  if (task.repeat) return advanceRecurring(task, today)
  return { ...task, done: true }
}

export function rruleOf(rule?: RepeatRule) {
  if (!rule) return ''
  if (rule.kind === 'daily') return 'FREQ=DAILY'
  if (rule.kind === 'weekdays') return 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'
  if (rule.kind === 'weekly') return 'FREQ=WEEKLY'
  if (rule.kind === 'monthly') return 'FREQ=MONTHLY'
  const n = Math.max(1, rule.n || 1)
  return (rule.unit === 'week' ? 'FREQ=WEEKLY' : 'FREQ=DAILY') + (n > 1 ? ';INTERVAL=' + n : '')
}

export function repeatFromRrule(value: string): RepeatRule | undefined {
  const parts = Object.fromEntries(
    value
      .toUpperCase()
      .split(';')
      .map((p) => p.split('='))
      .filter((p) => p[0]),
  ) as Record<string, string>
  const interval = Math.max(1, Number(parts.INTERVAL) || 1)
  if (parts.FREQ === 'DAILY') return interval > 1 ? { kind: 'interval', n: interval, unit: 'day' } : { kind: 'daily' }
  if (parts.FREQ === 'WEEKLY') {
    const days = (parts.BYDAY || '')
      .split(',')
      .map((d) => d.replace(/^[+-]?\d+/, ''))
      .filter(Boolean)
    if (days.length === 5 && ['MO', 'TU', 'WE', 'TH', 'FR'].every((d) => days.includes(d)))
      return { kind: 'weekdays' }
    return interval > 1 ? { kind: 'interval', n: interval, unit: 'week' } : { kind: 'weekly' }
  }
  if (parts.FREQ === 'MONTHLY') return { kind: 'monthly' }
}

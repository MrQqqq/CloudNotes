import { openDB } from 'idb'
import { iso, shift } from './calendar.ts'

export type Habit = {
  id: string
  name: string
  days: number[]
  color: string
  icon: string
  completions: string[]
  created: number
  archived: boolean
}

export const habitIcons = ['sparkles', 'book', 'dumbbell', 'droplet', 'moon', 'leaf', 'pen', 'heart'] as const
export const habitColors = ['#0f766e', '#b45309', '#1d4ed8', '#be185d', '#3f6212', '#7c3aed', '#0e7490'] as const
export const weekDays = [
  [1, '一'],
  [2, '二'],
  [3, '三'],
  [4, '四'],
  [5, '五'],
  [6, '六'],
  [7, '日'],
] as const

let habitDB: ReturnType<typeof openDB> | undefined
const dbPromise = () =>
  (habitDB ||= openDB('cloudnotes-habits-v1', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('spaces')) db.createObjectStore('spaces')
    },
  }))

export async function closeHabitDB() {
  const db = await habitDB
  db?.close()
  habitDB = undefined
}

export function weekdayOf(day: string) {
  const value = new Date(day + 'T12:00:00').getDay()
  return value === 0 ? 7 : value
}

export function normalizeDays(days: number[] = [1, 2, 3, 4, 5, 6, 7]) {
  const next = [...new Set(days.map((n) => Math.round(Number(n))).filter((n) => n >= 1 && n <= 7))].sort(
    (a, b) => a - b,
  )
  return next.length ? next : [1, 2, 3, 4, 5, 6, 7]
}

export function normalizeHabit(input: Partial<Habit> & { name: string }): Habit {
  const name = String(input.name || '')
    .trim()
    .slice(0, 40)
  if (!name) throw Error('请填写习惯名称')
  return {
    id: input.id || Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join(''),
    name,
    days: normalizeDays(input.days),
    color: habitColors.includes(input.color as (typeof habitColors)[number]) ? (input.color as string) : habitColors[0],
    icon: habitIcons.includes(input.icon as (typeof habitIcons)[number]) ? (input.icon as string) : habitIcons[0],
    completions: [...new Set((input.completions || []).filter((day) => /^\d{4}-\d{2}-\d{2}$/.test(day)))].sort(),
    created: input.created || Date.now(),
    archived: !!input.archived,
  }
}

export async function loadHabits(space: string) {
  const saved = (await (await dbPromise()).get('spaces', space)) as Habit[] | undefined
  return (saved || []).map((habit) => normalizeHabit(habit))
}

export async function saveHabits(space: string, habits: Habit[]) {
  const next = habits.map((habit) => normalizeHabit(habit))
  await (await dbPromise()).put('spaces', next, space)
  return next
}

export function isScheduled(habit: Habit, day: string) {
  return habit.days.includes(weekdayOf(day))
}

export function isComplete(habit: Habit, day: string) {
  return habit.completions.includes(day)
}

export function toggleCompletion(habit: Habit, day: string): Habit {
  const completions = isComplete(habit, day)
    ? habit.completions.filter((item) => item !== day)
    : [...habit.completions, day].sort()
  return { ...habit, completions }
}

function previousScheduled(habit: Habit, day: string) {
  let cursor = shift(day, -1)
  for (let i = 0; i < 370; i++) {
    if (isScheduled(habit, cursor)) return cursor
    cursor = shift(cursor, -1)
  }
  return ''
}

export function currentStreak(habit: Habit, today = iso()) {
  let cursor = today
  if (isScheduled(habit, today) && !isComplete(habit, today)) cursor = previousScheduled(habit, today)
  else if (!isScheduled(habit, today)) cursor = previousScheduled(habit, today) || today
  let streak = 0
  while (cursor && isComplete(habit, cursor)) {
    streak++
    cursor = previousScheduled(habit, cursor)
  }
  return streak
}

export function longestStreak(habit: Habit) {
  const done = habit.completions.filter((day) => isScheduled(habit, day)).sort()
  if (!done.length) return 0
  let best = 1
  let run = 1
  for (let i = 1; i < done.length; i++) {
    const expected = (() => {
      let cursor = done[i - 1]
      for (let n = 0; n < 8; n++) {
        cursor = shift(cursor, 1)
        if (isScheduled(habit, cursor)) return cursor
      }
      return ''
    })()
    if (done[i] === expected) run++
    else run = 1
    if (run > best) best = run
  }
  return best
}

export function weekHabitRate(habits: Habit[], start: string, end: string, today = iso()) {
  let expected = 0
  let done = 0
  const last = end < today ? end : today
  for (const habit of habits.filter((item) => !item.archived)) {
    for (let day = start; day <= last; day = shift(day, 1)) {
      if (!isScheduled(habit, day)) continue
      expected++
      if (isComplete(habit, day)) done++
    }
  }
  return { expected, done, rate: expected ? Math.round((100 * done) / expected) : 0 }
}

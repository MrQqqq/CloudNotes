import { monday, shift, iso } from './calendar.ts'
import { isDoc, visibleTitle, type Item } from './data.ts'
import { listFocusSessions } from './pomodoroStore.ts'
import { loadStats } from './ebookStats.ts'
import { loadHabits, weekHabitRate } from './habitStore.ts'

export type WeeklyReview = {
  start: string
  end: string
  completedTasks: { text: string; date: string }[]
  focusMinutes: number
  habitRate: number
  habitDone: number
  habitExpected: number
  readingMinutes: number
  notesCreated: { id: string; title: string }[]
  notesUpdated: { id: string; title: string }[]
}

const dayStamp = (day: string) => Date.parse(day + 'T00:00:00')
const inWeek = (stamp: number, start: string, end: string) => stamp >= dayStamp(start) && stamp < dayStamp(shift(end, 1))

export function weekBounds(day = iso()) {
  const start = monday(day)
  return { start, end: shift(start, 6) }
}

export function collectCompletedTasks(items: Item[], start: string, end: string) {
  const rows: { text: string; date: string }[] = []
  for (const item of items) {
    if (item.deleted) continue
    for (const task of item.tasks) {
      const finished = task.lastDone || (task.done ? task.date || task.due : '')
      if (!finished) continue
      if (finished >= start && finished <= end) rows.push({ text: task.text, date: finished })
    }
  }
  return rows
}

export function collectNotes(items: Item[], start: string, end: string) {
  const created: { id: string; title: string }[] = []
  const updated: { id: string; title: string }[] = []
  for (const item of items) {
    if (item.deleted || !isDoc(item) || item.archived) continue
    const title = visibleTitle(item)
    if (inWeek(item.created, start, end)) created.push({ id: item.id, title })
    else if (inWeek(item.time, start, end)) updated.push({ id: item.id, title })
  }
  return { created, updated }
}

export function formatWeeklyReview(review: WeeklyReview) {
  const lines = [
    '# 本周复盘 · ' + review.start.slice(5) + ' 至 ' + review.end.slice(5),
    '',
    '## 完成的计划',
    review.completedTasks.length
      ? review.completedTasks.map((task) => '- ' + task.date.slice(5) + ' · ' + task.text).join('\n')
      : '本周完成的计划会显示在这里。',
    '',
    '## 专注时长',
    '本周番茄专注 ' + review.focusMinutes + ' 分钟。',
    '',
    '## 习惯打卡',
    review.habitExpected
      ? '完成 ' + review.habitDone + ' / ' + review.habitExpected + ' 次，完成率 ' + review.habitRate + '%。'
      : '本周还没有安排习惯打卡。',
    '',
    '## 阅读时长',
    '本周阅读 ' + review.readingMinutes + ' 分钟。',
    '',
    '## 笔记',
    '新建 ' + review.notesCreated.length + ' 篇，更新 ' + review.notesUpdated.length + ' 篇。',
  ]
  if (review.notesCreated.length) {
    lines.push('', '### 本周新建', ...review.notesCreated.map((note) => '- ' + note.title))
  }
  if (review.notesUpdated.length) {
    lines.push('', '### 本周更新', ...review.notesUpdated.map((note) => '- ' + note.title))
  }
  return lines.join('\n')
}

export async function buildWeeklyReview(items: Item[], space: string, day = iso()): Promise<WeeklyReview> {
  const { start, end } = weekBounds(day)
  const notes = collectNotes(items, start, end)
  const sessions = (await listFocusSessions()).filter(
    (session) => session.kind === 'focus' && session.day >= start && session.day <= end,
  )
  const habits = weekHabitRate(await loadHabits(space), start, end, day)
  const stats = await loadStats(space)
  const readingMs = stats.days
    .filter((item) => item.date >= start && item.date <= end)
    .reduce((sum, item) => sum + item.ms, 0)
  return {
    start,
    end,
    completedTasks: collectCompletedTasks(items, start, end),
    focusMinutes: sessions.reduce((sum, session) => sum + session.minutes, 0),
    habitRate: habits.rate,
    habitDone: habits.done,
    habitExpected: habits.expected,
    readingMinutes: Math.floor(readingMs / 60000),
    notesCreated: notes.created,
    notesUpdated: notes.updated,
  }
}

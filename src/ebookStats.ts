import { iso } from './calendar.ts'
import { connectEbook } from './ebookStore.ts'
import type { BookStat, DayStat, ReadingStats } from './ebookTypes.ts'
import { statsSchema } from '../shared/ebook.mjs'

export type { ReadingStats, DayStat, BookStat }

export const idleMs = 90_000
export const minDayMs = 60_000

const empty = (): ReadingStats => ({ days: [], books: [] })

export function parseStats(value: unknown) {
  return statsSchema.parse(value)
}

export async function loadStats(space: string) {
  const saved = await (await connectEbook()).get('stats', space)
  return saved ? parseStats(saved) : empty()
}

export async function saveStats(space: string, stats: ReadingStats) {
  const next = parseStats(stats)
  await (await connectEbook()).put('stats', next, space)
  return next
}

function upsertDay(days: DayStat[], date: string, ms: number) {
  const next = days.filter((item) => item.date !== date)
  const previous = days.find((item) => item.date === date)?.ms || 0
  next.push({ date, ms: Math.min(86400000, previous + ms) })
  return next.sort((a, b) => a.date.localeCompare(b.date))
}

function upsertBook(books: BookStat[], bookId: string, patch: Partial<BookStat> & { addMs?: number }) {
  const previous = books.find((item) => item.bookId === bookId)
  const next: BookStat = {
    bookId,
    ms: (previous?.ms || 0) + (patch.addMs || 0),
    lastRead: patch.lastRead ?? previous?.lastRead ?? Date.now(),
    progress: patch.progress ?? previous?.progress ?? 0,
    finished: patch.finished ?? previous?.finished ?? false,
  }
  return [...books.filter((item) => item.bookId !== bookId), next]
}

export function addReadingTime(
  stats: ReadingStats,
  bookId: string,
  ms: number,
  progress: number,
  now = Date.now(),
) {
  if (ms <= 0) return stats
  const date = iso(new Date(now))
  return {
    days: upsertDay(stats.days, date, ms),
    books: upsertBook(stats.books, bookId, {
      addMs: ms,
      lastRead: now,
      progress,
      finished: progress >= 100,
    }),
  }
}

export function touchBookProgress(stats: ReadingStats, bookId: string, progress: number, now = Date.now()) {
  return {
    days: stats.days,
    books: upsertBook(stats.books, bookId, {
      lastRead: now,
      progress,
      finished: progress >= 100 || !!stats.books.find((item) => item.bookId === bookId)?.finished,
    }),
  }
}

export function dropBookStats(stats: ReadingStats, bookId: string) {
  return { days: stats.days, books: stats.books.filter((item) => item.bookId !== bookId) }
}

export function mergeStats(current: ReadingStats, incoming: ReadingStats) {
  const days = new Map(current.days.map((item) => [item.date, item.ms]))
  for (const item of incoming.days) days.set(item.date, Math.max(days.get(item.date) || 0, item.ms))
  const books = new Map(current.books.map((item) => [item.bookId, item]))
  for (const item of incoming.books) {
    const previous = books.get(item.bookId)
    books.set(item.bookId, {
      bookId: item.bookId,
      ms: Math.max(previous?.ms || 0, item.ms),
      lastRead: Math.max(previous?.lastRead || 0, item.lastRead),
      progress: Math.max(previous?.progress || 0, item.progress),
      finished: !!(previous?.finished || item.finished),
    })
  }
  return {
    days: [...days.entries()].map(([date, ms]) => ({ date, ms })).sort((a, b) => a.date.localeCompare(b.date)),
    books: [...books.values()],
  }
}

export function readingStreak(days: DayStat[], today = iso()) {
  const active = new Set(days.filter((item) => item.ms >= minDayMs).map((item) => item.date))
  let cursor = today
  if (!active.has(cursor)) {
    const yesterday = iso(new Date(Date.parse(today + 'T12:00:00') - 86400000))
    if (!active.has(yesterday)) return 0
    cursor = yesterday
  }
  let streak = 0
  while (active.has(cursor)) {
    streak++
    cursor = iso(new Date(Date.parse(cursor + 'T12:00:00') - 86400000))
  }
  return streak
}

export function weekTrend(days: DayStat[], today = iso()) {
  const map = new Map(days.map((item) => [item.date, item.ms]))
  return Array.from({ length: 7 }, (_, index) => {
    const date = iso(new Date(Date.parse(today + 'T12:00:00') - (6 - index) * 86400000))
    return { date, ms: map.get(date) || 0 }
  })
}

export function summarizeStats(stats: ReadingStats, finishedBooks: number, today = iso()) {
  const todayMs = stats.days.find((item) => item.date === today)?.ms || 0
  const week = weekTrend(stats.days, today)
  return {
    todayMs,
    week,
    weekMs: week.reduce((sum, item) => sum + item.ms, 0),
    streak: readingStreak(stats.days, today),
    finishedBooks,
    totalMs: stats.days.reduce((sum, item) => sum + item.ms, 0),
  }
}

export function formatDuration(ms: number) {
  const minutes = Math.floor(ms / 60000)
  if (minutes < 1) return ms > 0 ? '不到 1 分钟' : '0 分钟'
  if (minutes < 60) return minutes + ' 分钟'
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  return rest ? hours + ' 小时 ' + rest + ' 分钟' : hours + ' 小时'
}

export async function recordReading(
  space: string,
  bookId: string,
  ms: number,
  progress: number,
  now = Date.now(),
) {
  const stats = addReadingTime(await loadStats(space), bookId, ms, progress, now)
  return saveStats(space, stats)
}

export async function recordProgress(space: string, bookId: string, progress: number) {
  const stats = touchBookProgress(await loadStats(space), bookId, progress)
  return saveStats(space, stats)
}

export async function forgetBookStats(space: string, bookId: string) {
  return saveStats(space, dropBookStats(await loadStats(space), bookId))
}

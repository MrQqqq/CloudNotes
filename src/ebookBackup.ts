import { shelfBackupSchema } from '../shared/ebook.mjs'
import { shelf, saveBook, type Book } from './bookShelf.ts'
import { listHighlights, mergeHighlights, saveHighlight } from './ebookHighlights.ts'
import { loadStats, mergeStats, saveStats } from './ebookStats.ts'
import type { ShelfBackup } from './ebookTypes.ts'

export type { ShelfBackup }

export function parseShelfBackup(value: unknown) {
  return shelfBackupSchema.parse(value)
}

function metaOf(book: Book) {
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    kind: book.kind,
    count: book.count,
    chapter: book.chapter,
    index: book.index,
    ratio: book.ratio,
    anchor: book.anchor,
    progress: book.progress,
    marks: book.marks,
    stamp: book.stamp,
    cloudId: book.cloudId,
  }
}

export async function collectShelfBackup(space: string): Promise<ShelfBackup> {
  const books = await shelf(space)
  return parseShelfBackup({
    books: books.map(metaOf),
    highlights: await listHighlights(space),
    stats: await loadStats(space),
  })
}

export function shelfBackupBytes(shelfBackup: ShelfBackup) {
  return new TextEncoder().encode(JSON.stringify(shelfBackup)).length
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return bytes + ' 字节'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

function matchBook(local: Book[], item: ShelfBackup['books'][number]) {
  return (
    local.find((book) => book.id === item.id) ||
    local.find((book) => book.title === item.title && book.author === item.author && book.kind === item.kind)
  )
}

export async function restoreShelfBackup(space: string, payload: unknown) {
  const incoming = parseShelfBackup(payload)
  const local = await shelf(space)
  let restoredBooks = 0
  const idMap = new Map<string, string>()
  for (const item of incoming.books) {
    const book = matchBook(local, item)
    if (!book) continue
    idMap.set(item.id, book.id)
    const next = {
      ...book,
      index: Math.min(item.index, Math.max(0, book.count - 1)),
      ratio: item.ratio,
      anchor: item.anchor,
      progress: item.progress,
      marks: item.marks,
      chapter: item.chapter || book.chapter,
      stamp: Math.max(book.stamp, item.stamp) + 1,
      pending: !!book.cloudId,
    }
    if (await saveBook(space, next)) restoredBooks++
  }
  const highlights = mergeHighlights(
    await listHighlights(space),
    incoming.highlights.map((item) => ({ ...item, bookId: idMap.get(item.bookId) || item.bookId })),
  )
  for (const item of highlights) await saveHighlight(space, item)
  const stats = mergeStats(await loadStats(space), {
    days: incoming.stats.days,
    books: incoming.stats.books.map((item) => ({ ...item, bookId: idMap.get(item.bookId) || item.bookId })),
  })
  await saveStats(space, stats)
  return {
    books: restoredBooks,
    highlights: incoming.highlights.length,
    days: incoming.stats.days.length,
  }
}

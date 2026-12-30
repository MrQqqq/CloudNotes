import { openDB, type DBSchema } from 'idb'
import type { Novel, Chapter } from './bookFormat.ts'

// Old positions only have a scroll ratio. New positions also track the text through reflow.
export type Point = { index: number; ratio: number; anchor?: number }
type Mark = Point & { id: string; snippet: string }
export type Book = Point &
  Omit<Novel, 'chapters'> & {
    id: string
    stamp: number
    count: number
    chapter: string
    marks: Mark[]
    progress: number
  }

interface Library extends DBSchema {
  books: { key: string; value: Book }
  chapters: { key: string; value: Chapter[] }
}

// List and update the small shelf entries without reading or rewriting whole novels.
function openLibrary() {
  return openDB<Library>('cloudnotes-reader', 1, {
    upgrade(db) {
      db.createObjectStore('books')
      db.createObjectStore('chapters')
    },
  })
}
let library: ReturnType<typeof openLibrary> | undefined
function connect() {
  return (library ??= openLibrary().catch((e) => {
    library = undefined
    throw e
  }))
}
const bucket = (space: string, id: string) => space + ':' + id

export async function shelf(space: string) {
  const all = await (await connect()).getAll('books', IDBKeyRange.bound(space + ':', space + ':~'))
  return all.sort((a, b) => b.stamp - a.stamp)
}

export async function loadChapters(space: string, id: string) {
  return (await connect()).get('chapters', bucket(space, id))
}

export async function insertBook(space: string, id: string, novel: Novel) {
  const { chapters, ...meta } = novel
  const book: Book = {
    ...meta,
    id,
    stamp: Date.now(),
    count: chapters.length,
    index: 0,
    ratio: 0,
    progress: 0,
    marks: [],
    chapter: chapters[0].title,
  }
  const key = bucket(space, id)
  const tx = (await connect()).transaction(['books', 'chapters'], 'readwrite')
  await Promise.all([
    tx.objectStore('books').add(book, key),
    tx.objectStore('chapters').add(chapters, key),
    tx.done,
  ])
  return book
}

export async function removeBook(space: string, id: string) {
  const key = bucket(space, id)
  const tx = (await connect()).transaction(['books', 'chapters'], 'readwrite')
  await Promise.all([tx.objectStore('books').delete(key), tx.objectStore('chapters').delete(key), tx.done])
}

export async function saveBook(space: string, book: Book) {
  const key = bucket(space, book.id)
  const tx = (await connect()).transaction('books', 'readwrite')
  // A second tab may already have removed the book or saved a later position.
  const previous = await tx.store.get(key)
  if (previous && previous.stamp <= book.stamp) await tx.store.put(book, key)
  await tx.done
}

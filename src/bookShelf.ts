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
    cloudId?: string
    revision?: number
    pending?: boolean
    progress: number
    deleted?: number
  }

interface Library extends DBSchema {
  books: { key: string; value: Book }
  chapters: { key: string; value: Chapter[] }
  illustrations: { key: string; value: Record<string, string> }
}

// List and update the small shelf entries without reading or rewriting whole novels.
function openLibrary() {
  return openDB<Library>('cloudnotes-reader', 3, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('books')) db.createObjectStore('books')
      if (!db.objectStoreNames.contains('chapters')) db.createObjectStore('chapters')
      if (!db.objectStoreNames.contains('illustrations')) db.createObjectStore('illustrations')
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

async function allBooks(space: string) {
  return (await connect()).getAll('books', IDBKeyRange.bound(space + ':', space + ':~'))
}

export async function shelf(space: string) {
  const all = (await allBooks(space)).filter((book) => !book.deleted)
  return all.sort((a, b) => b.stamp - a.stamp)
}

export async function trashShelf(space: string) {
  const all = (await allBooks(space)).filter((book) => !!book.deleted)
  return all.sort((a, b) => (b.deleted || 0) - (a.deleted || 0))
}

export async function loadChapters(space: string, id: string) {
  return (await connect()).get('chapters', bucket(space, id))
}

export async function loadIllustrations(space: string, id: string) {
  return (await connect()).get('illustrations', bucket(space, id))
}

export async function insertBook(
  space: string,
  id: string,
  novel: Novel,
  position?: Pick<Book, 'cloudId' | 'revision' | 'marks' | 'index' | 'anchor' | 'ratio' | 'progress'>,
) {
  const { chapters, illustrations, ...meta } = novel
  const book: Book = {
    ...meta,
    id,
    stamp: Date.now(),
    count: chapters.length,
    index: 0,
    ratio: 0,
    progress: 0,
    marks: [],
    ...position,
    chapter: chapters[position?.index ?? 0].title,
  }
  const key = bucket(space, id)
  const tx = (await connect()).transaction(['books', 'chapters', 'illustrations'], 'readwrite')
  await Promise.all([
    tx.objectStore('books').add(book, key),
    tx.objectStore('chapters').add(chapters, key),
    illustrations && Object.keys(illustrations).length
      ? tx.objectStore('illustrations').put(illustrations, key)
      : Promise.resolve(),
    tx.done,
  ])
  return book
}

export async function removeBook(space: string, id: string) {
  const key = bucket(space, id)
  const tx = (await connect()).transaction(['books', 'chapters', 'illustrations'], 'readwrite')
  await Promise.all([
    tx.objectStore('books').delete(key),
    tx.objectStore('chapters').delete(key),
    tx.objectStore('illustrations').delete(key),
    tx.done,
  ])
}

export async function trashBook(space: string, id: string) {
  const key = bucket(space, id)
  const tx = (await connect()).transaction('books', 'readwrite')
  const book = await tx.store.get(key)
  if (!book) {
    await tx.done
    return
  }
  await tx.store.put({ ...book, deleted: Date.now(), stamp: Date.now() }, key)
  await tx.done
}

export async function restoreBook(space: string, id: string) {
  const key = bucket(space, id)
  const tx = (await connect()).transaction('books', 'readwrite')
  const book = await tx.store.get(key)
  if (!book) {
    await tx.done
    throw Error('回收站里没有这本书')
  }
  const next = { ...book, deleted: 0, stamp: Date.now() }
  await tx.store.put(next, key)
  await tx.done
  return next
}

export async function saveBook(space: string, book: Book) {
  const key = bucket(space, book.id)
  const tx = (await connect()).transaction('books', 'readwrite')
  // A second tab may already have removed the book or saved a later position.
  const previous = await tx.store.get(key)
  const ok =
    !!previous &&
    !previous.deleted &&
    previous.stamp <= book.stamp &&
    (previous.revision || 0) <= (book.revision || 0) &&
    previous.cloudId === book.cloudId
  if (ok) await tx.store.put(book, key)
  await tx.done
  return ok
}

// Keep a delayed cloud response from replacing a more recent local page or a removed book.
export async function linkBook(space: string, current: Book, change: Partial<Book>) {
  const key = bucket(space, current.id)
  const tx = (await connect()).transaction('books', 'readwrite')
  const saved = await tx.store.get(key)
  if (
    !saved ||
    saved.deleted ||
    saved.stamp !== current.stamp ||
    saved.revision !== current.revision ||
    saved.cloudId !== current.cloudId
  )
    throw Error('本机书架已有变化，请重新打开这本书')
  const next = { ...saved, ...change }
  await tx.store.put(next, key)
  await tx.done
  return next
}

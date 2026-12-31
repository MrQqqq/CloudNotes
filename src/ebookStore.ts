import { openDB, type DBSchema } from 'idb'
import type { Highlight, ReadingStats, UploadSession } from './ebookTypes.ts'

interface EbookDB extends DBSchema {
  highlights: { key: string; value: Highlight }
  stats: { key: string; value: ReadingStats }
  uploads: { key: string; value: UploadSession }
}

function openEbook() {
  return openDB<EbookDB>('cloudnotes-ebook', 1, {
    upgrade(db) {
      db.createObjectStore('highlights')
      db.createObjectStore('stats')
      db.createObjectStore('uploads')
    },
  })
}

let store: ReturnType<typeof openEbook> | undefined
export function connectEbook() {
  return (store ??= openEbook().catch((e) => {
    store = undefined
    throw e
  }))
}

export const ebookKey = (space: string, id: string) => space + ':' + id
export const spaceRange = (space: string) => IDBKeyRange.bound(space + ':', space + ':~')

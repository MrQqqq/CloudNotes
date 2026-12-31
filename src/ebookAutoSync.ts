import { shelf, type Book } from './bookShelf.ts'

const KEY = 'cn-shelf-autosync'

export function shelfAutoSyncEnabled() {
  try {
    return localStorage.getItem(KEY) !== '0'
  } catch {
    return true
  }
}

export function setShelfAutoSyncEnabled(value: boolean) {
  try {
    localStorage.setItem(KEY, value ? '1' : '0')
  } catch {
    /* 测试环境可能没有本地存储 */
  }
}

export function mergeMarks(local: Book['marks'], remote: Book['marks']) {
  const map = new Map<string, Book['marks'][number]>()
  for (const mark of [...remote, ...local]) {
    const key = mark.id || mark.index + ':' + mark.snippet
    if (!map.has(key)) map.set(key, mark)
  }
  return [...map.values()].slice(0, 3000)
}

export function furtherPoint<T extends { index: number; ratio: number; anchor?: number; progress?: number }>(
  left: T,
  right: T,
) {
  if (left.index !== right.index) return left.index > right.index ? left : right
  const leftAnchor = left.anchor ?? 0
  const rightAnchor = right.anchor ?? 0
  if (leftAnchor !== rightAnchor) return leftAnchor > rightAnchor ? left : right
  if (left.ratio !== right.ratio) return left.ratio > right.ratio ? left : right
  return (left.progress || 0) >= (right.progress || 0) ? left : right
}

export function mergeReading(
  local: Pick<Book, 'index' | 'ratio' | 'anchor' | 'progress' | 'marks' | 'stamp'>,
  remote: Pick<Book, 'index' | 'ratio' | 'anchor' | 'progress' | 'marks'> & { stamp?: number },
) {
  const latest = (local.stamp || 0) >= (remote.stamp || 0) ? local : remote
  const furthest = furtherPoint(local, remote)
  const chosen = furtherPoint(furthest, latest)
  return {
    index: chosen.index,
    ratio: chosen.ratio,
    anchor: chosen.anchor,
    progress: Math.max(local.progress, remote.progress),
    marks: mergeMarks(local.marks, remote.marks),
  }
}

export async function syncShelf(space: string, report: (status: string) => void = () => {}) {
  if (space === 'guest' || !shelfAutoSyncEnabled()) return { downloaded: 0, merged: 0 }
  const { cacheBook, getBook, library, syncProgress } = await import('./libraryClient.ts')
  const remote = await library(space)
  const local = await shelf(space)
  let downloaded = 0
  let merged = 0
  for (const item of remote.books) {
    if (local.some((book) => book.cloudId === item.id)) continue
    report('正在同步《' + item.title + '》')
    await cacheBook(space, await getBook(space, item.id), report)
    downloaded++
  }
  for (const book of await shelf(space)) {
    if (!book.cloudId) continue
    report('正在合并《' + book.title + '》的进度')
    await syncProgress(space, book, false)
    merged++
  }
  return { downloaded, merged }
}


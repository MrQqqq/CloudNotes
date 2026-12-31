import { call, current, NetworkError, uid } from './data.ts'
import { insertBook, linkBook, loadChapters, shelf, type Book } from './bookShelf.ts'
import type { Chapter, Novel } from './bookFormat.ts'
import {
  clearUpload,
  encodeChunk,
  missingParts,
  prepareUpload,
  uploadBlock,
} from './ebookUpload.ts'

export type Listing = { id: number; title: string; author: string; alias?: string; lang: string }
export type RecordInfo = {
  id: string
  title: string
  author: string
  source: number | null
  kind: Novel['kind']
  bytes: number
  chapters: number
  progress: number
  stamp: number
  revision: number
}
type Position = Pick<Book, 'index' | 'ratio' | 'anchor' | 'progress' | 'marks'>
type Full = Omit<RecordInfo, 'progress'> & { reading: Position }
type Transfer = (status: string) => void
export type Library = { books: RecordInfo[]; trash?: RecordInfo[]; limit: number; featured: Listing[] }
export type Results = { books: Listing[]; more: boolean }
const block = uploadBlock

function check(space: string) {
  if (space === 'guest' || current().account?.id !== space || current().expired) throw Error('请先登录原账号')
}
async function request<T>(space: string, path: string, body?: object) {
  check(space)
  const result = await call<T>(path, body, space)
  check(space)
  return result
}
export const library = (space: string) => request<Library>(space, 'library')
export const onlineSearch = (space: string, term: string, page: number) =>
  request<Results>(space, 'catalog', { action: 'search', term, page })
export const getBook = (space: string, id: string) => request<Full>(space, 'library', { action: 'get', id })
const position = ({ index, ratio, anchor, progress, marks }: Book): Position => ({
  index,
  ratio,
  anchor,
  progress,
  marks,
})
export async function onlineBook(space: string, id: number, show: Transfer) {
  type Answer = { job: string } | { book: Full }
  show('正在从公开书源下载…')
  let result = await request<Answer>(space, 'catalog', { action: 'download', id })
  for (let i = 0; 'job' in result; i++) {
    if (i >= 73) throw Error('仍在下载，请稍后刷新私人书库')
    await new Promise((ok) => setTimeout(ok, 1200))
    result = await request<Answer>(space, 'catalog', { action: 'status', job: result.job })
  }
  return result.book
}
export async function uploadBook(space: string, book: Book, show: Transfer) {
  const { title, author, kind } = book
  const chapters = await loadChapters(space, book.id)
  if (!chapters) throw Error('本机没有这本书的正文')
  const data = new TextEncoder().encode(JSON.stringify({ title, author, kind, chapters }))
  if (data.length > 64 * 1024 * 1024) throw Error('解析后超过 64 MiB，请分册导入')
  const session = await prepareUpload(space, book.id, data, uid)
  const upload = session.upload
  const parts = session.parts
  let received: number[] = []
  try {
    const status = await request<{ parts: number[] }>(space, 'library', { action: 'status', upload })
    received = status.parts || []
  } catch {
    received = []
  }
  const pending = missingParts(parts, received)
  let done = received.length
  for (const part of pending) {
    show((received.length ? '正在续传私人书库 · ' : '正在上传到私人书库 · ') + (done + 1) + ' / ' + parts)
    const bytes = data.subarray(part * block, (part + 1) * block)
    await request(space, 'library', { action: 'part', upload, part, chunk: encodeChunk(bytes) })
    done++
  }
  const result = await request<{ book: Full; created: boolean }>(space, 'library', {
    action: 'commit',
    parts,
    upload,
    reading: position(book),
  })
  await clearUpload(space, book.id)
  const remote = result.book
  if ((await shelf(space)).some((x) => x.id !== book.id && x.cloudId === remote.id))
    return '这份正文已在私人书库，本机的重复副本保持独立'
  if (
    !result.created &&
    !confirm('私人书库已有相同正文。要关联此书，并采用云端的进度和书签吗？取消会保留独立的本机副本。')
  )
    return '已保留本机副本'
  await linkBook(space, book, {
    cloudId: remote.id,
    revision: remote.revision,
    pending: false,
    ...remote.reading,
    chapter: chapters[remote.reading.index].title,
  })
  return '已保存到私人书库'
}

export async function cacheBook(space: string, remote: Full, show: Transfer) {
  const all = await shelf(space)
  const existing = all.find((b) => b.cloudId === remote.id)
  if (existing) return existing
  const parts = Math.ceil(remote.bytes / block)
  const data = new Uint8Array(remote.bytes)
  for (let part = 0; part < parts; part++) {
    show('保存到本机 · ' + (part + 1) + ' / ' + parts)
    const { chunk } = await request<{ chunk: string }>(space, 'library', {
      action: 'body',
      id: remote.id,
      part,
    })
    const binary = atob(chunk)
    if (binary.length !== Math.min(block, remote.bytes - part * block)) throw Error('数据不完整，请重新下载')
    for (let i = 0; i < binary.length; i++) data[part * block + i] = binary.charCodeAt(i)
  }
  const chapters = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data)) as Chapter[]
  if (!chapters.length || chapters.length !== remote.chapters) throw Error('章节不完整，请重新下载')
  check(space)
  const { title, author, kind } = remote
  return insertBook(
    space,
    all.some((book) => book.id === remote.id) ? uid() : remote.id,
    { title, author, kind, chapters },
    { cloudId: remote.id, revision: remote.revision, ...remote.reading },
  )
}

export async function removeCloud(space: string, remote: RecordInfo) {
  await request(space, 'library', { action: 'remove', id: remote.id, revision: remote.revision })
  const local = (await shelf(space)).find((b) => b.cloudId === remote.id)
  if (local) await unlink(space, local)
}
export async function trashCloud(space: string, remote: RecordInfo) {
  await request(space, 'library', { action: 'trash', id: remote.id, revision: remote.revision })
  const local = (await shelf(space)).find((b) => b.cloudId === remote.id)
  if (local) await unlink(space, local)
}
export async function restoreCloud(space: string, remote: RecordInfo) {
  return request<Full>(space, 'library', { action: 'restore', id: remote.id, revision: remote.revision })
}
export async function purgeCloud(space: string, remote: RecordInfo) {
  await request(space, 'library', { action: 'purge', id: remote.id, revision: remote.revision })
}
export const unlink = (space: string, b: Book) =>
  linkBook(space, b, { cloudId: undefined, revision: undefined, pending: false })

export async function sendProgress(space: string, book: Book, revision = book.revision) {
  const fresh = await promptResponse(
    request<Full>(space, 'library', {
      action: 'progress',
      id: book.cloudId,
      revision,
      reading: position(book),
    }),
  )
  return linkBook(space, book, { pending: false, revision: fresh.revision })
}
// A cached book must open promptly even if the service is unreachable on a live Wi-Fi network.
async function promptResponse<T>(request: Promise<T>) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new NetworkError('请稍后重试同步')), 3500)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}
export async function syncProgress(space: string, book: Book, interactive: boolean) {
  const id = book.cloudId
  if (!id) return book
  try {
    if (book.pending) {
      try {
        return await sendProgress(space, book)
      } catch (e) {
        if (!(e instanceof NetworkError && e.status === 409 && interactive)) throw e
      }
    }
    const cloud = await promptResponse(getBook(space, id))
    if (cloud.revision === book.revision) return book
    if (book.pending) {
      const msg =
        '本机已读 ' +
        book.progress +
        '%（' +
        book.marks.length +
        ' 个书签），云端已读 ' +
        cloud.reading.progress +
        '%（' +
        cloud.reading.marks.length +
        ' 个书签）。'
      if (confirm(msg + '\n用本机进度和书签替换云端？'))
        return await sendProgress(space, book, cloud.revision)
      if (!confirm('用云端进度和书签替换本机？取消将保留两端记录，稍后再处理。')) return book
    }
    const chapters = await loadChapters(space, book.id)
    if (!chapters) throw Error('本机书籍已移除')
    return await linkBook(space, book, {
      ...cloud.reading,
      pending: false,
      revision: cloud.revision,
      chapter: chapters[cloud.reading.index].title,
    })
  } catch (e) {
    if (e instanceof NetworkError && e.status === 404 && e.message.includes('私人书库里没有'))
      return unlink(space, book)
    throw e
  }
}

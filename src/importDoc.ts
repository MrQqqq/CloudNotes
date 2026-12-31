import { unzipSync, strFromU8 } from 'fflate'
import { schema, visibleTitle } from '../shared/model.mjs'
import { openBody } from './richOpen.ts'
import { shelfBackupSchema } from '../shared/ebook.mjs'
import type { ShelfBackup } from './ebookTypes.ts'

export type ImportedAssets = Record<string, string>
export type BackupItem = ReturnType<typeof schema.parse>
export type BackupPreview = {
  count: number
  docs: number
  memos: number
  folders: number
  tasks: number
  images: number
  titles: string[]
  bytes: number
  books: number
  highlights: number
  statsDays: number
  shelfBytes: number
}
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')
export async function inspectBackup(file: File) {
  if (file.size > 48_000_000) throw Error('备份文件过大，请先确认是否为个人 JSON')
  const data = JSON.parse(await file.text())
  if (!['xuye', 'cloudnotes'].includes(data.app) || data.version !== 1 || !Array.isArray(data.items))
    throw Error('请选择 CloudNotes 导出的备份文件')
  const list: BackupItem[] = data.items.map((x: unknown) => schema.parse(x))
  let shelf: ShelfBackup | undefined
  if (data.shelf) {
    const encoded = new TextEncoder().encode(JSON.stringify(data.shelf)).length
    if (encoded > 8_000_000) throw Error('书架备份超过 8 MB，请精简划线后再导入')
    shelf = shelfBackupSchema.parse(data.shelf)
  }
  const preview: BackupPreview = {
    count: list.length,
    docs: list.filter((x) => x.kind === 'doc').length,
    memos: list.filter((x) => x.kind === 'memo').length,
    folders: list.filter((x) => x.kind === 'folder').length,
    tasks: list.reduce((n, x) => n + x.tasks.length, 0),
    images: list.reduce((n, x) => n + Object.keys(x.assets).length, 0),
    titles: list
      .filter((x) => x.kind === 'doc' || x.kind === 'memo')
      .slice(0, 8)
      .map((x) => visibleTitle(x)),
    bytes: file.size,
    books: shelf?.books.length || 0,
    highlights: shelf?.highlights.length || 0,
    statsDays: shelf?.stats.days.length || 0,
    shelfBytes: shelf ? new TextEncoder().encode(JSON.stringify(shelf)).length : 0,
  }
  return { items: list, preview, shelf }
}
const maxImportText = 950000
const maxImportZip = 8_000_000
function zipPath(name: string) {
  const path = name.replaceAll('\\', '/')
  if (!path || path.startsWith('/') || path.split('/').includes('..')) return ''
  return path
}
function bytesToBase64(bytes: Uint8Array) {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}
function packedFile(packed: Record<string, Uint8Array>, path: string) {
  if (packed[path]) return packed[path]
  const key = Object.keys(packed).find((name) => zipPath(name) === path)
  return key ? packed[key] : undefined
}
function imageExt(name: string) {
  if (/\.png$/i.test(name)) return 'png'
  if (/\.webp$/i.test(name)) return 'webp'
  if (/\.jpe?g$/i.test(name)) return 'jpeg'
  return ''
}
export async function readImportedDoc(file: File) {
  const zip = /\.zip$/i.test(file.name) || file.type === 'application/zip'
  if (!zip) {
    if (file.size > maxImportText) throw Error('单次导入限制为 950 KB 纯文本')
    const text = await file.text()
    return {
      title: file.name.replace(/\.(md|markdown|txt)$/i, ''),
      body: openBody(text),
      assets: {} as ImportedAssets,
    }
  }
  if (file.size > maxImportZip) throw Error('带图片的导入包请控制在 8 MB 以内')
  const packed = unzipSync(new Uint8Array(await file.arrayBuffer()))
  const names = Object.keys(packed)
    .map(zipPath)
    .filter(Boolean)
  const textName =
    names.find((name) => /\.(md|markdown|txt)$/i.test(name) && !name.includes('/')) ||
    names.find((name) => /\.(md|markdown)$/i.test(name))
  if (!textName) throw Error('压缩包里没有 Markdown 或文本')
  const packedText = packedFile(packed, textName)
  if (!packedText) throw Error('压缩包里没有 Markdown 或文本')
  let text = strFromU8(packedText)
  if (text.length > maxImportText) throw Error('单次导入限制为 950 KB 纯文本')
  const assets: ImportedAssets = {}
  let total = 0
  for (const name of names) {
    const base = name.split('/').pop() || ''
    const ext = imageExt(base)
    if (!ext || !text.includes('assets/' + base)) continue
    const bytes = packedFile(packed, name)
    if (!bytes) continue
    const mime = ext === 'jpeg' ? 'image/jpeg' : 'image/' + ext
    const data = 'data:' + mime + ';base64,' + bytesToBase64(bytes)
    if (data.length > 3100000) throw Error('图片过大，请降低分辨率后再试')
    total += data.length
    if (total > 6700000) throw Error('本篇图片合计过大，请另建文档')
    const stored = /^[a-zA-Z0-9_-]+\.(webp|png|jpeg)$/.test(base) ? base : uid() + '.' + ext
    if (stored !== base) text = text.replaceAll('assets/' + base, 'assets/' + stored)
    assets[stored] = data
  }
  return {
    title: textName.replace(/^.*\//, '').replace(/\.(md|markdown|txt)$/i, ''),
    body: openBody(text),
    assets,
  }
}

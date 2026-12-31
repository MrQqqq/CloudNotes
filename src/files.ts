import { zipSync, strToU8 } from 'fflate'
import { type Item, visibleTitle, current, put, uid, iso, notify } from './data.ts'
import { native, saveToPhone } from './native.ts'
import { inspectBackup, type BackupItem } from './importDoc.ts'
import { collectShelfBackup, restoreShelfBackup } from './ebookBackup.ts'
export { inspectBackup, readImportedDoc, type BackupPreview } from './importDoc.ts'
export function download(name: string, data: BlobPart, type = 'application/octet-stream') {
  if (native) {
    void saveToPhone(name, data, type).catch((e) => notify(e.message))
    return
  }
  const url = URL.createObjectURL(new Blob([data], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export function exportDoc(item: Item) {
  const stem = visibleTitle(item)
    .replace(/[\\\/:*?"<>|]/g, '_')
    .slice(0, 75)
  const text = item.body
  if (!Object.keys(item.assets).length) return download(stem + '.md', text, 'text/markdown;charset=utf-8')
  const files: Record<string, Uint8Array> = { [stem + '.md']: strToU8(text) }
  for (const [file, url] of Object.entries(item.assets))
    if (text.includes('assets/' + file))
      files['assets/' + file] = Uint8Array.from(atob(url.split(',')[1]), (ch) => ch.charCodeAt(0))
  download(stem + '.zip', zipSync(files, { level: 1 }) as BlobPart, 'application/zip')
}
export async function backup() {
  const items = Object.values(current().entries).map((e) => e.item)
  const shelf = await collectShelfBackup(current().space)
  download(
    'CloudNotes备份-' + iso() + '.json',
    JSON.stringify({ app: 'cloudnotes', version: 1, items, shelf }, null, 2),
    'application/json',
  )
}
export async function restoreItems(list: BackupItem[]) {
  const ids = new Map(list.map((x) => [x.id, uid()]))
  for (const x of list)
    await put({
      ...x,
      id: ids.get(x.id)!,
      folder: ids.get(x.folder) || '',
      tasks: x.tasks.map((t) => ({ ...t, id: uid(), at: 0 })),
    })
  return list.length
}
export async function restore(file: File) {
  const { items, preview, shelf } = await inspectBackup(file)
  if (
    !confirm(
      '将新增 ' +
        preview.count +
        ' 条记录（文档 ' +
        preview.docs +
        '、备忘 ' +
        preview.memos +
        '、图片 ' +
        preview.images +
        '）。书架记录 ' +
        preview.books +
        ' 本、划线 ' +
        preview.highlights +
        ' 条。已有内容保留。不会恢复外链或开启旧提醒。',
    )
  )
    return 0
  const restored = await restoreItems(items)
  if (shelf) await restoreShelfBackup(current().space, shelf)
  return restored
}
export function chooseFile(accept: string): Promise<File> {
  return new Promise((ok, reject) => {
    const f = document.createElement('input')
    f.type = 'file'
    f.accept = accept
    f.onchange = () => f.files?.[0] && ok(f.files[0])
    f.oncancel = () => reject(Error(''))
    f.click()
  })
}
export async function imageFile(file: File) {
  if (!/^image\/(jpeg|webp|png|heic|avif|gif|bmp)/i.test(file.type) || file.size > 24000000)
    throw Error('请使用小于 24 MB 的常见图片格式')
  const image = await createImageBitmap(file)
  const k = Math.min(1, 1600 / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * k))
  canvas.height = Math.max(1, Math.round(image.height * k))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const data = canvas.toDataURL('image/webp', 0.8)
  if (data.length > 3100000) throw Error('图片过大，请降低分辨率后再试')
  const fileName = uid() + (data.startsWith('data:image/png') ? '.png' : '.webp')
  return {
    fileName,
    data,
    src: 'assets/' + fileName,
    md: '![' + file.name.replace(/[^\p{L}\d_.-]/gu, '').slice(0, 60) + '](assets/' + fileName + ')',
  }
}
export function addPicture(assets: Item['assets'], img: Awaited<ReturnType<typeof imageFile>>) {
  if (Object.values(assets).reduce((s, v) => s + v.length, img.data.length) > 6700000)
    throw Error('本篇图片合计过大，请另建文档')
  return { ...assets, [img.fileName]: img.data }
}

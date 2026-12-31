/** Native hosts load only bundled assets. Both keep the session outside the renderer. */
type AppleHost = { platform: 'macOS' | 'iOS' | 'iPadOS'; origin: string }
type AppleReply = { status: number; json: string }
type AppleHandler = { postMessage(body: Record<string, unknown>): Promise<AppleReply> }
interface AndroidBridge {
  server(): string
  connect(id: number, origin: string): void
  request(id: number, path: string, payload: string, account: string): void
  beginExport(name: string, type: string): boolean
  appendExport(chunk: string): boolean
  finishExport(): void
  abortExport(): void
  pickedBooks?(): string
  scanFolder?(id: number): void
  setChrome?(color: string, dark: boolean): void
}
type NativeBook = { id: number; name: string; size: number }
declare global {
  interface Window {
    CloudNotesNative?: AndroidBridge
    CloudNotesApple?: AppleHost
    webkit?: { messageHandlers?: { cloudNotes?: AppleHandler } }
    cloudNotesResponse?: (id: number, status: number, json: string) => void
    cloudNotesBack?: () => boolean
  }
}
const android = typeof window !== 'undefined' ? window.CloudNotesNative : undefined
const apple =
  typeof window !== 'undefined' && window.webkit?.messageHandlers?.cloudNotes
    ? window.CloudNotesApple
    : undefined
export const native = android || apple
export const platform = apple?.platform || (android ? 'Android' : '')
export const serviceOrigin =
  apple?.origin || android?.server() || (typeof location === 'undefined' || native ? '' : location.origin)
export const serviceHost = serviceOrigin ? new URL(serviceOrigin).host : '未连接同步服务'
type Reply = { status: number; data: any }
const callbacks = new Map<number, (result: Reply) => void>()
let requestId = 0
async function appleMessage(action: string, fields: Record<string, unknown> = {}): Promise<Reply> {
  const response = await window.webkit!.messageHandlers!.cloudNotes!.postMessage({ action, ...fields })
  return { status: response.status, data: JSON.parse(response.json) }
}
if (android) {
  window.cloudNotesResponse = (id, status, json) => {
    const done = callbacks.get(id)
    if (!done) return
    callbacks.delete(id)
    try {
      done({ status, data: JSON.parse(json) })
    } catch {
      done({ status: 0, data: { error: '同步服务返回的内容无法读取' } })
    }
  }
}
function send(start: (id: number) => void, timeout = 35000) {
  return new Promise<Reply>((resolve, reject) => {
    const id = ++requestId
    const timer = window.setTimeout(() => {
      callbacks.delete(id)
      reject(Error('连接超时，请检查同步服务地址'))
    }, timeout)
    callbacks.set(id, (result) => {
      clearTimeout(timer)
      resolve(result)
    })
    try {
      start(id)
    } catch (e) {
      clearTimeout(timer)
      callbacks.delete(id)
      reject(e)
    }
  })
}
function chromeHex(color: string) {
  const value = color.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase()
  if (/^#[0-9a-fA-F]{3}$/.test(value))
    return (
      '#' +
      value
        .slice(1)
        .split('')
        .map((c) => c + c)
        .join('')
        .toLowerCase()
    )
  const probe = document.createElement('span')
  probe.style.color = value
  document.body.appendChild(probe)
  const rgb = getComputedStyle(probe).color
  probe.remove()
  const parts = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
  if (!parts) return '#f4f7f8'
  return (
    '#' +
    parts
      .slice(1, 4)
      .map((n) => Number(n).toString(16).padStart(2, '0'))
      .join('')
  )
}
export function setNativeChrome(color: string, dark: boolean) {
  try {
    android?.setChrome?.(chromeHex(color), dark)
  } catch {
    /* Older APKs keep the original system bar colors. */
  }
}
export function appChrome() {
  const dark = document.documentElement.dataset.theme === 'dark'
  const color =
    getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() ||
    (dark ? '#101b22' : '#f4f7f8')
  return { color, dark }
}
export function restoreAppChrome() {
  const { color, dark } = appChrome()
  const meta = document.querySelector('meta[name=theme-color]')
  if (meta) meta.setAttribute('content', color)
  setNativeChrome(color, dark)
}
export async function selectServer(value: string) {
  const result = apple
    ? await appleMessage('connect', { origin: value.trim() })
    : await send((id) => android!.connect(id, value.trim()))
  if (result.status !== 200) throw Error(result.data.error || '无法连接 CloudNotes 服务')
}
export function mobileRequest(path: string, body?: unknown, account?: string): Promise<Reply> {
  if (!serviceOrigin && path === 'me')
    return Promise.resolve({
      status: 200,
      data: { account: null, verify: false, invite: false, vapid: '', temporaryLan: false, desktop: false },
    })
  const payload = JSON.stringify(body) ?? ''
  if (apple) return appleMessage('request', { path, payload, account: account || '' })
  return send((id) => android!.request(id, path, payload, account || ''))
}
export async function readNativeBooks(): Promise<File[]> {
  if (!android?.pickedBooks) return []
  let list: NativeBook[] = []
  try {
    list = JSON.parse(android.pickedBooks() || '[]') as NativeBook[]
  } catch {
    return []
  }
  const files: File[] = []
  for (const item of list) {
    const response = await fetch('https://appassets.androidplatform.net/picked/' + item.id)
    if (!response.ok) continue
    const blob = await response.blob()
    if (!blob.size) continue
    files.push(new File([blob], item.name || '未命名书籍', { type: 'application/octet-stream' }))
  }
  return files
}
export async function scanNativeFolder(): Promise<File[] | null> {
  if (!android?.scanFolder) return []
  const result = await send((id) => android!.scanFolder!(id), 120000)
  if (result.status !== 200) throw Error(result.data.error || '无法读取文件夹')
  if (result.data.cancelled) return null
  return readNativeBooks()
}
export async function saveToPhone(name: string, data: BlobPart, type: string) {
  const file = new Blob([data], { type })
  const mime = type.split(';')[0]
  if (apple) await appleMessage('begin', { name, mime })
  else if (!android?.beginExport(name, mime)) throw Error('请先完成上一次导出')
  try {
    for (let offset = 0; offset < file.size; offset += 49152) {
      const bytes = new Uint8Array(await file.slice(offset, offset + 49152).arrayBuffer())
      const chunk = btoa(String.fromCharCode(...bytes))
      if (apple) await appleMessage('append', { chunk })
      else if (!android!.appendExport(chunk)) throw Error('保存失败，请检查设备可用空间')
    }
    if (apple) await appleMessage('finish')
    else android!.finishExport()
  } catch (e) {
    if (apple) await appleMessage('abort').catch(() => {})
    else android!.abortExport()
    throw e
  }
}

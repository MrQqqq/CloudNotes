/** Only the bundled Android renderer exposes this interface. No arbitrary web pages run in it. */
interface AndroidBridge {
  server(): string
  connect(id: number, origin: string): void
  request(id: number, path: string, payload: string, account: string): void
  beginExport(name: string, type: string): boolean
  appendExport(chunk: string): boolean
  finishExport(): void
  abortExport(): void
}
declare global {
  interface Window {
    CloudNotesNative?: AndroidBridge
    cloudNotesResponse?: (id: number, status: number, json: string) => void
    cloudNotesBack?: () => boolean
  }
}
export const native = (typeof window !== 'undefined' && window.CloudNotesNative) || undefined
export const serviceOrigin =
  native?.server() || (typeof location === 'undefined' || native ? '' : location.origin)
export const serviceHost = serviceOrigin ? new URL(serviceOrigin).host : '未连接同步服务'
type Reply = { status: number; data: any }
const callbacks = new Map<number, (result: Reply) => void>()
let requestId = 0
if (native) {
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
function send(start: (id: number) => void) {
  return new Promise<Reply>((resolve, reject) => {
    const id = ++requestId
    const timer = window.setTimeout(() => {
      callbacks.delete(id)
      reject(Error('连接超时，请检查同步服务地址'))
    }, 35000)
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
export async function selectServer(value: string) {
  const result = await send((id) => native!.connect(id, value.trim()))
  if (result.status !== 200) throw Error(result.data.error || '无法连接 CloudNotes 服务')
}
export function mobileRequest(path: string, body?: unknown, account?: string): Promise<Reply> {
  if (!serviceOrigin && path === 'me')
    return Promise.resolve({
      status: 200,
      data: { account: null, verify: false, invite: false, vapid: '', temporaryLan: false, desktop: false },
    })
  return send((id) => native!.request(id, path, JSON.stringify(body) ?? '', account || ''))
}
export async function saveToPhone(name: string, data: BlobPart, type: string) {
  const file = new Blob([data], { type })
  if (!native?.beginExport(name, type.split(';')[0])) throw Error('请先完成上一次导出')
  try {
    for (let offset = 0; offset < file.size; offset += 49152) {
      const bytes = new Uint8Array(await file.slice(offset, offset + 49152).arrayBuffer())
      if (!native.appendExport(btoa(String.fromCharCode(...bytes))))
        throw Error('保存失败，请检查手机可用空间')
    }
    native.finishExport()
  } catch (e) {
    native.abortExport()
    throw e
  }
}

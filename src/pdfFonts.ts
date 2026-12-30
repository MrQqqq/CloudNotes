import { unzlibSync, strFromU8 } from 'fflate'

export type PdfFont = { name: string; normal: string; bold?: string; css: string }
export function fontBase64(data: string) {
  const encoded = atob(data)
  const raw = unzlibSync(Uint8Array.from(encoded, (ch) => ch.charCodeAt(0)))
  return btoa(strFromU8(raw, true))
}

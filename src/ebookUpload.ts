import { uploadSessionSchema } from '../shared/ebook.mjs'
import { connectEbook, ebookKey } from './ebookStore.ts'
import type { UploadSession } from './ebookTypes.ts'

export const uploadBlock = 512 * 1024

export async function sha256Hex(data: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', data.slice())
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

export function encodeChunk(bytes: Uint8Array) {
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}

export function missingParts(total: number, received: number[]) {
  const have = new Set(received)
  return Array.from({ length: total }, (_, part) => part).filter((part) => !have.has(part))
}

export async function loadUpload(space: string, bookId: string) {
  const saved = await (await connectEbook()).get('uploads', ebookKey(space, bookId))
  return saved ? uploadSessionSchema.parse(saved) : undefined
}

export async function saveUpload(space: string, session: UploadSession) {
  const next = uploadSessionSchema.parse(session)
  await (await connectEbook()).put('uploads', next, ebookKey(space, next.bookId))
  return next
}

export async function clearUpload(space: string, bookId: string) {
  await (await connectEbook()).delete('uploads', ebookKey(space, bookId))
}

export async function prepareUpload(space: string, bookId: string, data: Uint8Array, createId: () => string) {
  const digest = await sha256Hex(data)
  const parts = Math.max(1, Math.ceil(data.length / uploadBlock))
  const previous = await loadUpload(space, bookId)
  const session: UploadSession =
    previous && previous.digest === digest && previous.parts === parts
      ? { ...previous, stamp: Date.now() }
      : { bookId, upload: createId(), digest, parts, bytes: data.length, stamp: Date.now() }
  await saveUpload(space, session)
  return session
}

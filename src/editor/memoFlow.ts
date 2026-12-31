import { visibleTitle } from '../../shared/model.mjs'
import type { Item } from '../data.ts'

export type MemoItem = Item

const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')

export function parseTags(input: string) {
  return [...new Set(input.split(/[\s，,#]+/).filter(Boolean))]
}

export function captureMemo(input: {
  body: string
  assets?: Record<string, string>
  tags?: string[]
  folder?: string
  title?: string
}): MemoItem {
  const folder = input.folder && input.folder !== 'inbox' ? input.folder : ''
  const now = Date.now()
  return {
    id: uid(),
    kind: 'memo',
    title: (input.title || '').slice(0, 600),
    body: input.body.trim(),
    created: now,
    time: now,
    folder,
    tags: input.tags || [],
    star: false,
    deleted: 0,
    archived: false,
    mode: 'rich',
    tasks: [],
    assets: input.assets || {},
  }
}

export function convertMemoToDoc<T extends MemoItem>(memo: T, folder = memo.folder): T {
  return {
    ...memo,
    kind: 'doc',
    folder: folder === 'inbox' ? '' : folder,
    title: memo.title || visibleTitle(memo).slice(0, 600),
    mode: 'rich',
  }
}

export function appendMemoToNote<T extends MemoItem>(target: T, memo: MemoItem): T {
  const heading = visibleTitle(memo)
  const piece = memo.body.trim()
  const titled = Boolean(memo.title.trim()) && heading !== piece
  const block = (target.body.trim() ? '\n\n' : '') + (titled ? '## ' + heading + '\n\n' : '') + piece
  return {
    ...target,
    assets: { ...target.assets, ...memo.assets },
    mode: 'rich',
    body: (target.body + block).trim(),
  }
}

export function archiveMemoAfterAppend<T extends MemoItem>(memo: T): T {
  return { ...memo, archived: true, folder: memo.folder }
}

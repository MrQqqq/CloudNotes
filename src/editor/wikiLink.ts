import { visibleTitle } from '../../shared/model.mjs'

export type WikiRef = { id: string; title: string; label: string; raw: string }
export type NoteRef = {
  id: string
  title: string
  body: string
  kind: string
  deleted?: number
  archived?: boolean
  tags?: string[]
}

const wikiPattern = /\[\[([^\]\n]+)\]\]/g
const idPattern = /^[0-9a-f]{32}$/i

export function isNoteId(value: string) {
  return idPattern.test(value.trim())
}

export function parseWikiInner(inner: string): { id: string; title: string; label: string } {
  const text = inner.trim()
  const split = text.indexOf('|')
  if (split >= 0) {
    const left = text.slice(0, split).trim()
    const label = text.slice(split + 1).trim() || left
    if (isNoteId(left)) return { id: left, title: label, label }
    return { id: '', title: left, label }
  }
  if (isNoteId(text)) return { id: text, title: '', label: text }
  return { id: '', title: text, label: text }
}

export function wikiMarkup(ref: { id?: string; title?: string; label?: string }) {
  const label = (ref.label || ref.title || '').trim()
  const id = (ref.id || '').trim()
  if (id && label && label !== id) return '[[' + id + '|' + label + ']]'
  if (id) return '[[' + id + ']]'
  return '[[' + (label || ref.title || '未命名笔记') + ']]'
}

function protectFences(source: string) {
  const fences: string[] = []
  const text = source.replace(
    /(^|\n)((?:```|~~~)[^\n]*\n[\s\S]*?(?:\n(?:```|~~~)[ \t]*(?=\n|$)|$))/g,
    (_all, lead, block) => {
      fences.push(block)
      return lead + '\u0000FENCE' + (fences.length - 1) + '\u0000'
    },
  )
  return { text, fences }
}

function restoreFences(source: string, fences: string[]) {
  return source.replace(/\u0000FENCE(\d+)\u0000/g, (_, index) => fences[Number(index)] || '')
}

export function extractWikiLinks(body: string): WikiRef[] {
  const { text } = protectFences(body.replace(/\r\n/g, '\n'))
  const found: WikiRef[] = []
  for (const match of text.matchAll(wikiPattern)) {
    const parsed = parseWikiInner(match[1])
    found.push({ ...parsed, raw: match[0] })
  }
  return found
}

export function noteTitle(item: Pick<NoteRef, 'title' | 'body'>) {
  return visibleTitle(item)
}

export function resolveWikiTarget(ref: { id?: string; title?: string; label?: string }, notes: NoteRef[]) {
  const live = notes.filter((note) => !note.deleted && (note.kind === 'doc' || note.kind === 'memo'))
  if (ref.id) {
    const byId = live.find((note) => note.id === ref.id)
    if (byId) return byId
  }
  const names = [ref.title, ref.label].map((value) => (value || '').trim()).filter(Boolean)
  for (const name of names) {
    const exact = live.filter((note) => noteTitle(note) === name)
    if (exact.length === 1) return exact[0]
    const loose = live.filter((note) => noteTitle(note).toLowerCase() === name.toLowerCase())
    if (loose.length === 1) return loose[0]
  }
  return undefined
}

export function wikiLinkPointsTo(ref: WikiRef, target: NoteRef) {
  if (ref.id && ref.id === target.id) return true
  const title = noteTitle(target)
  if (!title) return false
  return (!ref.id && (ref.title === title || ref.label === title)) || ref.title === title
}

export function collectBacklinks(target: NoteRef, notes: NoteRef[]) {
  return notes
    .filter((note) => !note.deleted && note.id !== target.id && (note.kind === 'doc' || note.kind === 'memo'))
    .filter((note) => extractWikiLinks(note.body).some((ref) => wikiLinkPointsTo(ref, target)))
    .sort((a, b) => noteTitle(a).localeCompare(noteTitle(b), 'zh-CN'))
}

export function searchNotes(query: string, notes: NoteRef[], excludeId = '') {
  const needle = query.trim().toLowerCase()
  return notes
    .filter((note) => !note.deleted && !note.archived && note.id !== excludeId)
    .filter((note) => note.kind === 'doc' || note.kind === 'memo')
    .filter((note) => {
      if (!needle) return true
      const title = noteTitle(note).toLowerCase()
      return title.includes(needle) || note.tags?.some((tag) => tag.toLowerCase().includes(needle))
    })
    .sort((a, b) => noteTitle(a).localeCompare(noteTitle(b), 'zh-CN'))
    .slice(0, 12)
}

export function replaceWikiLinks(body: string, replace: (ref: WikiRef) => string) {
  const { text, fences } = protectFences(body.replace(/\r\n/g, '\n'))
  const next = text.replace(wikiPattern, (raw, inner) => replace({ ...parseWikiInner(inner), raw }))
  return restoreFences(next, fences)
}

export function wikiLinksToHtml(body: string, notes: NoteRef[] = []) {
  return replaceWikiLinks(body, (ref) => {
    const target = resolveWikiTarget(ref, notes)
    const id = target?.id || ref.id
    const label = escapeHtml(ref.label || (target ? noteTitle(target) : ref.title) || '内部链接')
    const note = escapeHtml(id)
    return '<a class="wiki-link" data-note="' + note + '" href="#note/' + note + '">' + label + '</a>'
  })
}

function escapeHtml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

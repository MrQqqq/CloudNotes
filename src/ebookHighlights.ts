import { highlightSchema, highlightColors } from '../shared/ebook.mjs'
import { connectEbook, ebookKey, spaceRange } from './ebookStore.ts'
import { articleTextOffset, mapCompactOffset } from './ebookIllustrations.ts'
import type { Highlight, HighlightColor } from './ebookTypes.ts'

export { highlightColors }
export type { Highlight, HighlightColor }

export const colorNames: Record<HighlightColor, string> = {
  yellow: '黄色',
  green: '绿色',
  blue: '蓝色',
  pink: '粉色',
}

export function parseHighlight(value: unknown) {
  return highlightSchema.parse(value)
}

export async function listHighlights(space: string, bookId?: string) {
  const all = await (await connectEbook()).getAll('highlights', spaceRange(space))
  const mine = bookId ? all.filter((item) => item.bookId === bookId) : all
  return mine.sort((a, b) => a.index - b.index || a.start - b.start || a.stamp - b.stamp)
}

export async function saveHighlight(space: string, highlight: Highlight) {
  const item = parseHighlight(highlight)
  if (item.end <= item.start) throw Error('划线范围无效')
  await (await connectEbook()).put('highlights', item, ebookKey(space, item.id))
  return item
}

export async function removeHighlight(space: string, id: string) {
  await (await connectEbook()).delete('highlights', ebookKey(space, id))
}

export async function dropBookHighlights(space: string, bookId: string) {
  const db = await connectEbook()
  const all = await db.getAll('highlights', spaceRange(space))
  const tx = db.transaction('highlights', 'readwrite')
  await Promise.all([
    ...all.filter((item) => item.bookId === bookId).map((item) => tx.store.delete(ebookKey(space, item.id))),
    tx.done,
  ])
}

export function paragraphSlices(chapterText: string) {
  const parts = chapterText.split('\n')
  let start = 0
  return parts.map((text) => {
    const slice = { text, start }
    start += text.length + 1
    return slice
  })
}

export type TextPiece = { text: string; color?: HighlightColor; hit?: boolean; id?: string }

export function splitParagraph(
  text: string,
  paraStart: number,
  highlights: Highlight[],
  chapterIndex: number,
  hit?: string,
): TextPiece[] {
  const paraEnd = paraStart + text.length
  const marks = highlights
    .filter((item) => item.index === chapterIndex && item.start < paraEnd && item.end > paraStart)
    .sort((a, b) => a.start - b.start || a.end - b.end)
  const cuts = new Set<number>([0, text.length])
  for (const mark of marks) {
    cuts.add(Math.max(0, mark.start - paraStart))
    cuts.add(Math.min(text.length, mark.end - paraStart))
  }
  let hitFrom = -1
  let hitTo = -1
  if (hit) {
    hitFrom = text.indexOf(hit)
    if (hitFrom >= 0) {
      hitTo = hitFrom + hit.length
      cuts.add(hitFrom)
      cuts.add(hitTo)
    }
  }
  const points = [...cuts].sort((a, b) => a - b)
  const pieces: TextPiece[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i]
    const to = points[i + 1]
    if (to <= from) continue
    const absFrom = paraStart + from
    const absTo = paraStart + to
    const cover = marks.find((mark) => mark.start <= absFrom && mark.end >= absTo)
    pieces.push({
      text: text.slice(from, to),
      color: cover?.color,
      id: cover?.id,
      hit: hitFrom >= 0 && from >= hitFrom && to <= hitTo,
    })
  }
  return pieces.length ? pieces : [{ text }]
}

function nodeOffset(root: Node, node: Node, offset: number) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let total = 0
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    if (current === node) return total + offset
    total += current.textContent?.length || 0
  }
  if (node === root) return Math.min(offset, root.textContent?.length || 0)
  return total
}

export function chapterOffset(article: HTMLElement, node: Node, offset: number, chapterText: string) {
  const paragraphs = [...article.querySelectorAll(':scope > p')]
  const slices = paragraphSlices(chapterText)
  if (paragraphs.length === slices.length) {
    for (let i = 0; i < paragraphs.length; i++) {
      const paragraph = paragraphs[i]
      if (paragraph === node || paragraph.contains(node)) {
        const local = Math.max(0, Math.min(slices[i]?.text.length || 0, nodeOffset(paragraph, node, offset)))
        return (slices[i]?.start || 0) + local
      }
    }
  }
  const compact = articleTextOffset(article, node, offset)
  return mapCompactOffset(chapterText, compact)
}

export function readSelection(article: HTMLElement, chapterText: string) {
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null
  if (!article.contains(selection.anchorNode) || !article.contains(selection.focusNode)) return null
  const range = selection.getRangeAt(0)
  const start = chapterOffset(article, range.startContainer, range.startOffset, chapterText)
  const end = chapterOffset(article, range.endContainer, range.endOffset, chapterText)
  const from = Math.min(start, end)
  const to = Math.max(start, end)
  const text = chapterText.slice(from, to).replace(/\n+/g, ' ').trim()
  if (!text) return null
  return { start: from, end: to, text: text.slice(0, 5000) }
}

export function highlightNoteBody(
  title: string,
  highlights: Highlight[],
  chapters: { title: string }[],
) {
  const lines = ['《' + title + '》划线与批注', '']
  for (const item of highlights) {
    const chapter = chapters[item.index]?.title || '第 ' + (item.index + 1) + ' 章'
    lines.push('> ' + item.text.replaceAll('\n', '\n> '))
    lines.push('')
    lines.push('——' + chapter + ' · ' + colorNames[item.color])
    if (item.note.trim()) {
      lines.push('')
      lines.push(item.note.trim())
    }
    lines.push('')
  }
  return lines.join('\n').trim()
}

export function mergeHighlights(current: Highlight[], incoming: Highlight[]) {
  const map = new Map(current.map((item) => [item.id, item]))
  for (const item of incoming) {
    const previous = map.get(item.id)
    if (!previous || previous.stamp <= item.stamp) map.set(item.id, parseHighlight(item))
  }
  return [...map.values()]
}

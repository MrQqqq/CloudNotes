import { openDB, type DBSchema } from 'idb'
import { extractWikiLinks, resolveWikiTarget, type NoteRef } from './editor/wikiLink.ts'
import { iso } from './calendar.ts'
import type { Item, Task } from './data.ts'
import { shelf, type Book } from './bookShelf.ts'
import { listHighlights, type Highlight } from './ebookHighlights.ts'

const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')

export type GraphKind = 'note' | 'excerpt' | 'highlight' | 'book' | 'plan'

export type GraphNode = {
  id: string
  kind: GraphKind
  label: string
  hint?: string
  noteId?: string
  bookId?: string
  taskId?: string
  itemId?: string
}

export type GraphEdge = { from: string; to: string; kind: 'wiki' | 'excerpt' | 'highlight' | 'plan' }

export type KnowledgeGraphData = { nodes: GraphNode[]; edges: GraphEdge[] }

export type ReviewCard = {
  id: string
  space: string
  front: string
  back: string
  bookId: string
  bookTitle: string
  chapter: string
  highlightId?: string
  ease: number
  interval: number
  repetitions: number
  due: number
  stamp: number
}

interface ReviewDB extends DBSchema {
  cards: { key: string; value: ReviewCard }
}

function openReview() {
  return openDB<ReviewDB>('cloudnotes-review', 1, {
    upgrade(db) {
      db.createObjectStore('cards')
    },
  })
}

let reviewStore: ReturnType<typeof openReview> | undefined
function connectReview() {
  return (reviewStore ??= openReview().catch((error) => {
    reviewStore = undefined
    throw error
  }))
}

const reviewKey = (space: string, id: string) => space + ':' + id
const spaceRange = (space: string) => IDBKeyRange.bound(space + ':', space + ':~')

export function bookTitleFromText(text: string) {
  return text.match(/《([^》]+)》/)?.[1]?.trim() || ''
}

export function excerptBookTitle(item: Pick<Item, 'body' | 'tags' | 'title'>) {
  if (item.tags.includes('读书摘录') || /划线与批注/.test(item.title))
    return bookTitleFromText(item.title) || bookTitleFromText(item.body)
  return bookTitleFromText(item.body)
}

function liveItems(items: Item[]) {
  return items.filter((item) => !item.deleted && !item.archived)
}

function noteRefs(items: Item[]): NoteRef[] {
  return liveItems(items)
    .filter((item) => item.kind === 'doc' || item.kind === 'memo')
    .map((item) => ({
      id: item.id,
      title: item.title,
      body: item.body,
      kind: item.kind,
      deleted: item.deleted,
      archived: item.archived,
      tags: item.tags,
    }))
}

function shortLabel(text: string, max = 12) {
  const clean = text.replace(/\s+/g, ' ').trim()
  return clean.length > max ? clean.slice(0, max) + '…' : clean || '未命名'
}

export function buildKnowledgeGraph(
  items: Item[],
  books: Pick<Book, 'id' | 'title'>[],
  highlights: Highlight[],
): KnowledgeGraphData {
  const nodes = new Map<string, GraphNode>()
  const edges: GraphEdge[] = []
  const add = (node: GraphNode) => {
    if (!nodes.has(node.id)) nodes.set(node.id, node)
  }
  const link = (from: string, to: string, kind: GraphEdge['kind']) => {
    if (from === to) return
    if (!edges.some((edge) => edge.from === from && edge.to === to && edge.kind === kind))
      edges.push({ from, to, kind })
  }
  const booksByTitle = new Map(books.map((book) => [book.title, book]))
  const notes = noteRefs(items)

  for (const item of liveItems(items)) {
    if (item.kind === 'doc' || item.kind === 'memo') {
      const excerpt = item.tags.includes('读书摘录') || /划线与批注/.test(item.title)
      add({
        id: 'note:' + item.id,
        kind: excerpt ? 'excerpt' : 'note',
        label: shortLabel(item.title || item.body.split('\n')[0] || '未命名笔记'),
        hint: excerpt ? '读书摘录' : item.kind === 'memo' ? '备忘录' : '普通文档',
        noteId: item.id,
      })
      for (const ref of extractWikiLinks(item.body)) {
        const target = resolveWikiTarget(ref, notes)
        if (target) link('note:' + item.id, 'note:' + target.id, 'wiki')
      }
      const bookTitle = excerptBookTitle(item)
      const book = bookTitle ? booksByTitle.get(bookTitle) : undefined
      if (book) {
        add({
          id: 'book:' + book.id,
          kind: 'book',
          label: shortLabel(book.title, 16),
          hint: '电子书',
          bookId: book.id,
        })
        link('note:' + item.id, 'book:' + book.id, 'excerpt')
      }
    }
    if (item.kind === 'task' || item.tasks.length) {
      for (const entry of item.tasks) {
        add({
          id: 'plan:' + item.id + ':' + entry.id,
          kind: 'plan',
          label: shortLabel(entry.text),
          hint: entry.done ? '已完成计划' : '计划',
          itemId: item.id,
          taskId: entry.id,
        })
        if (item.kind === 'doc' || item.kind === 'memo') link('plan:' + item.id + ':' + entry.id, 'note:' + item.id, 'plan')
        const bookTitle = bookTitleFromText(entry.text + '\n' + item.title + '\n' + item.body)
        const book = bookTitle ? booksByTitle.get(bookTitle) : undefined
        if (book) {
          add({
            id: 'book:' + book.id,
            kind: 'book',
            label: shortLabel(book.title, 16),
            hint: '电子书',
            bookId: book.id,
          })
          link('plan:' + item.id + ':' + entry.id, 'book:' + book.id, 'plan')
        }
      }
    }
  }

  for (const book of books) {
    add({
      id: 'book:' + book.id,
      kind: 'book',
      label: shortLabel(book.title, 16),
      hint: '电子书',
      bookId: book.id,
    })
  }

  for (const mark of highlights) {
    add({
      id: 'highlight:' + mark.id,
      kind: 'highlight',
      label: shortLabel(mark.text, 16),
      hint: mark.note.trim() ? '划线与批注' : '划线',
      bookId: mark.bookId,
    })
    if (nodes.has('book:' + mark.bookId)) link('highlight:' + mark.id, 'book:' + mark.bookId, 'highlight')
  }

  const used = new Set(edges.flatMap((edge) => [edge.from, edge.to]))
  const kept = [...nodes.values()].filter((node) => node.kind !== 'book' || used.has(node.id) || books.length <= 12)
  const keptIds = new Set(kept.map((node) => node.id))
  return {
    nodes: kept,
    edges: edges.filter((edge) => keptIds.has(edge.from) && keptIds.has(edge.to)),
  }
}

export async function loadKnowledgeGraph(space: string, items: Item[]) {
  const [books, highlights] = await Promise.all([shelf(space), listHighlights(space)])
  return buildKnowledgeGraph(items, books, highlights)
}

export function startOfDay(stamp = Date.now()) {
  const date = new Date(stamp)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

export function endOfDay(stamp = Date.now()) {
  return startOfDay(stamp) + 86400000 - 1
}

export function freshCard(
  space: string,
  data: Pick<ReviewCard, 'front' | 'back' | 'bookId' | 'bookTitle' | 'chapter'> & { highlightId?: string },
): ReviewCard {
  const now = Date.now()
  return {
    id: uid(),
    space,
    front: data.front.trim().slice(0, 5000),
    back: data.back.trim().slice(0, 2000),
    bookId: data.bookId,
    bookTitle: data.bookTitle,
    chapter: data.chapter,
    highlightId: data.highlightId,
    ease: 2.5,
    interval: 0,
    repetitions: 0,
    due: now,
    stamp: now,
  }
}

export function scheduleReview(card: ReviewCard, quality: number, now = Date.now()): ReviewCard {
  const grade = Math.max(0, Math.min(5, Math.round(quality)))
  let { ease, interval, repetitions } = card
  if (grade < 3) {
    repetitions = 0
    interval = 1
  } else {
    if (repetitions === 0) interval = 1
    else if (repetitions === 1) interval = 6
    else interval = Math.max(1, Math.round(interval * ease))
    repetitions += 1
  }
  ease = Math.max(1.3, ease + (0.1 - (5 - grade) * (0.08 + (5 - grade) * 0.02)))
  return {
    ...card,
    ease: Math.round(ease * 100) / 100,
    interval,
    repetitions,
    due: startOfDay(now) + interval * 86400000,
    stamp: now,
  }
}

export async function listReviewCards(space: string) {
  const all = await (await connectReview()).getAll('cards', spaceRange(space))
  return all.sort((a, b) => a.due - b.due || a.stamp - b.stamp)
}

export async function dueReviewCards(space: string, now = Date.now()) {
  return (await listReviewCards(space)).filter((card) => card.due <= endOfDay(now))
}

export async function saveReviewCard(card: ReviewCard) {
  await (await connectReview()).put('cards', card, reviewKey(card.space, card.id))
  return card
}

export async function removeReviewCard(space: string, id: string) {
  await (await connectReview()).delete('cards', reviewKey(space, id))
}

export async function addReviewFromHighlight(
  space: string,
  data: {
    text: string
    note?: string
    bookId: string
    bookTitle: string
    chapter: string
    highlightId?: string
  },
) {
  const existing = (await listReviewCards(space)).find(
    (card) =>
      (data.highlightId && card.highlightId === data.highlightId) ||
      (card.bookId === data.bookId && card.front === data.text.trim()),
  )
  if (existing) return existing
  return saveReviewCard(
    freshCard(space, {
      front: data.text,
      back: [data.note?.trim(), '《' + data.bookTitle + '》 · ' + data.chapter].filter(Boolean).join('\n'),
      bookId: data.bookId,
      bookTitle: data.bookTitle,
      chapter: data.chapter,
      highlightId: data.highlightId,
    }),
  )
}

export function planFromHighlight(data: { text: string; bookTitle: string; chapter: string; note?: string }): Item {
  const text = ('复习划线：' + data.text.trim()).slice(0, 5000)
  const day = iso()
  return {
    id: uid(),
    kind: 'task',
    title: text.slice(0, 600),
    body: [
      '> ' + data.text.trim().replaceAll('\n', '\n> '),
      '',
      '——《' + data.bookTitle + '》 · ' + data.chapter,
      data.note?.trim() || '',
    ]
      .filter((line, index, all) => line || all[index - 1])
      .join('\n')
      .trim(),
    created: Date.now(),
    time: Date.now(),
    folder: '',
    tags: ['划线转待办'],
    star: false,
    deleted: 0,
    archived: false,
    mode: 'rich',
    tasks: [{ text, id: uid(), done: false, at: 0, due: day, date: day }],
    assets: {},
  }
}

export function findPlan(items: Item[], itemId: string, taskId: string): { item: Item; task: Task } | undefined {
  const item = items.find((entry) => entry.id === itemId && !entry.deleted)
  const found = item?.tasks.find((entry) => entry.id === taskId)
  if (!item || !found) return
  return { item, task: found }
}

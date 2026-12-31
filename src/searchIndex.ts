export type SearchScope = '全部' | '笔记' | '协作文档' | '电子书'

export const searchScopes: SearchScope[] = ['全部', '笔记', '协作文档', '电子书']

export function normalizeQuery(query: string) {
  return query.trim().toLowerCase()
}

export function matchesQuery(text: string, query: string) {
  const needle = normalizeQuery(query)
  return !needle || text.toLowerCase().includes(needle)
}

export function noteHaystack(item: { title: string; body: string; tags: string[] }) {
  return item.title + ' ' + item.body + ' ' + item.tags.join(' ')
}

export function roomHaystack(room: { title: string; owner: string }) {
  return room.title + ' ' + room.owner
}

export function bookHaystack(book: { title: string; author: string }) {
  return book.title + ' ' + book.author
}

export function inScope(scope: SearchScope, kind: Exclude<SearchScope, '全部'>) {
  return scope === '全部' || scope === kind
}

import type { Chapter } from './bookFormat.ts'

export type Illustrations = Record<string, string>

const MAX_IMAGE = 2 * 1024 * 1024
const MAX_TOTAL = 24 * 1024 * 1024
const MAX_COUNT = 240
const ALLOWED = new Set([
  'p',
  'br',
  'hr',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'em',
  'strong',
  'b',
  'i',
  'u',
  'blockquote',
  'ul',
  'ol',
  'li',
  'span',
  'sub',
  'sup',
  'img',
  'figure',
  'figcaption',
  'pre',
  'code',
  'a',
  'div',
  'section',
  'article',
])
const BLOCK = /^(p|div|section|article|h[1-6]|blockquote|ul|ol|li|figure|figcaption|pre|hr)$/

export type IllustrationBag = {
  files: Record<string, Uint8Array>
  encrypted: Set<string>
  items: Illustrations
  bytes: number
  count: number
  ids: Map<string, string>
}

function encodeBase64(bytes: Uint8Array) {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64')
  let raw = ''
  for (let i = 0; i < bytes.length; i += 8192) raw += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(raw)
}

export function imageMime(bytes: Uint8Array) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47)
    return 'image/png'
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return 'image/gif'
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  )
    return 'image/webp'
  return ''
}

export function isBookImageName(name: string) {
  return /\.(?:jpe?g|png|gif|webp)$/i.test(name)
}

function unescapePath(path: string) {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

export function resolveBookPath(base: string, href: string) {
  const raw = href.split('#', 1)[0].split('?', 1)[0]
  if (!raw) return base
  const parts = raw.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const item of unescapePath(raw).split('/')) {
    if (item === '..') parts.pop()
    else if (item && item !== '.') parts.push(item)
  }
  return parts.join('/')
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function safeHref(href: string) {
  const value = href.trim()
  if (value.startsWith('#') || /^https?:\/\//i.test(value)) return value
  return ''
}

export function createIllustrationBag(
  files: Record<string, Uint8Array>,
  encrypted: Iterable<string> = [],
): IllustrationBag {
  return { files, encrypted: new Set(encrypted), items: {}, bytes: 0, count: 0, ids: new Map() }
}

function rememberImage(bag: IllustrationBag, key: string, bytes: Uint8Array) {
  const known = bag.ids.get(key)
  if (known) return known
  if (bag.count >= MAX_COUNT || bag.bytes + bytes.length > MAX_TOTAL || bytes.length > MAX_IMAGE) return ''
  const mime = imageMime(bytes)
  if (!mime) return ''
  const id = 'img' + (bag.count + 1)
  bag.items[id] = 'data:' + mime + ';base64,' + encodeBase64(bytes)
  bag.ids.set(key, id)
  bag.bytes += bytes.length
  bag.count++
  return id
}

export function takeEmbeddedImage(bag: IllustrationBag, base: string, href: string) {
  if (!href || /^(?:https?:|\/\/|javascript:|data:)/i.test(href)) {
    if (/^data:image\/(?:jpeg|png|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(href) && href.length < MAX_IMAGE * 1.4) {
      const key = 'data:' + href.slice(0, 80) + href.length
      const known = bag.ids.get(key)
      if (known) return known
      if (bag.count >= MAX_COUNT) return ''
      const id = 'img' + (bag.count + 1)
      bag.items[id] = href.replace(/\s+/g, '')
      bag.ids.set(key, id)
      bag.count++
      return id
    }
    return ''
  }
  const file = resolveBookPath(base, href)
  if (!file || bag.encrypted.has(file) || !bag.files[file]) return ''
  return rememberImage(bag, file, bag.files[file])
}

function imageHref(el: Element) {
  return (
    el.getAttribute('src') ||
    el.getAttribute('href') ||
    el.getAttributeNS('http://www.w3.org/1999/xlink', 'href') ||
    el.getAttribute('xlink:href') ||
    ''
  )
}

function hidden(el: Element) {
  return (
    el.hasAttribute('hidden') ||
    el.getAttribute('aria-hidden') === 'true' ||
    /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(el.getAttribute('style') || '')
  )
}

export function createHtmlSink(bag: IllustrationBag, base: string) {
  let html = ''
  let skipTitle = ''
  let skippedTitle = false
  const stack: string[] = []
  return {
    reset(title = '') {
      html = ''
      skipTitle = title
      skippedTitle = false
      stack.length = 0
    },
    text(value: string) {
      html += escapeHtml(value.replace(/\s+/g, ' '))
    },
    image(el: Element) {
      const name = el.localName.toLowerCase()
      const href =
        name === 'svg'
          ? Array.from(el.getElementsByTagNameNS('*', 'image'))
              .map(imageHref)
              .find(Boolean) || imageHref(el)
          : imageHref(el)
      const id = takeEmbeddedImage(bag, base, href)
      if (!id) return false
      html +=
        '<img data-illust="' +
        id +
        '" alt="' +
        escapeHtml((el.getAttribute('alt') || '插图').slice(0, 120)) +
        '">'
      return true
    },
    open(el: Element) {
      const name = el.localName.toLowerCase()
      if (!skippedTitle && skipTitle && /^h[1-6]$/.test(name)) {
        const label = (el.textContent || '').replace(/\s+/g, ' ').trim()
        if (label === skipTitle) {
          skippedTitle = true
          stack.push('')
          return false
        }
      }
      const tag = name === 'b' ? 'strong' : name === 'i' ? 'em' : name
      if (!ALLOWED.has(name) && name !== 'b' && name !== 'i') {
        stack.push('')
        return true
      }
      if (tag === 'br' || tag === 'hr') {
        html += '<' + tag + '>'
        stack.push('')
        return false
      }
      let attrs = ''
      if (tag === 'a') {
        const href = safeHref(el.getAttribute('href') || '')
        if (href) attrs += ' href="' + escapeHtml(href) + '"'
      }
      html += '<' + tag + attrs + '>'
      stack.push(tag)
      return true
    },
    close() {
      const tag = stack.pop()
      if (tag) html += '</' + tag + '>'
    },
    result() {
      return sanitizeBookHtml(html)
    },
  }
}

export function serializeBookHtml(
  root: Element,
  bag: IllustrationBag,
  base: string,
  skipTitle = '',
) {
  let html = ''
  let skippedTitle = false
  const visit = (node: Node, depth: number) => {
    if (depth > 80) return
    if (node.nodeType === 3 || node.nodeType === 4) {
      html += escapeHtml((node.nodeValue || '').replace(/\s+/g, ' '))
      return
    }
    if (node.nodeType !== 1) return
    const el = node as Element
    const name = el.localName.toLowerCase()
    if (
      /^(script|style|iframe|object|audio|video|nav|noscript|template|head|rt|form|input|button|textarea|select)$/.test(
        name,
      ) ||
      hidden(el)
    )
      return
    if (name === 'svg' || name === 'image') {
      const href =
        name === 'image'
          ? imageHref(el)
          : Array.from(el.getElementsByTagNameNS('*', 'image'))
              .map(imageHref)
              .find(Boolean) || ''
      const id = takeEmbeddedImage(bag, base, href)
      if (id) html += '<img data-illust="' + id + '" alt="' + escapeHtml(el.getAttribute('alt') || '插图') + '">'
      return
    }
    if (name === 'img') {
      const id = takeEmbeddedImage(bag, base, imageHref(el))
      if (id)
        html +=
          '<img data-illust="' +
          id +
          '" alt="' +
          escapeHtml((el.getAttribute('alt') || '插图').slice(0, 120)) +
          '">'
      return
    }
    if (!skippedTitle && skipTitle && /^h[1-6]$/.test(name)) {
      const label = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (label === skipTitle) {
        skippedTitle = true
        return
      }
    }
    const tag = name === 'b' ? 'strong' : name === 'i' ? 'em' : name
    if (!ALLOWED.has(name) && name !== 'b' && name !== 'i') {
      for (let child = el.firstChild; child; child = child.nextSibling) visit(child, depth + 1)
      return
    }
    if (tag === 'br' || tag === 'hr') {
      html += '<' + tag + '>'
      return
    }
    let attrs = ''
    if (tag === 'a') {
      const href = safeHref(el.getAttribute('href') || '')
      if (href) attrs += ' href="' + escapeHtml(href) + '"'
    }
    html += '<' + tag + attrs + '>'
    for (let child = el.firstChild; child; child = child.nextSibling) visit(child, depth + 1)
    html += '</' + tag + '>'
  }
  visit(root, 0)
  return sanitizeBookHtml(html)
}

export function sanitizeBookHtml(html: string) {
  return html
    .replace(/<\/?(?:script|style|iframe|object|embed|link|meta|form)[^>]*>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/\s(?:href|src)\s*=\s*(['"])\s*javascript:[^'"]*\1/gi, '')
}

export function enrichMarkupNovel(
  source: string,
  chapters: Chapter[],
  illustrations: Illustrations = {},
) {
  if (typeof DOMParser === 'undefined') return { chapters, illustrations }
  const wrapped =
    '<root>' +
    source
      .replace(/<!DOCTYPE[^>]*>/gi, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/<(img|br|hr|meta|link)(\b[^>]*?)\/?>/gi, '<$1$2/>') +
    '</root>'
  const doc = new DOMParser().parseFromString(wrapped, 'application/xml')
  const body = doc.getElementsByTagName('body')[0] || doc.documentElement
  if (!body || doc.getElementsByTagName('parsererror').length) return { chapters, illustrations }
  const bag = createIllustrationBag({})
  const html = serializeBookHtml(body, bag, '')
  if (chapters.length === 1) chapters[0].html = html
  else for (const chapter of chapters) chapter.html ||= htmlFromPlain(chapter.text)
  return { chapters, illustrations: { ...illustrations, ...bag.items } }
}

export function htmlFromPlain(text: string) {
  return text
    .split('\n')
    .map((row) => '<p>' + escapeHtml(row) + '</p>')
    .join('')
}

export function chapterHasImage(html?: string) {
  return !!html && /<img\b/i.test(html)
}

export function attachChapterHtml(chapters: Chapter[], start: number, html: string) {
  if (!html || start >= chapters.length) return
  if (chapters.length === start + 1) {
    chapters[start].html = html
    return
  }
  for (let i = start; i < chapters.length; i++) chapters[i].html = htmlFromPlain(chapters[i].text)
}

export function stripLeadingChapterTitle(html: string, title = '') {
  const label = title.replace(/\s+/g, ' ').trim()
  if (!label) return html
  return html.replace(/^\s*<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>\s*/i, (full, inner: string) => {
    const text = inner.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
    return text === label ? '' : full
  })
}

export function renderChapterHtml(html: string, illustrations: Illustrations = {}, title = '') {
  const clean = stripLeadingChapterTitle(sanitizeBookHtml(html), title).replace(/<img\b([^>]*)>/gi, (full, attrs: string) => {
    const id = attrs.match(/\bdata-illust\s*=\s*["']([^"']+)["']/)?.[1]
    const src = id ? illustrations[id] : ''
    if (!src || !/^data:image\/(?:jpeg|png|gif|webp);base64,/i.test(src)) return ''
    const alt = attrs.match(/\balt\s*=\s*["']([^"']*)["']/)?.[1] || '插图'
    return '<img data-illust="' + escapeHtml(id || '') + '" alt="' + escapeHtml(alt) + '" src="' + src + '">'
  })
  return clean
}

const spaceChar = /\s/

function compactCount(text: string, end = text.length) {
  let compact = 0
  for (let i = 0; i < text.length && i < end; i++) if (!spaceChar.test(text[i])) compact++
  return compact
}

function charIndexFromCompact(text: string, compactOffset: number) {
  let compact = 0
  for (let i = 0; i < text.length; i++) {
    if (spaceChar.test(text[i])) continue
    if (compact === compactOffset) return i
    compact++
  }
  return text.length
}

export function compactChapterText(text: string) {
  return text.replace(/\s+/g, '')
}

export function mapCompactOffset(chapterText: string, compactOffset: number) {
  return charIndexFromCompact(chapterText, compactOffset)
}

export function articleTextOffset(article: HTMLElement, node: Node, offset: number) {
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  let total = 0
  for (let current = walker.nextNode(); current; current = walker.nextNode()) {
    if (current.parentElement?.closest('button')) continue
    if (current === node) return total + compactCount(current.textContent || '', offset)
    total += compactCount(current.textContent || '')
  }
  if (node === article) return Math.min(offset, compactChapterText(article.textContent || '').length)
  return total
}

export function applyChapterMarks(
  article: HTMLElement,
  chapterText: string,
  marks: { start: number; end: number; className: string; id?: string }[],
) {
  if (!marks.length) return
  const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  const nodes: { node: Text; start: number; end: number }[] = []
  let compact = 0
  for (let current = walker.nextNode() as Text | null; current; current = walker.nextNode() as Text | null) {
    if (!current.length || current.parentElement?.closest('button,mark')) continue
    const length = compactCount(current.data)
    nodes.push({ node: current, start: compact, end: compact + length })
    compact += length
  }
  const ranges = marks
    .map((mark) => ({
      ...mark,
      from: compactIndex(chapterText, mark.start),
      to: compactIndex(chapterText, mark.end),
    }))
    .filter((mark) => mark.to > mark.from)
    .sort((a, b) => b.from - a.from)
  for (const mark of ranges) {
    for (let i = nodes.length - 1; i >= 0; i--) {
      const item = nodes[i]
      const from = Math.max(mark.from, item.start)
      const to = Math.min(mark.to, item.end)
      if (to <= from) continue
      const node = item.node
      const localFrom = charIndexFromCompact(node.data, from - item.start)
      const localTo = charIndexFromCompact(node.data, to - item.start)
      const selected = node.splitText(localFrom)
      selected.splitText(Math.max(0, localTo - localFrom))
      const wrap = document.createElement('mark')
      wrap.className = mark.className
      if (mark.id) wrap.dataset.highlight = mark.id
      selected.parentNode?.replaceChild(wrap, selected)
      wrap.appendChild(selected)
    }
  }
}

function compactIndex(chapterText: string, offset: number) {
  return compactCount(chapterText, offset)
}

export function packLibraryBody(chapters: Chapter[], illustrations?: Illustrations) {
  const rich = chapters.some((chapter) => chapter.html) || (illustrations && Object.keys(illustrations).length)
  return rich ? { chapters, illustrations: illustrations || {} } : chapters
}

export function unpackLibraryBody(value: unknown): { chapters: Chapter[]; illustrations: Illustrations } {
  if (Array.isArray(value)) return { chapters: value as Chapter[], illustrations: {} }
  if (value && typeof value === 'object' && Array.isArray((value as { chapters?: unknown }).chapters)) {
    const packed = value as { chapters: Chapter[]; illustrations?: Illustrations }
    return { chapters: packed.chapters, illustrations: packed.illustrations || {} }
  }
  throw Error('章节不完整，请重新下载')
}

export { BLOCK }

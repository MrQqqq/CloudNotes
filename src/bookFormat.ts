import { unzipSync, strFromU8 } from 'fflate'
import { formats } from '../shared/bookKinds.mjs'

export type Chapter = { title: string; text: string; html?: string }
export type Novel = {
  title: string
  author: string
  kind: keyof typeof formats | '短篇'
  chapters: Chapter[]
  illustrations?: Record<string, string>
}
// Keep original indices when ranking matches. A title hit should always
// land at the start, even if the same words recur halfway through the text.
export function chapterMatches(chapters: Chapter[], term: string) {
  const titles: { title: string; i: number; hit?: string }[] = [],
    body: typeof titles = []
  chapters.forEach(({ title, text }, i) => {
    if (title.includes(term)) titles.push({ i, title })
    else if (text.includes(term)) body.push({ i, title, hit: term })
  })
  return titles.concat(body)
}
export const maxBook = 200 * 1024 * 1024
import { decodeBook, parseTxt, parseTxtAsync, splitHeadings, heading, isHeading, addChapter } from '../shared/textBook.mjs'
import {
  attachChapterHtml,
  chapterHasImage,
  createHtmlSink,
  createIllustrationBag,
  type IllustrationBag,
} from './ebookIllustrations.ts'
export { decodeBook, parseTxt }

function xml(bytes: Uint8Array) {
  const source = decodeBook(bytes)
  if (/<!ENTITY/i.test(source)) throw Error('不支持自定义 XML 实体')
  const doc = new DOMParser().parseFromString(
    source.replace(/&nbsp;/g, ' ').replace(
      /&(mdash|ndash|ldquo|rdquo|lsquo|rsquo|hellip|emsp|ensp);/g,
      (_, key: string) =>
        ({
          mdash: '—',
          ndash: '–',
          ldquo: '“',
          rdquo: '”',
          lsquo: '‘',
          rsquo: '’',
          hellip: '…',
          emsp: '　',
          ensp: ' ',
        })[key] || '',
    ),
    'application/xml',
  )
  if (doc.getElementsByTagName('parsererror').length) throw Error('EPUB 章节格式有误')
  return doc
}
function unescapePath(path: string) {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}
function resolveName(base: string, href: string) {
  const raw = href.split('#', 1)[0].split('?', 1)[0]
  if (!raw) return base
  const parts = raw.startsWith('/') ? [] : base.split('/').slice(0, -1)
  for (const item of unescapePath(raw).split('/')) {
    if (item === '..') parts.pop()
    else if (item && item !== '.') parts.push(item)
  }
  return parts.join('/')
}
const nodes = (d: Document | Element, name: string) => Array.from(d.getElementsByTagNameNS('*', name))
function child(parent: Element, name: string) {
  for (let n = parent.firstChild; n; n = n.nextSibling) {
    if (n.nodeType === 1 && (n as Element).localName === name) return n as Element
  }
}
const normalize = (s: string) => s.replace(/\s+/g, ' ').trim()

// EPUB links point to a file AND a fragment. Keep both, with the EPUB 3
// contents navigation taking priority over NCX and unrelated page lists.
function epubToc(opf: Document, path: string, zip: Record<string, Uint8Array>) {
  const entries = new Map<string, string>()
  const navs = new Set<string>(),
    ncxs = new Set<string>()
  for (const item of nodes(opf, 'item')) {
    const href = item.getAttribute('href'),
      id = item.getAttribute('id')
    if (!href || !id) continue
    const file = resolveName(path, href)
    entries.set(id, file)
    if (!zip[file]) continue
    if (item.getAttribute('properties')?.split(/\s+/).includes('nav')) navs.add(file)
    else if (file.toLowerCase().endsWith('.ncx')) ncxs.add(file)
  }
  const toc = new Map<string, Map<string, string>>()
  let count = 0
  function link(base: string, href: string | null, label: string | undefined | null) {
    if (!href || !label || /^(?:\w+:|\/\/)/.test(href)) return
    const text = normalize(label).slice(0, 150)
    if (!text) return
    if (++count > 50000) throw Error('EPUB 目录过长，请分册导入')
    const file = resolveName(base, href)
    if (!zip[file]) return
    const hash = href.indexOf('#')
    const fragment = hash < 0 ? '' : unescapePath(href.slice(hash + 1))
    const targets = toc.get(file) ?? new Map<string, string>()
    if (!targets.has(fragment)) targets.set(fragment, text)
    toc.set(file, targets)
  }
  for (const file of navs) {
    const doc = xml(zip[file])
    const lists = nodes(doc, 'nav')
    const type = (n: Element) =>
      [
        n.getAttributeNS('http://www.idpf.org/2007/ops', 'type'),
        n.getAttribute('epub:type'),
        n.getAttribute('role'),
      ]
        .join(' ')
        .trim()
    const main =
      lists.find((n) => /(?:^|\s)(?:toc|doc-toc)(?:$|\s)/.test(type(n))) ?? lists.find((n) => !type(n))
    if (!main && lists.length) continue
    for (const a of nodes(main ?? doc, 'a'))
      link(file, a.getAttribute('href'), a.textContent?.trim() || a.getAttribute('title'))
  }
  for (const file of ncxs) {
    const doc = xml(zip[file])
    for (const point of nodes(doc, 'navPoint')) {
      const target = child(point, 'content')
      const name = child(point, 'navLabel')
      if (target && name) link(file, target.getAttribute('src'), name.textContent)
    }
  }
  return { entries, toc }
}

function epubSections(
  body: Element,
  targets: Map<string, string> | undefined,
  fallback: string,
  chapters: Chapter[],
  format?: { bag: IllustrationBag; file: string },
) {
  const seen = new Set<string>()
  let title = targets?.get('') || '',
    pinned = !!title
  let parts: string[] = []
  const sink = format ? createHtmlSink(format.bag, format.file) : undefined
  sink?.reset(title)
  function flush() {
    const rows = parts
      .join('')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
    parts = []
    const html = sink?.result() || ''
    sink?.reset(title)
    if (!rows.length && !chapterHasImage(html)) return
    if (!rows.length) rows.push('插图')
    if (title && rows[0] === title && rows.length > 1) rows.shift()
    const text = rows.join('\n')
    const start = chapters.length
    if (!pinned && rows.some(isHeading) && (!title || heading.test(title) || text.length > 30000)) {
      splitHeadings(chapters, text, title || '正文')
    } else addChapter(chapters, title || fallback, text)
    if (format) attachChapterHtml(chapters, start, html)
  }
  function visit(n: Node, depth: number) {
    if (depth > 100) throw Error('EPUB 章节结构过深')
    if (n.nodeType === 3 || n.nodeType === 4) {
      const value = (n.nodeValue || '').replace(/\s+/g, ' ')
      parts.push(value)
      sink?.text(value)
      return
    }
    if (n.nodeType !== 1) return
    const e = n as Element,
      name = e.localName.toLowerCase()
    if (name === 'img' || name === 'image' || name === 'svg') {
      if (!sink || sink.image(e)) parts.push('\n插图\n')
      return
    }
    if (
      /^(script|style|iframe|object|audio|video|nav|noscript|template|head|rt)$/.test(name) ||
      e.hasAttribute('hidden') ||
      e.getAttribute('aria-hidden') === 'true' ||
      /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(e.getAttribute('style') || '')
    )
      return
    const id = [e.getAttribute('id'), e.getAttribute('xml:id'), e.getAttribute('name')].find(
      (v) => !!v && targets?.has(v) && !seen.has(v),
    )
    if (id) {
      seen.add(id)
      flush()
      title = targets!.get(id)!
      pinned = true
      sink?.reset(title)
    }
    // Use the actual document order. An h1 later in a file must not rename
    // introductory text or a preceding h2. Anchors nested in h tags still run.
    const h = /^h[1-6]$/.test(name)
    if (h && (!pinned || (targets?.size === 1 && parts.some((s) => s.trim() && s.trim() !== title)))) {
      const label = normalize(e.textContent || '')
      if (label && label.length <= 150) {
        flush()
        title = label
        pinned = false
        sink?.reset(title)
      }
    }
    const block = /^(p|div|br|section|li|blockquote|h[1-6]|tr|hr|article)$/.test(name)
    if (block) parts.push('\n')
    const descend = sink ? sink.open(e) : true
    if (descend) for (let c = e.firstChild; c; c = c.nextSibling) visit(c, depth + 1)
    sink?.close()
    if (block) parts.push('\n')
  }
  visit(body, 0)
  flush()
}
export async function parseEpub(bytes: Uint8Array, name: string): Promise<Novel> {
  let size = 0,
    files = 0
  const zip = unzipSync(bytes, {
    filter: (f) => {
      if (++files > 25000) throw Error('EPUB 文件条目太多')
      if (!/\.(?:xml|opf|x?html?|ncx|xht|jpe?g|png|gif|webp|svg)$/i.test(f.name)) return false
      size += f.originalSize
      if (size > 200 * 1024 * 1024 || f.originalSize > 40 * 1024 * 1024)
        throw Error('EPUB 解压后过大，请分册导入')
      return !f.name.split('/').includes('..')
    },
  })
  const container = zip['META-INF/container.xml']
  if (!container) throw Error('无法读取 EPUB 目录')
  const encryption = zip['META-INF/encryption.xml']
  const locked = encryption
    ? nodes(xml(encryption), 'CipherReference').map((n) => n.getAttribute('URI') || '')
    : []
  if (locked.some((uri) => /\.(?:x?html?|xht|opf)(?:[?#]|$)/i.test(uri)))
    throw Error('这本 EPUB 的正文已加密，请选择未加密的文字版')
  const path = nodes(xml(container), 'rootfile')[0]?.getAttribute('full-path')
  if (!path || !zip[path]) throw Error('EPUB 缺少书籍信息')
  const opf = xml(zip[path])
  const title = nodes(opf, 'title')[0]?.textContent?.trim() || name
  const author = nodes(opf, 'creator')
    .map((n) => n.textContent?.trim())
    .filter(Boolean)
    .join('、')
  const { entries, toc } = epubToc(opf, path, zip)
  const bag = createIllustrationBag(
    zip,
    locked.map((uri) => resolveName(path, uri.split('#', 1)[0])),
  )
  const chapters: Chapter[] = []
  let index = 0,
    bytesRead = 0
  for (const ref of nodes(opf, 'itemref')) {
    if (index >= 25000) throw Error('EPUB 目录过长，请分册导入')
    if (++index % 8 === 0) await new Promise((ok) => setTimeout(ok, 0))
    const file = entries.get(ref.getAttribute('idref') || '')
    if (!file || !zip[file]) continue
    bytesRead += zip[file].length
    if (bytesRead > 200 * 1024 * 1024) throw Error('EPUB 正文过大，请分册导入')
    const chapter = xml(zip[file])
    const body = nodes(chapter, 'body')[0]
    if (!body) continue
    const fallback = nodes(chapter, 'title')[0]?.textContent?.trim() || '第 ' + (chapters.length + 1) + ' 章'
    const targets = toc.get(file)
    // A single broken fragment can still supply the file title. Never guess
    // which chapter to use when there are multiple missing targets.
    const single = targets?.size === 1 ? [...targets.values()][0] : ''
    epubSections(body, targets, single || fallback, chapters, { bag, file })
  }
  if (!chapters.length) throw Error('没有可阅读的正文，请使用未加密的文字版 EPUB')
  const illustrations = Object.keys(bag.items).length ? bag.items : undefined
  return { title: title.slice(0, 240), author: author.slice(0, 160), kind: 'EPUB', chapters, illustrations }
}
const suffixes = Object.entries(formats).flatMap(([kind, values]) =>
  values.map((ext) => ({ ext: '.' + ext, kind: kind as keyof typeof formats })),
)
export const bookAccept = [
  ...suffixes.map((s) => s.ext),
  'application/epub+zip',
  'text/plain',
  'application/pdf',
  'application/x-mobipocket-ebook',
  'application/x-mobi8-ebook',
  'application/vnd.amazon.ebook',
  'application/vnd.amazon.mobi',
  'application/x-fictionbook+xml',
  'text/html',
  'application/xhtml+xml',
  'text/markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
  'application/octet-stream',
].join(',')
export const bookFormatList = Object.keys(formats).join('、')

// Android pickers often hide unknown extensions when the page lists MIME
// types. The native chooser already opens every file, so the input can stay
// unrestricted and let the reader inspect the bytes.
export const bookPickerAccept =
  typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent) ? '*/*' : bookAccept

const knownBookMime = [
  'application/epub+zip',
  'application/pdf',
  'application/x-mobipocket-ebook',
  'application/x-mobi8-ebook',
  'application/vnd.amazon.ebook',
  'application/vnd.amazon.mobi',
  'application/x-mobipocket',
  'application/mobi',
  'application/x-fictionbook+xml',
  'text/plain',
  'text/html',
  'application/xhtml+xml',
  'text/markdown',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.oasis.opendocument.text',
]
const genericBookMime = new Set(['', '*/*', 'application/octet-stream', 'binary/octet-stream'])
const blockedBookExt = /\.(?:jpe?g|png|gif|webp|bmp|heic|avif|mp[34]|wav|aac|apk|exe|dll|dmg|iso|7z|rar)$/i

function ascii(bytes: Uint8Array, start: number, length: number) {
  return String.fromCharCode(...bytes.subarray(start, start + length))
}

function zipKind(bytes: Uint8Array): Novel['kind'] | undefined {
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) return
  try {
    const zip = unzipSync(bytes, {
      filter: (file) =>
        /^(?:mimetype|META-INF\/container\.xml|word\/document\.xml|content\.xml)$/i.test(file.name) ||
        /\.fb2$/i.test(file.name),
    })
    const mime = zip.mimetype ? strFromU8(zip.mimetype) : ''
    if (zip['META-INF/container.xml'] || /epub/i.test(mime)) return 'EPUB'
    if (zip['word/document.xml']) return 'DOCX'
    if (zip['content.xml'] || /opendocument\.text/i.test(mime)) return 'ODT'
    if (Object.keys(zip).some((name) => name.toLowerCase().endsWith('.fb2'))) return 'FB2'
  } catch {
    /* Damaged archives still go through the named parser when the suffix is known. */
  }
}

export function sniffBook(bytes: Uint8Array): Novel['kind'] | undefined {
  if (bytes.length >= 68) {
    const palm = ascii(bytes, 60, 8)
    if (palm === 'BOOKMOBI') return 'MOBI'
    if (palm === 'TEXtREAd') return 'PalmDOC'
  }
  if (ascii(bytes, 0, 5) === '%PDF-') return 'PDF'
  const zip = zipKind(bytes)
  if (zip) return zip
  const head = new TextDecoder('utf-8', { fatal: false }).decode(bytes.subarray(0, 240)).trim()
  if (/<(?:[\w.-]+:)?FictionBook\b/i.test(head)) return 'FB2'
  if (/^(?:<!DOCTYPE\s+html|<html[\s>])/i.test(head)) return 'HTML'
}

export function bookFileSupported(file: File) {
  const name = file.name.trim().toLowerCase()
  if (suffixes.some((item) => name.endsWith(item.ext))) return true
  if (knownBookMime.includes(file.type)) return true
  if (blockedBookExt.test(name)) return false
  return genericBookMime.has(file.type) || !file.type
}

export async function readBook(file: File): Promise<Novel> {
  if (file.size > maxBook) throw Error('单本电子书请控制在 200 MB 以内')
  const raw = file.name.trim()
  const suffix = suffixes.find((s) => raw.toLowerCase().endsWith(s.ext))
  const bytes = new Uint8Array(await file.arrayBuffer())
  if (!bytes.length) throw Error('文件为空，没有可阅读的正文')
  if (bytes.length > maxBook) throw Error('单本电子书请控制在 200 MB 以内')
  const sniffed = sniffBook(bytes)
  let kind = suffix?.kind || sniffed
  if (sniffed === 'MOBI' && kind !== 'AZW' && kind !== 'AZW3') kind = 'MOBI'
  if (sniffed === 'PalmDOC') kind = 'PalmDOC'
  if (!kind && file.type === 'application/epub+zip') kind = 'EPUB'
  if (!kind && knownBookMime.includes(file.type) && file.type.startsWith('text/')) kind = 'TXT'
  if (!kind && /\.kfx$/i.test(raw)) throw Error('暂不支持 KFX，请选择未加密的 MOBI、AZW3 或 EPUB 文件')
  if (!kind) throw Error('不支持此文件格式。可导入 ' + bookFormatList + ' 等文字版书籍')
  const name =
    (suffix ? raw.slice(0, -suffix.ext.length) : raw.replace(/\.[^.]+$/, '')).trim().slice(0, 240) ||
    '未命名书籍'
  try {
    if (kind === 'TXT') return await parseTxtAsync(bytes, name)
    if (kind === 'EPUB') return await parseEpub(bytes, name)
    if (kind === 'PDF') return await (await import('./pdfBook.ts')).parsePdf(bytes, name)
    if (kind === 'MOBI' || kind === 'AZW' || kind === 'AZW3' || kind === 'PalmDOC')
      return await (await import('./kindle.ts')).parseKindle(bytes, name, kind)
    return (await import('./bookMarkup.ts')).parseDocument(bytes, name, kind)
  } catch (e) {
    if (e instanceof Error && /[\u4e00-\u9fff]/u.test(e.message)) throw e
    throw Error('无法解析 ' + kind + '，请检查文件是否完整、未加密且格式正确', { cause: e })
  }
}

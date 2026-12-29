import { unzipSync } from 'fflate'

export type Chapter = { title: string; text: string }
export type Novel = { title: string; author: string; kind: 'EPUB' | 'TXT' | '短篇'; chapters: Chapter[] }
export const maxBook = 32 * 1024 * 1024
export function decodeBook(bytes: Uint8Array) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}

const heading =
  /^(?:第[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟\d０-９]+[章节回卷部篇集幕话]|(?:楔子|前言|序章?|序言|尾声|后记|番外|引子|终章|作者的话)(?:$|[\s：:·（(一二三四五六七八九十0-9])|(?:chapter|part|book)\s+(?:\d+|[ivxlcdm]+)\b)/i
function addChapter(chapters: Chapter[], title: string, text: string) {
  let rest = text.trim(),
    part = 0
  if (!rest) return
  while (rest.length) {
    if (chapters.length >= 10000) throw Error('章节太多，请分册导入')
    let end = Math.min(30000, rest.length)
    if (end < rest.length) {
      const breakAt = Math.max(rest.lastIndexOf('\n', end), rest.lastIndexOf('。', end))
      if (breakAt > 18000) end = breakAt + 1
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--
    }
    chapters.push({
      title: title.slice(0, 150) + (part ? ' · ' + (part + 1) : ''),
      text: rest.slice(0, end).trim(),
    })
    rest = rest.slice(end).trimStart()
    part++
  }
}
export function parseTxt(bytes: Uint8Array, name: string): Novel {
  const text = decodeBook(bytes).replace(/\r\n?/g, '\n')
  if (!text.trim() || text.includes('\0')) throw Error('请导入有正文的 TXT 文本')
  const chapters: Chapter[] = []
  splitHeadings(chapters, text, '正文')
  return { title: name, author: '', kind: 'TXT', chapters }
}

function splitHeadings(chapters: Chapter[], text: string, initialTitle: string) {
  let section = initialTitle,
    lines: string[] = []
  const start = chapters.length
  for (const raw of text.split('\n')) {
    const row = raw.trim()
    if (!row) continue
    if (row.length <= 90 && heading.test(row)) {
      if (lines.length) {
        addChapter(chapters, section === '正文' ? '卷首' : section, lines.join('\n'))
        section = row
      } else if (section === initialTitle) section = row
      else section = (section + ' · ' + row).slice(0, 150)
      lines = []
    } else lines.push(row)
  }
  addChapter(chapters, section, lines.join('\n'))
  if (chapters.length === start) addChapter(chapters, initialTitle, text)
  else if (!lines.length) addChapter(chapters, section, section)
}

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
function resolveName(base: string, href: string) {
  const parts = base.split('/').slice(0, -1)
  for (const item of decodeURIComponent(href.split('#')[0]).split('/')) {
    if (item === '..') parts.pop()
    else if (item && item !== '.') parts.push(item)
  }
  return parts.join('/')
}
const nodes = (d: Document, name: string) => Array.from(d.getElementsByTagNameNS('*', name))
function content(root: Node) {
  const parts: string[] = []
  function visit(n: Node, depth: number) {
    if (depth > 100) throw Error('EPUB 章节结构过深')
    if (n.nodeType === 3 || n.nodeType === 4) {
      parts.push((n.nodeValue || '').replace(/\s+/g, ' '))
      return
    }
    if (n.nodeType !== 1) return
    const name = (n as Element).localName.toLowerCase()
    if (/^(script|style|iframe|svg|object|audio|video|nav|noscript|template|head)$/.test(name)) return
    const breakLine = /^(p|div|br|section|li|blockquote|h[1-6]|tr|hr|article)$/.test(name)
    if (breakLine) parts.push('\n')
    for (let child = n.firstChild; child; child = child.nextSibling) visit(child, depth + 1)
    if (breakLine) parts.push('\n')
  }
  visit(root, 0)
  return parts
    .join('')
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean)
    .join('\n')
}
export async function parseEpub(bytes: Uint8Array, name: string): Promise<Novel> {
  let size = 0,
    files = 0
  const zip = unzipSync(bytes, {
    filter: (f) => {
      if (++files > 25000) throw Error('EPUB 文件条目太多')
      if (!/\.(?:xml|opf|x?html?|ncx|xht)$/i.test(f.name)) return false
      size += f.originalSize
      if (size > 64 * 1024 * 1024 || f.originalSize > 10 * 1024 * 1024)
        throw Error('EPUB 解压后过大，请分册导入')
      return !f.name.split('/').includes('..')
    },
  })
  const container = zip['META-INF/container.xml']
  if (!container) throw Error('无法读取 EPUB 目录')
  const path = nodes(xml(container), 'rootfile')[0]?.getAttribute('full-path')
  if (!path || !zip[path]) throw Error('EPUB 缺少书籍信息')
  const opf = xml(zip[path])
  const title = nodes(opf, 'title')[0]?.textContent?.trim() || name
  const author = nodes(opf, 'creator')
    .map((n) => n.textContent?.trim())
    .filter(Boolean)
    .join('、')
  const entries = new Map<string, string>()
  const labels = new Map<string, string>()
  const indexed = new Set<string>()
  for (const item of nodes(opf, 'item')) {
    const href = item.getAttribute('href'),
      id = item.getAttribute('id')
    if (!href || !id) continue
    const file = resolveName(path, href)
    entries.set(id, file)
    if (!zip[file] || indexed.has(file)) continue
    if (item.getAttribute('properties')?.split(/\s+/).includes('nav')) {
      indexed.add(file)
      const nav = xml(zip[file])
      for (const link of nodes(nav, 'a')) {
        const dest = link.getAttribute('href')
        if (dest && link.textContent) labels.set(resolveName(file, dest), link.textContent.trim())
      }
    }
    if (file.toLowerCase().endsWith('.ncx')) {
      indexed.add(file)
      for (const n of nodes(xml(zip[file]), 'navPoint')) {
        const dst = n.getElementsByTagNameNS('*', 'content')[0]?.getAttribute('src')
        const label = n.getElementsByTagNameNS('*', 'text')[0]?.textContent
        if (dst && label) labels.set(resolveName(file, dst), label.trim())
      }
    }
  }
  const chapters: Chapter[] = []
  let index = 0,
    bytesRead = 0
  for (const ref of nodes(opf, 'itemref')) {
    if (index >= 25000) throw Error('EPUB 目录过长，请分册导入')
    if (++index % 20 === 0) await new Promise((ok) => setTimeout(ok, 0))
    const file = entries.get(ref.getAttribute('idref') || '')
    if (!file || !zip[file]) continue
    bytesRead += zip[file].length
    if (bytesRead > 64 * 1024 * 1024) throw Error('EPUB 正文过大，请分册导入')
    const chapter = xml(zip[file])
    const body = nodes(chapter, 'body')[0]
    if (!body) continue
    const text = content(body)
    if (!text) continue
    const h = ['h1', 'h2', 'h3', 'h4'].map((n) => nodes(chapter, n)[0]?.textContent?.trim()).find(Boolean)
    const first = text.split('\n', 1)[0]
    const label =
      h ||
      labels.get(file) ||
      (first.length < 60 && heading.test(first) ? first : '') ||
      nodes(chapter, 'title')[0]?.textContent?.trim() ||
      '第 ' + (chapters.length + 1) + ' 章'
    // Some EPUBs store the whole novel, including its chapter headings, in one XHTML file.
    const bodyText = text.startsWith(label + '\n') ? text.slice(label.length + 1) : text
    if (
      bodyText.split('\n').some((row) => row.length <= 90 && heading.test(row)) &&
      (heading.test(label) || bodyText.length > 30000)
    ) {
      splitHeadings(chapters, bodyText, label)
    } else addChapter(chapters, label, bodyText)
  }
  if (!chapters.length) throw Error('没有可阅读的正文，请使用未加密的文字版 EPUB')
  return { title: title.slice(0, 240), author: author.slice(0, 160), kind: 'EPUB', chapters }
}
export async function readBook(file: File) {
  if (file.size > maxBook) throw Error('单本电子书请控制在 32 MB 以内')
  if (!/\.(epub|txt)$/i.test(file.name)) throw Error('请选择 EPUB 或 TXT 小说')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const name = file.name.replace(/\.(epub|txt)$/i, '')
  return /\.txt$/i.test(file.name) ? parseTxt(bytes, name) : parseEpub(bytes, name)
}

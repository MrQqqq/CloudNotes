import { Parser } from 'htmlparser2'
import { unzipSync } from 'fflate'
import { marked } from 'marked'
import { addChapter, decodeBook, isHeading, splitHeadings } from '../shared/textBook.mjs'
import type { Chapter, Novel } from './bookFormat.ts'
import { enrichMarkupNovel } from './ebookIllustrations.ts'

const MB = 1024 * 1024
type Kind = Novel['kind']
export function readMarkup(bytes: Uint8Array) {
  const declaration = new TextDecoder().decode(bytes.subarray(0, 512))
  const encoding = declaration.match(
    /(?:^<\?xml[^>]*\bencoding|<meta\b[^>]*\bcharset)\s*=\s*['"]?([\w-]+)/i,
  )?.[1]
  if (encoding && !/^utf-?16/i.test(encoding)) {
    try {
      return new TextDecoder(encoding).decode(bytes)
    } catch {
      /* fall back to the text reader */
    }
  }
  return decodeBook(bytes)
}

// Older Kindle books can omit the binary directory and put filepos links
// together in a printed contents page. Ignore isolated links and notes.
export function kindleLinks(source: string) {
  type Link = { fid: number; offset: number; title: string }
  let current: Link | undefined,
    run: Link[] = [],
    best: Link[] = [],
    gap = 0
  let skip = 0,
    seen = 0
  function finish() {
    if (run.length >= 2 && run.length > best.length) best = run
    run = []
  }
  if (!/filepos\s*=|kindle:pos:fid:/i.test(source)) return best
  const parser = new Parser(
    {
      onopentag(tag, attrs) {
        if (++seen > 1500000) throw Error('电子书结构过于复杂，请分册导入')
        if (skip) {
          skip++
          return
        }
        if (/^(script|style|head|iframe|object|svg)$/.test(tag)) {
          skip = 1
          return
        }
        if (tag === 'mbp:pagebreak' || tag === 'hr') {
          finish()
          return
        }
        if (tag !== 'a') return
        const addr = attrs.filepos ?? attrs.href?.replace(/^filepos:/i, '')
        const kf = attrs.href?.match(/^kindle:pos:fid:([0-9a-v]+):off:([0-9a-v]+)$/i)
        if (kf) current = { fid: parseInt(kf[1], 32), offset: parseInt(kf[2], 32), title: '' }
        else if (addr && /^\d{1,10}$/.test(addr)) current = { fid: -1, offset: Number(addr), title: '' }
      },
      ontext(s) {
        if (skip) return
        if (current) {
          if (current.title.length < 256) current.title += s.slice(0, 256)
        } else gap += s.trim().length
      },
      onclosetag(tag) {
        if (skip) {
          skip--
          return
        }
        if (tag !== 'a' || !current) return
        const link = current
        current = undefined
        link.title = link.title.replace(/\s+/g, ' ').trim()
        if (!link.title || link.title.length > 150 || /^[\s\d()[\]†*]+$/.test(link.title)) return
        const prev = run.at(-1)
        if (
          prev &&
          (gap > 120 || link.fid < prev.fid || (link.fid === prev.fid && link.offset < prev.offset))
        )
          finish()
        if (run.length < 10000 && (prev?.fid !== link.fid || prev.offset !== link.offset)) run.push(link)
        gap = 0
      },
    },
    { recognizeSelfClosing: true },
  )
  parser.end(source)
  finish()
  return best
}

// Limit internal links to a declared HTML contents block. Footnotes, back
// links and ordinary cross-references must not turn into chapter boundaries.
function htmlContents(source: string) {
  const links = new Map<string, string>()
  if (!/href\s*=\s*['"]?#/i.test(source)) return links
  let depth = 0,
    nav = 0,
    link = '',
    label = '',
    count = 0,
    ignore = 0
  const parser = new Parser(
    {
      onopentag(tag, attrs) {
        if (++depth > 200 || ++count > 1500000) throw Error('电子书结构过于复杂，请分册导入')
        if (ignore) return
        if (/^(script|style|template|iframe|svg)$/.test(tag)) {
          ignore = depth
          return
        }
        const role = (attrs.role || attrs['epub:type'] || '').toLowerCase()
        if (
          !nav &&
          (/^(doc-toc|toc)$/.test(role) ||
            (tag === 'nav' && !role) ||
            /\b(?:toc|table-of-contents|contents)\b/i.test(attrs.id || '') ||
            /(?:^|\s)toc(?:\s|$)/i.test(attrs.class || ''))
        )
          nav = depth
        if (nav && tag === 'a' && attrs.href?.startsWith('#')) {
          link = attrs.href.slice(1)
          try {
            link = decodeURIComponent(link)
          } catch {
            /* literal anchor name */
          }
          label = ''
        }
      },
      ontext(s) {
        if (!ignore && link && label.length < 160) label += s.slice(0, 160)
      },
      onclosetag(tag) {
        if (tag === 'a' && link) {
          const title = label.replace(/\s+/g, ' ').trim()
          if (title && title.length <= 150 && links.size < 10000 && !links.has(link)) links.set(link, title)
          link = ''
        }
        if (depth === nav) nav = 0
        if (depth === ignore) ignore = 0
        depth--
      },
    },
    { recognizeSelfClosing: true },
  )
  parser.end(source)
  return links
}

// SAX-style text extraction. Never mount book markup in the page or request its resources.
export function parseMarkup(
  source: string,
  name: string,
  kind: Kind,
  metadata = { title: '', author: '' },
  positions: { at: number; title: string }[] = [],
): Novel {
  if (/<!ENTITY\b/i.test(source)) throw Error('不支持自定义 XML 实体')
  if (kind === 'Markdown') source = marked.parse(source, { async: false })
  const fb = kind === 'FB2',
    word = kind === 'DOCX',
    odt = kind === 'ODT'
  const structured = fb || word || odt
  const chapters: Chapter[] = []
  let title = metadata.title,
    author = metadata.author
  let label = '正文',
    lines: string[] = [],
    line = '',
    level = 0,
    skip = 0,
    headline = 0,
    inBody = !structured
  let capture = '',
    meta = '',
    metaDepth = 0,
    entries = 0,
    chars = 0,
    inText = 0,
    inParagraph = 0
  const authors: string[] = []
  const anchors = !structured && !positions.length ? htmlContents(source) : new Map<string, string>()
  let target = 0,
    pinned = false
  function begin(title: string) {
    endLine()
    if (lines.length) section()
    label = title
    pinned = true
  }
  function boundary(at: number) {
    while (target < positions.length && positions[target].at <= at) {
      begin(positions[target++].title)
    }
  }
  function section() {
    // A contents table may have dozens of adjacent chapter names with no body.
    // Keep those lines intact instead of merging them into a truncated chapter title.
    const contents = lines.length > 1 && lines.slice(1).every(isHeading)
    if (pinned) {
      // The printed title may span several lines, e.g. "Chapter I" + its subtitle.
      const plain = (s: string) => s.replace(/\s+/g, '').toLowerCase()
      let prefix = ''
      for (let i = 0; i < Math.min(5, lines.length - 1); i++) {
        prefix += plain(lines[i])
        if (prefix === plain(label)) {
          lines = lines.slice(i + 1)
          break
        }
        if (!plain(label).startsWith(prefix)) break
      }
    }
    const text = lines.join('\n')
    if (!pinned && label === '正文' && !contents) splitHeadings(chapters, text, label)
    else addChapter(chapters, label, text)
    lines = []
    label = '正文'
    pinned = false
  }
  function endLine(asHeading = false) {
    const row = line.replace(/[\t \r\n]+/g, ' ').trim()
    line = ''
    if (!row) return
    if (!pinned && asHeading && row.length <= 160) {
      if (lines.length) section()
      label = label === '正文' ? row : (label + ' · ' + row).slice(0, 160)
    } else lines.push(row)
  }
  const local = (tag: string) => tag.substring(tag.lastIndexOf(':') + 1).toLowerCase()
  const block =
    /^(p|div|br|hr|section|article|li|blockquote|h[1-6]|tr|pre|address|subtitle|v|empty-line|poem|stanza|h|line-break|pagebreak)$/
  const parser = new Parser(
    {
      onopentag(tag, attrs) {
        const t = local(tag)
        if (++level > 200 || ++entries > 1500000) throw Error('电子书结构过于复杂，请分册导入')
        if (skip) return
        if (
          /^(script|style|iframe|svg|object|audio|video|nav|noscript|template|binary|image|del|instrtext|annotation|scripted|rt)$/.test(
            t,
          ) ||
          attrs.hidden !== undefined ||
          attrs['aria-hidden'] === 'true' ||
          /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(attrs.style || '')
        ) {
          skip = level
          return
        }
        if (!structured && t === 'meta' && /^(author|dc\.creator)$/i.test(attrs.name || ''))
          author ||= attrs.content || ''
        if (!structured && t === 'head') inBody = false
        if (t === 'body' && !word && !odt) {
          if (fb && attrs.name === 'notes') {
            skip = level
            return
          }
          inBody = true
        }
        if ((word && tag === 'w:body') || (odt && tag === 'office:text')) inBody = true
        if (!inBody || (!structured && t === 'title')) {
          if (!capture && ((fb && /^(book-title|author)$/.test(t)) || (!structured && t === 'title'))) {
            capture = t
            meta = ''
            metaDepth = level
          } else if (capture === 'author' && /^(first-name|last-name|middle-name|nickname)$/.test(t))
            meta += ' '
          return
        }
        if (positions.length) boundary(parser.endIndex)
        const id = attrs.id || (t === 'a' ? attrs.name : '')
        if (id && anchors.has(id)) {
          begin(anchors.get(id)!)
          anchors.delete(id)
        }
        if (word && tag === 'w:t') inText = level
        if (word && t === 'pstyle' && /^(heading\s*[1-6]|标题\s*[1-6]|[1-6])$/i.test(attrs['w:val'] || ''))
          headline = inParagraph
        if (word && (t === 'tab' || t === 'tc')) line += ' '
        if (odt && /^(tab|s)$/.test(t)) line += ' '
        if ((word || odt) && /^(p|h)$/.test(t)) inParagraph = level
        if (t === 'td' || t === 'th' || (headline && (t === 'br' || t === 'p' || t === 'line-break')))
          line += ' '
        if (t === 'pagebreak') {
          endLine()
          if (lines.length && !pinned) section()
        } else if ((fb && t === 'title') || (odt && t === 'h') || (!structured && /^h[1-6]$/.test(t))) {
          endLine()
          headline = level
        } else if (!headline && block.test(t)) endLine()
      },
      ontext(part) {
        if (skip) return
        if (capture) {
          if (meta.length < 512) meta += part.slice(0, 512)
          return
        }
        if (!inBody || (word && !inText) || (odt && !inParagraph)) return
        if ((chars += part.length) > 200 * MB) throw Error('正文过大，请分册导入')
        if (target < positions.length) {
          boundary(parser.startIndex)
          let start = parser.startIndex
          while (
            target < positions.length &&
            positions[target].at <= parser.endIndex &&
            positions[target].at - start < part.length
          ) {
            const end = positions[target].at
            line += part.slice(0, end - start)
            part = part.slice(end - start)
            boundary(end)
            start = end
          }
        }
        line += part
      },
      onclosetag(tag) {
        const t = local(tag)
        if (skip) {
          if (level === skip) skip = 0
        } else if (capture) {
          if (level === metaDepth) {
            const v = meta.replace(/\s+/g, ' ').trim()
            if (capture === 'author') {
              if (v && authors.length < 10) authors.push(v)
            } else title ||= v
            capture = ''
          }
        } else if (t === 'head' && !structured) inBody = true
        else if (inBody) {
          if (level === inText) inText = 0
          if (level === inParagraph) inParagraph = 0
          if (level === headline) {
            endLine(true)
            headline = 0
          } else if (!headline && block.test(t)) endLine()
          if (t === 'body' || (odt && tag === 'office:text')) {
            endLine()
            if (lines.length && !pinned) section()
            if (structured) inBody = false
          }
        }
        level--
      },
    },
    { xmlMode: structured, decodeEntities: true, recognizeSelfClosing: true },
  )
  parser.end(source)
  endLine()
  if (lines.length) section()
  if (!chapters.length && label !== '正文') addChapter(chapters, '正文', label)
  if (!chapters.length) throw Error('没有可读取的文字正文，请确认书籍完整且未加密')
  return {
    title: (title.trim() || name).slice(0, 240),
    author: (author.trim() || authors.join('、')).slice(0, 160),
    kind,
    chapters,
  }
}

export function parseDocument(data: Uint8Array, name: string, kind: Kind) {
  let source = data
  const meta = { title: '', author: '' }
  if (kind === 'DOCX' || kind === 'ODT' || (kind === 'FB2' && data[0] === 80 && data[1] === 75)) {
    const docx = kind === 'DOCX'
    const main = docx ? 'word/document.xml' : 'content.xml'
    const props = docx ? 'docProps/core.xml' : 'meta.xml'
    let total = 0,
      count = 0
    const zip = unzipSync(data, {
      filter: (f) => {
        if (++count > 20000) throw Error('压缩文件条目过多')
        if (
          f.name.split('/').includes('..') ||
          !(kind === 'FB2' ? /\.fb2$/i.test(f.name) : [main, props].includes(f.name))
        )
          return false
        if ((total += f.originalSize) > 200 * MB || (f.name === props && f.originalSize > 4 * MB))
          throw Error('文档解压后过大，请分册导入')
        return true
      },
    })
    if (kind === 'FB2' && Object.keys(zip).length !== 1) throw Error('压缩包内应只有一本 FB2 电子书')
    source = kind === 'FB2' ? Object.values(zip)[0] : zip[main]
    if (!source) throw Error('未找到文档正文，请确认文件完整且未加密')
    if (zip[props]) {
      const doc = readMarkup(zip[props])
      if (!/<!ENTITY/i.test(doc)) {
        const tree = new DOMParser().parseFromString(doc, 'application/xml')
        const field = (key: string) => tree.getElementsByTagNameNS('*', key)[0]?.textContent?.trim() || ''
        meta.title = field('title')
        meta.author = field('creator') || field('initial-creator')
      }
    }
  }
  const text = readMarkup(source)
  if (text.includes('\0')) throw Error('无法识别正文编码，请检查文件格式')
  if (kind === 'FB2' && !/<(?:[\w.-]+:)?FictionBook\b/i.test(text)) throw Error('无效的 FB2 电子书')
  const novel = parseMarkup(text, name, kind, meta)
  if (kind !== 'HTML' && kind !== 'Markdown') return novel
  const sourceHtml = kind === 'Markdown' ? String(marked.parse(text, { async: false })) : text
  const rich = enrichMarkupNovel(sourceHtml, novel.chapters, novel.illustrations)
  return {
    ...novel,
    chapters: rich.chapters,
    illustrations: Object.keys(rich.illustrations).length ? rich.illustrations : undefined,
  }
}

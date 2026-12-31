import { Mark, type Editor } from '@tiptap/core'
import { typography, spanEnd, readFont, readLayout } from './typesetting.ts'

export const inks = { ocean: '#1265ae', leaf: '#09785d', plum: '#8052ae', rose: '#bc374e', amber: '#a5550d' }
export type Ink = keyof typeof inks
const inkNames = Object.keys(inks).join('|')
const customInk = /^hex-([0-9a-f]{6})$/

// Named inks stay stable in saved notes. Any other color is stored as hex-rrggbb.
export function inkColor(value?: string | null) {
  if (!value) return
  if (Object.hasOwn(inks, value)) return inks[value as Ink]
  const custom = customInk.exec(value)
  return custom ? '#' + custom[1] : undefined
}
export function inkToken(input: string) {
  let hex = input.trim().toLowerCase()
  const short = /^#([0-9a-f]{3})$/.exec(hex)
  if (short) hex = '#' + [...short[1]].map((digit) => digit + digit).join('')
  const named = (Object.entries(inks) as [Ink, string][]).find(([, color]) => color === hex)
  if (named) return named[0]
  const full = /^#([0-9a-f]{6})$/.exec(hex)
  return full ? 'hex-' + full[1] : undefined
}

// Only explicit, round-trippable markup can enter rich mode. Preserve unfamiliar Markdown in source mode.
export function unsupported(s: string) {
  let spans = 0,
    invalid = false
  const rest = s
    .replace(/<\/?(?:mark|u|sup|sub)>|<br\s*\/?>/gi, '')
    .replace(/<span data-math="(inline|block)">([\s\S]*?)<\/span>/g, (_tag, _kind, inner) => {
      if (/[<>]/.test(inner)) invalid = true
      return ''
    })
    .replace(/<span data-(ink|font|layout)="([a-z0-9-]+)">|<\/span>/g, (tag, key, value) => {
      if (!key) {
        if (--spans < 0) invalid = true
      } else {
        if (!(key === 'font' ? readFont(value) : key === 'layout' ? readLayout(value) : inkColor(value)))
          invalid = true
        spans++
      }
      return ''
    })
  if (invalid || spans !== 0) return true
  return /<\/?[a-z][^>\n]*>|<!--|\$\$|\[\^[^\]]+\]|^\s*:::\w+|^\s*~~~(?:mermaid|math)|^\s*\x60{3,}(?:mermaid|math)/im.test(
    rest,
  )
}

function inline(name: 'mark' | 'sup' | 'sub' | 'ink') {
  const color = name === 'ink',
    tag = color ? 'span' : name
  const open = color
    ? new RegExp('^<span data-ink="(' + inkNames + '|hex-[0-9a-f]{6})">')
    : new RegExp('^<' + tag + '>', 'i')
  return Mark.create({
    name,
    excludes: name === 'sup' || name === 'sub' ? 'sup sub' : name,
    addAttributes() {
      return color ? { ink: { default: 'ocean', parseHTML: (el) => el.getAttribute('data-ink') } } : {}
    },
    parseHTML() {
      return color
        ? [
            {
              tag: 'span[data-ink]',
              getAttrs: (el) => (inkColor(el.getAttribute('data-ink')) ? null : false),
            },
          ]
        : [{ tag }]
    },
    renderHTML({ mark }) {
      if (!color) return [tag, 0]
      const ink = String(mark.attrs.ink || '')
      const value = inkColor(ink)
      const attrs: Record<string, string> = { 'data-ink': ink }
      if (value && ink.startsWith('hex-')) attrs.style = 'color:' + value
      return ['span', attrs, 0]
    },
    parseMarkdown(token, h) {
      return h.applyMark(name, h.parseInline(token.tokens || []), color ? { ink: token.ink } : {})
    },
    renderMarkdown(node, h) {
      const attrs = color ? ' data-ink="' + node.attrs?.ink + '"' : ''
      return '<' + tag + attrs + '>' + h.renderChildren(node) + '</' + tag + '>'
    },
    markdownTokenizer: {
      name,
      level: 'inline',
      start(src) {
        return src.toLowerCase().indexOf(color ? '<span data-ink=' : '<' + tag + '>')
      },
      tokenize(src, _tokens, lexer) {
        const match = open.exec(src)
        if (!match) return
        const end = color
          ? spanEnd(src, match[0].length)
          : src.toLowerCase().indexOf('</' + tag + '>', match[0].length)
        if (end <= match[0].length) return
        const text = src.slice(match[0].length, end)
        return {
          type: name,
          raw: src.slice(0, end + tag.length + 3),
          ink: match[1],
          text,
          tokens: lexer.inlineTokens(text),
        }
      },
    },
  })
}
export const writingMarks = [typography, inline('mark'), inline('sup'), inline('sub'), inline('ink')]

export type Hit = { from: number; to: number }
export function findText(content: Editor | string, query: string, matchCase: boolean) {
  const hits: Hit[] = []
  if (!query) return hits
  const pattern = new RegExp(query.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'), matchCase ? 'gu' : 'giu')
  function scan(text: string, offset: number) {
    for (const m of text.matchAll(pattern)) {
      const from = offset + m.index!
      hits.push({ from, to: from + m[0].length })
    }
  }
  if (typeof content === 'string') scan(content, 0)
  else
    content.state.doc.descendants((node, pos) => {
      if (!node.isTextblock) return
      // Marks can split a word across text nodes. Breaks and images are separate boundaries.
      let start = 0,
        text = ''
      node.forEach((child, offset) => {
        if (child.isText) {
          if (!text) start = pos + 1 + offset
          text += child.text
        } else if (text) {
          scan(text, start)
          text = ''
        }
      })
      if (text) scan(text, start)
      return false
    })
  return hits
}

export function replaceHits(editor: Editor, hits: Hit[], value: string) {
  if (!hits.length) return
  const tr = editor.state.tr
  for (const { from, to } of hits.slice().reverse()) {
    if (value) tr.replaceWith(from, to, editor.schema.text(value, tr.doc.resolve(from).nodeAfter?.marks))
    else tr.delete(from, to)
  }
  editor.view.dispatch(tr.scrollIntoView())
}

// Paragraphs split on a blank line. A fenced block stays intact, including blank lines inside it.
export function markdownBlocks(source: string) {
  const blocks: { start: number; end: number }[] = []
  let i = 0
  let fence = ''
  while (i < source.length) {
    if (!fence && source[i] === '\n') {
      i++
      continue
    }
    const start = i
    while (i < source.length) {
      const lineEnd = source.indexOf('\n', i)
      const end = lineEnd < 0 ? source.length : lineEnd
      const line = source.slice(i, end)
      const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
      if (fence) {
        i = lineEnd < 0 ? source.length : lineEnd + 1
        if (marker && line.trim() === marker && marker.startsWith(fence[0])) {
          fence = ''
          break
        }
        continue
      }
      if (marker) {
        fence = marker
        i = lineEnd < 0 ? source.length : lineEnd + 1
        continue
      }
      if (!line.trim()) break
      i = lineEnd < 0 ? source.length : lineEnd + 1
    }
    if (i > start) blocks.push({ start, end: i })
    if (fence) break
  }
  return blocks
}

// Every newline is its own line, including the empty line after a trailing newline.
export function sourceLines(source: string) {
  const lines: { start: number; end: number }[] = []
  let i = 0
  for (;;) {
    const nl = source.indexOf('\n', i)
    if (nl < 0) {
      lines.push({ start: i, end: source.length })
      return lines
    }
    lines.push({ start: i, end: nl })
    i = nl + 1
  }
}

// A finished Markdown line can render while the caret is still on that line.
// Empty marker lines remain source-editable so users can complete a heading or
// list item without the cursor jumping into a rendered block. Fenced blocks are
// kept source-editable as one unit by liveCaret above.
export function livePreviewLine(text: string) {
  if (!text || text.includes('\n') || !text.trim()) return false
  if (/^\s{0,3}(?:#{1,6}[ \t]*|[-*+][ \t]*|\d+\.[ \t]*|>[ \t]*)$/.test(text)) return false
  if (/^\s*(?:```|~~~)/.test(text)) return false
  // Keep unfinished inline syntax editable. Once a delimiter is closed, the
  // same line can be rendered immediately instead of waiting for a paragraph break.
  if ((text.match(/\*\*/g)?.length || 0) % 2 || (text.match(/__/g)?.length || 0) % 2)
    return false
  const ticks = text.replace(/```/g, '').match(/`/g)?.length || 0
  if ((text.match(/~~/g)?.length || 0) % 2 || ticks % 2) return false
  if (/!?\[[^\]]*$/.test(text) || /\]\([^)]*$/.test(text) || /<[^>]*$/.test(text)) return false
  return true
}

// Source lines touched by the selection stay editable. Everything outside can render.
export function editSpan(source: string, anchor: number, focus: number) {
  const from = Math.max(0, Math.min(anchor, focus, source.length))
  const to = Math.min(source.length, Math.max(anchor, focus))
  return {
    start: liveCaret(source, from).start,
    end: Math.max(liveCaret(source, from).start, liveCaret(source, to).end),
  }
}

// The line that holds the caret stays editable. A newline puts the finished line into the rendered note.
export function liveCaret(source: string, caret: number) {
  const at = Math.max(0, Math.min(caret, source.length))
  let fence = ''
  let fenceStart = 0
  let i = 0
  while (i <= source.length) {
    const nl = source.indexOf('\n', i)
    const end = nl < 0 ? source.length : nl
    const line = source.slice(i, end)
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
    if (fence) {
      if (marker && line.trim() === marker && marker.startsWith(fence[0])) fence = ''
    } else if (marker) {
      fence = marker
      fenceStart = i
    }
    const onLine = nl < 0 ? at >= i && at <= end : at >= i && at <= end
    if (onLine) {
      if (fence) return { start: fenceStart, end: source.length }
      return { start: i, end }
    }
    if (nl < 0) return { start: source.length, end: source.length }
    i = end + 1
  }
  return { start: source.length, end: source.length }
}

export function headings(text: string) {
  const outline: RegExpMatchArray[] = []
  let fence = ''
  for (const line of text.matchAll(/^.*$/gm)) {
    const marker = line[0].match(/^\s{0,3}(\x60{3,}|~{3,})/)?.[1]
    if (fence) {
      if (marker?.startsWith(fence) && line[0].trim() === marker) fence = ''
    } else if (marker) fence = marker
    else {
      const h = /^ {0,3}(#{1,6})[ \t]+(.+)/.exec(line[0])
      if (h) {
        h.index = line.index!
        outline.push(h)
      }
    }
  }
  return outline
}

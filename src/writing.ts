import { Mark, type Editor } from '@tiptap/core'
import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { typography, spanEnd, readFont, readLayout } from './typesetting.ts'
import { mathMarkup } from './formula.ts'
import { prepareNoteHtmlSource } from './editor/noteMarkup.ts'

export const inks = {
  ocean: '#1265ae',
  leaf: '#09785d',
  plum: '#8052ae',
  rose: '#bc374e',
  amber: '#a5550d',
}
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

// Only explicit, round-trippable markup can stay in the ordinary editor unchanged.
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
        if (!(key === 'font' ? readFont(value) : key === 'layout' ? readLayout(value) : inkColor(value))) invalid = true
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
      return color
        ? {
            ink: {
              default: 'ocean',
              parseHTML: (el) => el.getAttribute('data-ink'),
            },
          }
        : {}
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
        const end = color ? spanEnd(src, match[0].length) : src.toLowerCase().indexOf('</' + tag + '>', match[0].length)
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

const keptTag = /^(?:mark|u|sup|sub|br)$/i
const keptSpan = /^<\/?span\b[^>]*\bdata-(?:math|ink|font|layout)=|^<\/span>$/i

function protectFences(source: string) {
  const fences: string[] = []
  const text = source.replace(
    /(^|\n)((?:```|~~~)[^\n]*\n[\s\S]*?(?:\n(?:```|~~~)[ \t]*(?=\n|$)|$))/g,
    (_all, lead, block) => {
      fences.push(block.replace(/^((?:```|~~~))(?:mermaid|math)\b/, '$1'))
      return lead + '\u0000FENCE' + (fences.length - 1) + '\u0000'
    },
  )
  return { text, fences }
}

function restoreFences(source: string, fences: string[]) {
  return source.replace(/\u0000FENCE(\d+)\u0000/g, (_, index) => fences[Number(index)] || '')
}

// Convert leftover source syntax into markup the ordinary editor can keep.
export function readyRich(source: string) {
  const { text, fences } = protectFences(source.replace(/\r\n/g, '\n'))
  let next = text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => mathMarkup(String(tex).trim(), 'block'))
    .replace(/<!--([\s\S]*?)-->/g, (_, note) => String(note).trim())
    .replace(/^\s*:::\w*[^\n]*$/gm, '')
    .replace(/\[\^([^\]]+)\]/g, '[$1]')
    .replace(/<\/?([a-z][\w:-]*)\b[^>]*>/gi, (tag, name) => {
      if (keptTag.test(name)) return tag
      if (!keptSpan.test(tag) || tag.startsWith('</')) return keptSpan.test(tag) ? tag : ''
      const font = /data-font="([^"]*)"/.exec(tag)?.[1]
      const layout = /data-layout="([^"]*)"/.exec(tag)?.[1]
      const ink = /data-ink="([^"]*)"/.exec(tag)?.[1]
      const math = /data-math="([^"]*)"/.exec(tag)?.[1]
      if (font) return readFont(font) ? tag : ''
      if (layout) return readLayout(layout) ? tag : ''
      if (ink) return inkColor(ink) ? tag : ''
      if (math) return math === 'inline' || math === 'block' ? tag : ''
      return ''
    })
  return restoreFences(next, fences)
}

export function openBody(source: string) {
  return unsupported(source) ? readyRich(source) : source
}

export function looksLikeMarkdown(text: string) {
  const sample = text.trim()
  if (!sample || sample.length > 200000) return false
  return (
    /^(?:#{1,6}[ \t]|[-*+][ \t]|\d+\.[ \t]|>[ \t]|```|~~~|\|.+\||> \[!)/m.test(sample) ||
    /(?:\*\*[^*]+\*\*|~~[^~]+~~|`[^`]+`|\[[^\]]+\]\([^)]+\)|!\[[^\]]*\]\([^)]+\)|\[\[[^\]\n]+\]\])/.test(sample)
  )
}

export function richHtml(source: string) {
  const html = marked.parse(prepareNoteHtmlSource(readyRich(source)), {
    async: false,
    gfm: true,
    breaks: true,
  }) as string
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      'p',
      'br',
      'hr',
      'pre',
      'code',
      'em',
      'u',
      'mark',
      'span',
      'sup',
      'sub',
      'strong',
      'del',
      'blockquote',
      'aside',
      'a',
      'img',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ol',
      'ul',
      'li',
      'input',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ],
    ALLOWED_ATTR: [
      'href',
      'src',
      'title',
      'alt',
      'type',
      'checked',
      'disabled',
      'start',
      'align',
      'data-ink',
      'data-font',
      'data-layout',
      'data-math',
      'data-callout',
      'data-note',
      'class',
    ],
  })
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

import { Mark, type Editor } from '@tiptap/core'
import { typography, spanEnd, readFont, readLayout } from './typesetting.ts'

export const inks = { ocean: '#1265ae', leaf: '#09785d', plum: '#8052ae', rose: '#bc374e', amber: '#a5550d' }
export type Ink = keyof typeof inks

// Only explicit, round-trippable markup can enter rich mode. Preserve unfamiliar Markdown in source mode.
export function unsupported(s: string) {
  let spans = 0,
    invalid = false
  const rest = s
    .replace(/<\/?(?:mark|u|sup|sub)>|<br\s*\/?>/gi, '')
    .replace(/<span data-(ink|font|layout)="([a-z0-9-]+)">|<\/span>/g, (tag, key, value) => {
      if (!key) {
        if (--spans < 0) invalid = true
      } else {
        if (
          !(key === 'font'
            ? readFont(value)
            : key === 'layout'
              ? readLayout(value)
              : Object.hasOwn(inks, value))
        )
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
  const open = color ? /^<span data-ink="(ocean|leaf|plum|rose|amber)">/ : new RegExp('^<' + tag + '>', 'i')
  return Mark.create({
    name,
    excludes: name === 'sup' || name === 'sub' ? 'sup sub' : name,
    addAttributes() {
      return color ? { ink: { default: 'ocean', parseHTML: (el) => el.getAttribute('data-ink') } } : {}
    },
    parseHTML() {
      return color ? Object.keys(inks).map((c) => ({ tag: 'span[data-ink="' + c + '"]' })) : [{ tag }]
    },
    renderHTML({ mark }) {
      return color ? ['span', { 'data-ink': mark.attrs.ink }, 0] : [tag, 0]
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

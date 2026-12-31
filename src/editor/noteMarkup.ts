import { marked } from 'marked'
import { matchCalloutBlock, readCalloutKind } from './callout.ts'
import { wikiLinksToHtml, type NoteRef } from './wikiLink.ts'

function protectFences(source: string) {
  const fences: string[] = []
  const text = source.replace(
    /(^|\n)((?:```|~~~)[^\n]*\n[\s\S]*?(?:\n(?:```|~~~)[ \t]*(?=\n|$)|$))/g,
    (_all, lead, block) => {
      fences.push(block)
      return lead + '\u0000FENCE' + (fences.length - 1) + '\u0000'
    },
  )
  return { text, fences }
}

function restoreFences(source: string, fences: string[]) {
  return source.replace(/\u0000FENCE(\d+)\u0000/g, (_, index) => fences[Number(index)] || '')
}

export function expandCalloutMarkdown(source: string) {
  const { text, fences } = protectFences(source.replace(/\r\n/g, '\n'))
  const lines = text.split('\n')
  const out: string[] = []
  for (let i = 0; i < lines.length; ) {
    const slice = lines.slice(i).join('\n')
    const block = matchCalloutBlock(slice)
    if (!block) {
      out.push(lines[i])
      i++
      continue
    }
    const inner = marked.parse(block.body || block.title || '', { async: false, gfm: true, breaks: true }) as string
    out.push('<aside data-callout="' + block.kind + '">\n' + inner + '\n</aside>')
    i += block.raw.split('\n').length
  }
  return restoreFences(out.join('\n'), fences)
}

export function prepareNoteHtmlSource(body: string, notes: NoteRef[] = []) {
  return wikiLinksToHtml(expandCalloutMarkdown(body), notes)
}

export function decorateNoteDom(root: HTMLElement) {
  root.querySelectorAll('blockquote').forEach((quote) => {
    const first = quote.querySelector('p')
    const text = first?.textContent || ''
    const match = /^\[!([^\]]+)\]\s*/.exec(text)
    if (!match || !first) return
    const kind = readCalloutKind(match[1])
    const aside = document.createElement('aside')
    aside.dataset.callout = kind
    aside.className = 'callout callout-' + kind
    first.textContent = text.slice(match[0].length)
    if (!first.textContent) first.remove()
    while (quote.firstChild) aside.appendChild(quote.firstChild)
    quote.replaceWith(aside)
  })
}

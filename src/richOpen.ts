import { readFont, readLayout } from './layoutTokens.ts'
import { mathMarkup } from './formulaMarkup.ts'
import { inkColor } from './ink.ts'

export function unsupported(s: string) {
  let spans = 0,
    invalid = false
  const rest = s
    .replace(/<!--\s*cn:[\w-]{1,90}\s*-->/gi, '')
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

export function readyRich(source: string) {
  const { text, fences } = protectFences(source.replace(/\r\n/g, '\n'))
  let next = text
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, tex) => mathMarkup(String(tex).trim(), 'block'))
    .replace(/<!--([\s\S]*?)-->/g, (_, note) => {
      const text = String(note).trim()
      return /^cn:[\w-]{1,90}$/.test(text) ? '<!--' + text + '-->' : text
    })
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

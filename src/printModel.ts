import { readFont, readLayout, type Face, type Layout } from './typesetting.ts'
import { inkColor } from './writing.ts'

export type Picture = { src: string; alt: string; width: number; height: number; type: 'png' | 'jpg' }
export type Run = {
  text: string
  face?: Face
  size?: number
  bold?: boolean
  italic?: boolean
  strike?: boolean
  underline?: boolean
  highlight?: boolean
  script?: 'sup' | 'sub'
  color?: string
  code?: boolean
  href?: string
  image?: Picture
}
export type Block = {
  runs: Run[]
  layout?: Layout
  heading?: number
  indent?: number
  quote?: boolean
  code?: boolean
  rule?: boolean
  table?: Run[][][]
}
export const bytes = (url: string) =>
  Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (c) => c.charCodeAt(0))

// WebP is the normal capture format but many Word and EPUB readers only support PNG/JPEG.
export async function preparePictures(root: HTMLElement) {
  const images = new Map<string, Picture>()
  for (const img of root.querySelectorAll('img')) {
    const key = img.dataset.attachment!
    if (images.has(key)) continue
    const source = new Image()
    source.src = img.src
    try {
      await source.decode()
    } catch {
      throw Error('无法读取图片「' + (img.alt || key) + '」，可导出 Markdown 保留原图')
    }
    let src = source.src
    const width = source.naturalWidth,
      height = source.naturalHeight
    if (!width || !height || width * height > 24000000) throw Error('图片尺寸无效或过大，请先缩小尺寸')
    if (src.startsWith('data:image/webp;')) {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw Error('图片转换失败，请重试')
      ctx.drawImage(source, 0, 0)
      src = canvas.toDataURL('image/png')
      canvas.width = canvas.height = 0
      if (!src.startsWith('data:image/png;')) throw Error('图片转换失败，请重试')
    }
    images.set(key, {
      src,
      width,
      height,
      alt: img.alt,
      type: src.startsWith('data:image/jpeg;') ? 'jpg' : 'png',
    })
  }
  return images
}

// Flatten inline marks once so that TXT, Word, Excel and PDF use identical reading order.
export function documentBlocks(root: HTMLElement, pictures = new Map<string, Picture>()) {
  const result: Block[] = []
  function inline(node: Node, style: Omit<Run, 'text'> = {}): Run[] {
    if (node.nodeType === 3) return [{ ...style, text: node.textContent || '' }]
    if (node.nodeType !== 1) return []
    const el = node as HTMLElement
    const next = { ...style }
    switch (el.tagName) {
      case 'BR':
        return [{ text: '\n' }]
      case 'IMG':
        return [
          {
            text: '[图片：' + (el.getAttribute('alt') || '插图') + ']',
            image: pictures.get(el.dataset.attachment!),
          },
        ]
      case 'INPUT':
        return [{ text: (el as HTMLInputElement).checked ? '[x] ' : '[ ] ' }]
      case 'STRONG':
        next.bold = true
        break
      case 'EM':
        next.italic = true
        break
      case 'DEL':
        next.strike = true
        break
      case 'U':
        next.underline = true
        break
      case 'MARK':
        next.highlight = true
        break
      case 'SUP':
        next.script = 'sup'
        break
      case 'SUB':
        next.script = 'sub'
        break
      case 'CODE':
        next.code = true
        break
      case 'SPAN':
        if (el.dataset.font) Object.assign(next, readFont(el.dataset.font))
        if (el.dataset.ink) {
          const color = inkColor(el.dataset.ink)
          if (color) next.color = color
        }
        break
      case 'A':
        next.href = el.getAttribute('href') || undefined
        break
    }
    return Array.from(el.childNodes).flatMap((n) => inline(n, next))
  }

  function blocks(el: HTMLElement, indent = 0, quote = false, prefix = '') {
    let runs: Run[] = []
    const flush = () => {
      if (!runs.length) return
      if (prefix) runs.unshift({ text: prefix })
      result.push({ runs, indent, quote })
      prefix = ''
      runs = []
    }
    for (const node of el.childNodes) {
      const child = node as HTMLElement
      const tag = child.tagName
      if (!tag && !node.textContent?.trim() && !runs.length) continue
      if (tag === 'UL' || tag === 'OL') {
        flush()
        let i = (child as HTMLOListElement).start || 1
        for (const li of child.children) {
          const marker =
            tag === 'OL' ? i++ + '. ' : li.querySelector(':scope > input,:scope > p > input') ? '' : '• '
          blocks(li as HTMLElement, indent + 1, quote, marker)
        }
      } else if (tag === 'BLOCKQUOTE' || (tag === 'ASIDE' && child.dataset.callout)) {
        flush()
        blocks(child, indent, true)
      } else if (tag === 'HR') {
        flush()
        result.push({ runs: [], rule: true })
      } else if (tag === 'TABLE') {
        flush()
        const table = Array.from((child as HTMLTableElement).rows, (r) =>
          Array.from(r.cells, (c) => inline(c)),
        )
        if (table.length && table[0].length) result.push({ runs: [], table })
      } else if (/^H[1-6]$/.test(tag) || tag === 'P' || tag === 'PRE') {
        flush()
        const content = inline(child)
        if (prefix) content.unshift({ text: prefix })
        prefix = ''
        result.push({
          runs: content,
          layout: readLayout(child.dataset.layout),
          heading: tag.startsWith('H') ? Number(tag[1]) : undefined,
          code: tag === 'PRE',
          quote,
          indent,
        })
      } else runs.push(...inline(node))
    }
    flush()
  }
  blocks(root)
  return result
}
export const plainRuns = (runs: Run[]) => runs.map((r) => r.text).join('')
export function plainDocument(blocks: Block[]) {
  return blocks
    .map((b) =>
      b.rule
        ? '────────'
        : b.table
          ? b.table.map((row) => row.map(plainRuns).join('\t')).join('\n')
          : '  '.repeat(Math.max(0, (b.indent || 0) - 1)) +
            (b.quote ? '> ' : '') +
            plainRuns(b.runs).trimEnd(),
    )
    .join('\n\n')
}

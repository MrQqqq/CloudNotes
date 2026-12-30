import pdf from 'pdfmake/build/pdfmake.js'
import type { Content, Style, ContentText } from 'pdfmake/interfaces'
import type { Block, Run } from './printModel.ts'

import { fontBase64, type PdfFont } from './pdfFonts.ts'
let coverage: Map<number, string> | undefined
function setup(fonts: PdfFont[]) {
  if (coverage) return coverage
  const map = new Map<number, string>()
  pdf.setUrlAccessPolicy(() => false)
  for (const { name, normal, bold, css } of fonts) {
    const regular = name + '.ttf',
      strong = bold ? name + 'Bold.ttf' : regular
    pdf.addVirtualFileSystem({
      [regular]: fontBase64(normal),
      ...(bold ? { [strong]: fontBase64(bold) } : {}),
    })
    pdf.addFonts({ [name]: { normal: regular, bold: strong, italics: regular, bolditalics: strong } })
    for (const m of css.matchAll(/U\+([\dA-F]+)(?:-([\dA-F]+))?/gi)) {
      const end = parseInt(m[2] || m[1], 16)
      for (let n = parseInt(m[1], 16); n <= end; n++) if (!map.has(n)) map.set(n, name)
    }
  }
  coverage = map
  return map
}

export async function pdfFile(blocks: Block[], title: string, fonts: PdfFont[]) {
  const charset = setup(fonts)
  const unsupported = new Set<string>()
  function line(run: Run): ContentText[] {
    const style: Style = {
      ...(run.size ? { fontSize: run.size * 0.75 } : {}),
      ...(run.bold ? { bold: true } : {}),
      ...(run.italic ? { italics: true } : {}),
      decoration: [
        ...(run.strike ? ['lineThrough' as const] : []),
        ...(run.underline || run.href ? ['underline' as const] : []),
      ],
      ...(run.color || run.href ? { color: run.color || '#006D76' } : {}),
      ...(run.highlight || run.code ? { background: run.highlight ? '#FFEE9B' : '#EDF3F6' } : {}),
      ...(run.script ? { [run.script]: true } : {}),
    }
    const parts: ContentText[] = []
    let previous = '',
      text = ''
    const flush = () => {
      if (text) parts.push({ text, font: previous, ...style, ...(run.href ? { link: run.href } : {}) })
    }
    for (const ch of run.text.replaceAll('\t', '    ').replace(/[\u200b\ufe0e\ufe0f]/g, '')) {
      let font = charset.get(ch.codePointAt(0)!)
      if (!font) {
        font = 'Latin'
        if (!/\s/.test(ch)) unsupported.add(ch)
      }
      if (font !== previous) {
        flush()
        text = ''
        previous = font
      }
      text += ch
    }
    flush()
    return parts
  }

  const images: Record<string, string> = {}
  const ids = new Map<string, string>()
  function rich(runs: Run[], width: number): Content[] {
    const stack: Content[] = []
    let text: ContentText[] = []
    function flush() {
      if (text.length) stack.push({ text })
      text = []
    }
    for (const run of runs) {
      if (!run.image) {
        text.push(...line(run))
        continue
      }
      flush()
      const { src, width: w, height: h } = run.image
      const id = ids.get(src) || 'img' + ids.size
      ids.set(src, id)
      images[id] = src
      stack.push({ image: id, fit: [Math.min(width, w * 0.75), Math.min(680, h * 0.75)], margin: [0, 6] })
    }
    flush()
    return stack.length ? stack : [{ text: ' ' }]
  }
  function render(b: Block): Content {
    if (b.rule)
      return {
        canvas: [{ type: 'line', x1: 0, x2: 490, y1: 0, y2: 0, lineWidth: 1, lineColor: '#91BDBF' }],
        margin: [0, 9],
      }
    if (b.table) {
      const columns = b.table.reduce((n, row) => Math.max(n, row.length), 1)
      const body = b.table.map((row, i) =>
        Array.from({ length: columns }, (_, j) => ({
          stack: rich(row[j] || [], Math.max(8, 490 / columns - 10)),
          bold: i === 0,
          fillColor: i === 0 ? '#DCF2F1' : undefined,
          margin: [1, 3] as [number, number],
        })),
      )
      return {
        table: { headerRows: 1, widths: Array(columns).fill('*'), body },
        fontSize: 10,
        layout: 'lightHorizontalLines',
        margin: [0, 5, 0, 12],
      }
    }
    const left = (b.layout?.indent || 0) * 23 + (b.indent || 0) * 16 + (b.quote ? 14 : 0)
    return {
      stack: rich(b.runs, 490 - left),
      alignment: b.layout?.align || 'left',
      lineHeight: b.layout?.spacing ? b.layout.spacing / 10 : 1.35,
      fontSize: b.heading ? [21, 17, 15, 14, 13, 12][b.heading - 1] : b.code ? 10 : 11.5,
      color: b.quote ? '#397274' : b.heading ? '#123D49' : '#203745',
      bold: !!b.heading,
      margin: [left, b.heading ? 10 : 0, 0, 8],
    }
  }
  const content = blocks.map(render)
  if (
    unsupported.size &&
    !globalThis.confirm?.(
      '以下字符在内置 PDF 字体中可能显示为方框：' +
        Array.from(unsupported).slice(0, 12).join('') +
        '。仍要导出吗？也可选择 Word 或 HTML。',
    )
  )
    throw Error('已取消 PDF 导出，原文未修改。')
  return pdf
    .createPdf({
      info: { title, creator: 'CloudNotes' },
      pageSize: 'A4',
      pageMargins: [50, 50, 50, 54],
      defaultStyle: { font: 'Latin', lineHeight: 1.35, wordBreak: 'break-all' },
      footer: (page, count) => ({
        text: page + ' / ' + count,
        alignment: 'center',
        fontSize: 9,
        color: '#526C76',
      }),
      content: content.length ? content : [' '],
      images,
    })
    .getBlob()
}

import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  ExternalHyperlink,
  HeadingLevel,
  Table,
  TableRow,
  TableCell,
  ImageRun,
  WidthType,
  BorderStyle,
  type ParagraphChild,
} from 'docx'
import { faces } from './typesetting.ts'
import { bytes, type Block, type Run } from './printModel.ts'

const levels = [
  HeadingLevel.HEADING_1,
  HeadingLevel.HEADING_2,
  HeadingLevel.HEADING_3,
  HeadingLevel.HEADING_4,
  HeadingLevel.HEADING_5,
  HeadingLevel.HEADING_6,
]

function children(runs: Run[], size: number, bold: boolean, width: number): ParagraphChild[] {
  const list: ParagraphChild[] = []
  for (const r of runs) {
    if (r.image) {
      const img = r.image
      const scale = Math.min(1, width / img.width, 800 / img.height)
      list.push(
        new ImageRun({
          data: bytes(img.src),
          type: img.type,
          transformation: {
            width: Math.max(1, Math.round(img.width * scale)),
            height: Math.max(1, Math.round(img.height * scale)),
          },
          altText: { title: img.alt, description: img.alt, name: img.alt || '插图' },
        }),
      )
      continue
    }
    for (const [i, line] of r.text.split('\n').entries()) {
      const run = new TextRun({
        text: line.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, ''),
        break: i ? 1 : undefined,
        font: {
          ascii:
            r.code || r.face === 'mono' ? 'Consolas' : r.face === 'serif' ? 'Times New Roman' : 'Calibri',
          eastAsia: faces[r.face || 'auto'].word || 'Microsoft YaHei',
        },
        size: r.size ? Math.round(r.size * 1.5) : size,
        bold: r.bold || bold,
        italics: r.italic,
        strike: r.strike,
        superScript: r.script === 'sup',
        subScript: r.script === 'sub',
        color: r.color?.slice(1) || (r.href ? '006D76' : bold ? '143D50' : '203845'),
        highlight: r.highlight ? 'yellow' : undefined,
        shading: r.code ? { fill: 'EFF4F7' } : undefined,
        underline: r.underline || r.href ? {} : undefined,
      })
      list.push(r.href ? new ExternalHyperlink({ children: [run], link: r.href }) : run)
    }
  }
  return list
}

export async function wordFile(blocks: Block[], title: string) {
  const content = blocks.map((b) => {
    if (b.table) {
      const columns = Math.max(1, ...b.table.map((row) => row.length))
      return new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        margins: { top: 85, bottom: 85, left: 110, right: 110 },
        rows: b.table.map(
          (row, i) =>
            new TableRow({
              tableHeader: i === 0,
              children: row.map(
                (cell) =>
                  new TableCell({
                    width: { size: 100 / columns, type: WidthType.PERCENTAGE },
                    shading: i ? undefined : { fill: 'DCF2F1' },
                    children: [new Paragraph({ children: children(cell, 21, !i, 545 / columns) })],
                  }),
              ),
            }),
        ),
      })
    }
    const border = { style: BorderStyle.SINGLE, size: 10, color: '54A19E', space: 8 }
    return new Paragraph({
      heading: b.heading ? levels[b.heading - 1] : undefined,
      keepNext: !!b.heading,
      alignment: b.layout?.align === 'justify' ? 'both' : b.layout?.align,
      indent: { left: (b.layout?.indent || 0) * 460 + (b.indent || 0) * 280 + (b.quote ? 200 : 0) },
      spacing: {
        before: b.heading ? 220 : 50,
        after: 135,
        line: b.layout?.spacing ? b.layout.spacing * 24 : 350,
      },
      border: b.rule ? { bottom: border } : b.quote ? { left: border } : undefined,
      shading: b.code ? { fill: 'EFF4F7' } : undefined,
      children: children(
        b.runs,
        b.heading ? [38, 32, 28, 26, 24, 23][b.heading - 1] : b.code ? 20 : 23,
        !!b.heading,
        570,
      ),
    })
  })
  const file = new Document({ creator: 'CloudNotes', title, sections: [{ children: content }] })
  return Packer.toBlob(file)
}

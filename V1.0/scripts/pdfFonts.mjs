import { readFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { decompress } from 'wawoff2'

// pdfkit subsets TrueType glyphs reliably. Passing WOFF2 through can leave an
// apparently searchable PDF with no visible glyphs in PDFium and other readers.
export async function compileFonts() {
  const dir = 'node_modules/@fontsource/noto-sans-sc/'
  const faces = []
  for (const [name, subset, bold] of [
    ['Latin', 'latin', true],
    ['Chinese', 'chinese-simplified', true],
    ['Extra', 'extra'],
    ['Extended', 'latin-ext'],
    ['Cyrillic', 'cyrillic'],
    ['Vietnamese', 'vietnamese'],
  ]) {
    async function encode(weight) {
      const data = await decompress(
        readFileSync(dir + 'files/noto-sans-sc-' + subset + '-' + weight + '-normal.woff2'),
      )
      if (Buffer.from(data).readUInt32BE(0) !== 0x10000)
        throw Error('Expected a TrueType font for PDF export')
      return deflateSync(data).toString('base64')
    }
    faces.push({
      name,
      normal: await encode(400),
      bold: bold ? await encode(700) : undefined,
      css: readFileSync(dir + subset + '-400.css', 'utf8'),
    })
  }
  return faces
}
export function pdfFontPlugin() {
  const id = 'virtual:cloudnotes-pdf-fonts'
  return {
    name: 'cloudnotes-pdf-fonts',
    resolveId(source = '') {
      if (source === id) return '\0' + id
    },
    async load(key = '') {
      if (key !== '\0' + id) return
      return 'export const pdfFonts=' + JSON.stringify(await compileFonts())
    },
  }
}

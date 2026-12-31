import { zipSync, strToU8 } from 'fflate'
import { documentBody, type DocumentSource } from './document.ts'
import { stripAnchors } from '../shared/model.mjs'
import { documentBlocks, plainDocument, bytes, preparePictures } from './printModel.ts'
import { htmlFile, epubFile, spreadsheet } from './portable.ts'

export const mime = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pdf: 'application/pdf',
  html: 'text/html',
  epub: 'application/epub+zip',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  md: 'text/markdown',
  txt: 'text/plain',
  zip: 'application/zip',
}
export type Format = Exclude<keyof typeof mime, 'zip'>
export function safeName(input: string) {
  let name = input
    .replace(/[\u0000-\u001f\u007f-\u009f\\/:*?"<>|\u202a-\u202e\u2066-\u2069]/g, '_')
    .trim()
    .replace(/^[. ]+|[. ]+$/g, '')
  if (/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) name = '_' + name
  return (
    name
      .slice(0, 100)
      .replace(/[\ud800-\udbff]$/, '')
      .trim() || 'CloudNotes'
  )
}

/** The editor stores rich documents as Markdown, so every normal document can
 * be exported through the same portable Markdown representation. */
export function markdownSource(doc: Pick<DocumentSource, 'title' | 'body'>, includeTitle: boolean) {
  const heading = includeTitle && doc.title.trim() ? doc.title.trim() : ''
  return (heading ? '# ' + heading.replace(/[\\\x60*_{}\[\]()<>#+.!|~]/g, '\\$&') + '\n\n' : '') + stripAnchors(doc.body)
}

export async function exportFile(doc: DocumentSource, format: Format, input: string, includeTitle: boolean) {
  const stem = safeName(input)
  const title = doc.title.trim() || stem
  const heading = includeTitle && doc.title.trim() ? doc.title.trim() : ''
  const root = documentBody(doc.body, doc.assets)
  function pack(ext: keyof typeof mime, data: BlobPart) {
    return { name: stem + '.' + ext, type: mime[ext], data }
  }
  if (format === 'md') {
    const text = markdownSource(doc, includeTitle)
    const files: Record<string, Uint8Array> = {}
    for (const img of root.querySelectorAll('img')) {
      const key = img.dataset.attachment!
      if (/^[\w-]+\.(webp|jpeg|png)$/.test(key)) files['assets/' + key] = bytes(doc.assets[key])
    }
    if (!Object.keys(files).length) return pack('md', text)
    files[stem + '.md'] = strToU8(text)
    return pack('zip', zipSync(files, { level: 1 }) as BlobPart)
  }
  if (heading) {
    const h = document.createElement('h1')
    h.textContent = heading
    root.prepend(h)
  }
  if (format === 'html') return pack('html', htmlFile(root, title))
  if (format === 'txt') return pack('txt', '\ufeff' + plainDocument(documentBlocks(root)))
  if (format === 'xlsx') return pack('xlsx', spreadsheet(documentBlocks(root)) as BlobPart)
  const pictures = await preparePictures(root)
  if (format === 'epub') return pack('epub', epubFile(root, title, pictures) as BlobPart)
  const blocks = documentBlocks(root, pictures)
  if (format === 'docx') {
    const { wordFile } = await import('./wordExport.ts')
    return pack('docx', await wordFile(blocks, title))
  }
  const [{ pdfFile }, { pdfFonts }] = await Promise.all([
    import('./pdfExport.ts'),
    import('virtual:cloudnotes-pdf-fonts'),
  ])
  return pack('pdf', await pdfFile(blocks, title, pdfFonts))
}

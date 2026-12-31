import type { Chapter, Novel } from './bookFormat.ts'
import { addChapter } from '../shared/textBook.mjs'

// The bundled, workerless PDF.js build also runs inside the offline native webviews.
// Extract text only. Page numbers stay searchable in the chapter list.
export async function parsePdf(bytes: Uint8Array, name: string): Promise<Novel> {
  if (!new TextDecoder().decode(bytes.subarray(0, 1024)).includes('%PDF-')) throw Error('不是有效的 PDF 文件')
  const { getDocument } = await import('unpdf/pdfjs')
  const task = getDocument({
    data: bytes,
    disableFontFace: true,
    useWasm: false,
    useWorkerFetch: false,
    enableXfa: false,
    verbosity: 0,
  })
  const chapters: Chapter[] = []
  try {
    const pdf = await task.promise
    if (pdf.numPages > 10000) throw Error('PDF 页数过多，请分册导入')
    const details = await pdf.getMetadata().catch(() => null)
    const info = details?.info as { Title?: unknown; Author?: unknown } | undefined
    const title = typeof info?.Title === 'string' ? info.Title.trim() : ''
    const author = typeof info?.Author === 'string' ? info.Author.trim() : ''
    let total = 0
    for (let i = 1; i <= pdf.numPages; i++) {
      if (i % 8 === 0) await new Promise((done) => setTimeout(done, 0))
      const page = await pdf.getPage(i)
      try {
        const { items } = await page.getTextContent()
        const strings: string[] = []
        for (const part of items) {
          if (!('str' in part)) continue
          total += part.str.length + 1
          if (total > 200 * 1024 * 1024) throw Error('PDF 正文过大，请分册导入')
          strings.push(part.str)
          if (part.hasEOL) strings.push('\n')
        }
        const text = strings.join('').replace(/\0/g, '').trim()
        if (text) addChapter(chapters, '第 ' + i + ' 页', text)
      } finally {
        page.cleanup()
      }
    }
    if (!chapters.length) throw Error('PDF 没有可提取的文字。扫描版或图片版请先进行 OCR 文字识别')
    return { title: (title || name).slice(0, 240), author: author.slice(0, 160), kind: 'PDF', chapters }
  } catch (e) {
    if ((e as Error).name === 'PasswordException') throw Error('PDF 受密码保护，请导入未加密的版本')
    throw e
  } finally {
    await task.destroy()
  }
}

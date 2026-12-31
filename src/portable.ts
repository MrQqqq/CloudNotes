import { zipSync, strToU8, type Zippable } from 'fflate'
import { bytes, plainRuns, type Block, type Picture } from './printModel.ts'
import { inks } from './writing.ts'

const xml = '<?xml version="1.0" encoding="UTF-8"?>'
const escape = (s: string) =>
  s
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const css =
  'body{margin:2em auto;max-width:46em;padding:0 1em;font:1.05em/1.85 sans-serif;overflow-wrap:anywhere}h1,h2,h3,h4{line-height:1.4}img{max-width:100%;height:auto}pre{white-space:pre-wrap;padding:1em;background:#eef4f6;color:#162f40}table{border-collapse:collapse;width:100%}td,th{border:1px solid #bdcdd1;padding:.45em;text-align:left}th{background:#e9f5f4;color:#123d46}blockquote{border-left:.24em solid #25838a;padding-left:1em;margin-left:0}aside[data-callout]{margin:1em 0;padding:.7em 1em;border-radius:10px;background:#f4f7f8}aside[data-callout=info]{border-left:.28em solid #2b7bb9}aside[data-callout=tip]{border-left:.28em solid #1f8a62}aside[data-callout=warning]{border-left:.28em solid #c4841d}aside[data-callout=danger]{border-left:.28em solid #c4454d}a{color:#076877}a.wiki-link{border-bottom:1px dashed #076877;text-decoration:none}mark{background:#ffec98;color:#362700}' +
  Object.entries(inks)
    .map(([key, color]) => '[data-ink="' + key + '"]{color:' + color + '}')
    .join('')

export function htmlFile(root: HTMLElement, title: string) {
  for (const img of root.querySelectorAll('img')) delete img.dataset.attachment
  return (
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; img-src data:; style-src &#39;unsafe-inline&#39;; base-uri &#39;none&#39;; form-action &#39;none&#39;"><title>' +
    escape(title) +
    '</title><style>' +
    css +
    '</style></head><body>' +
    root.innerHTML +
    '</body></html>'
  )
}

export function epubFile(root: HTMLElement, title: string, images: Map<string, Picture>) {
  const mime = 'application/epub+zip'
  const files: Zippable = {
    mimetype: [strToU8(mime), { level: 0 }],
    'META-INF/container.xml': strToU8(
      xml +
        '<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    ),
  }
  let manifest = ''
  const paths = new Map<string, string>()
  for (const [key, image] of images) {
    const id = 'pic' + paths.size,
      path = 'images/' + id + '.' + image.type
    paths.set(key, path)
    files[path] = bytes(image.src)
    manifest +=
      '<item id="' +
      id +
      '" href="' +
      path +
      '" media-type="image/' +
      (image.type === 'jpg' ? 'jpeg' : 'png') +
      '"/>'
  }
  for (const img of root.querySelectorAll('img')) {
    img.setAttribute('src', paths.get(img.dataset.attachment!)!)
    if (!img.hasAttribute('alt')) img.alt = ''
    delete img.dataset.attachment
  }
  root.querySelectorAll('input').forEach((input) => input.replaceWith(input.checked ? '[x] ' : '[ ] '))
  root.querySelectorAll('a').forEach((a) => {
    a.removeAttribute('target')
    a.removeAttribute('rel')
  })
  root.querySelectorAll('[align]').forEach((e) => e.removeAttribute('align'))
  const links = Array.from(root.querySelectorAll('h1,h2,h3,h4,h5,h6'), (h, i) => {
    h.id = 'section-' + i
    return '<li><a href="text.xhtml#' + h.id + '">' + escape(h.textContent || '章节 ' + (i + 1)) + '</a></li>'
  })
  const name = escape(title)
  const start =
    xml +
    '<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="zh-CN"><head><title>' +
    name +
    '</title><style>' +
    css +
    '</style></head><body>'
  const end = '</body></html>'
  files['nav.xhtml'] = strToU8(
    start +
      '<nav epub:type="toc"><h1>目录</h1><ol>' +
      (links.join('') || '<li><a href="text.xhtml">' + name + '</a></li>') +
      '</ol></nav>' +
      end,
  )
  files['text.xhtml'] = strToU8(
    start +
      new XMLSerializer()
        .serializeToString(root)
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '') +
      end,
  )
  const identifier =
    'cloudnotes-' +
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (x) => x.toString(16).padStart(2, '0')).join('')
  files['book.opf'] = strToU8(
    xml +
      '<package version="3.0" unique-identifier="book" xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="book">' +
      identifier +
      '</dc:identifier><dc:title>' +
      name +
      '</dc:title><dc:language>zh-CN</dc:language><meta property="dcterms:modified">' +
      new Date().toISOString().split('.')[0] +
      'Z</meta></metadata><manifest><item id="nav" properties="nav" href="nav.xhtml" media-type="application/xhtml+xml"/><item id="text" href="text.xhtml" media-type="application/xhtml+xml"/>' +
      manifest +
      '</manifest><spine><itemref idref="text"/></spine></package>',
  )
  return zipSync(files, { level: 5 })
}

function column(i: number): string {
  let s = ''
  for (i++; i; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s
  return s
}

// Inline strings preserve leading zeros, and prevent spreadsheet programs from evaluating formulas.
export function spreadsheet(blocks: Block[]) {
  const tables = blocks.flatMap((b) => (b.table ? [b.table] : []))
  if (!tables.length) throw Error('正文里还没有表格。插入表格后即可导出 Excel。')
  const files: Zippable = {}
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
  const relationships = (s: string) =>
    strToU8(
      xml +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        s +
        '</Relationships>',
    )
  let sheets = '',
    links = '',
    types = ''
  tables.forEach((table, index) => {
    const n = index + 1,
      path = 'worksheets/sheet' + n + '.xml'
    sheets += '<sheet name="表格 ' + n + '" sheetId="' + n + '" r:id="rId' + n + '"/>'
    links += '<Relationship Id="rId' + n + '" Type="' + rel + '/worksheet" Target="' + path + '"/>'
    types +=
      '<Override PartName="/xl/' +
      path +
      '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
    const rows = table
      .map(
        (row, i) =>
          '<row r="' +
          (i + 1) +
          '">' +
          row
            .map((runs, j) => {
              const value = plainRuns(runs)
              if (value.length > 32767 || j >= 16384)
                throw Error('表格超出 Excel 单元格字数或列数上限，请拆分后导出')
              return (
                '<c r="' +
                column(j) +
                (i + 1) +
                '" t="inlineStr"><is><t xml:space="preserve">' +
                escape(value.replace(/_x[\da-f]{4}_/gi, (s) => '_x005F_' + s.slice(1))) +
                '</t></is></c>'
              )
            })
            .join('') +
          '</row>',
      )
      .join('')
    files['xl/' + path] = strToU8(
      xml +
        '<worksheet xmlns="' +
        ns +
        '"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultColWidth="22" defaultRowHeight="20"/><sheetData>' +
        rows +
        '</sheetData></worksheet>',
    )
  })
  files['[Content_Types].xml'] = strToU8(
    xml +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      types +
      '</Types>',
  )
  files['_rels/.rels'] = relationships(
    '<Relationship Id="rId1" Type="' + rel + '/officeDocument" Target="xl/workbook.xml"/>',
  )
  files['xl/workbook.xml'] = strToU8(
    xml + '<workbook xmlns="' + ns + '" xmlns:r="' + rel + '"><sheets>' + sheets + '</sheets></workbook>',
  )
  files['xl/_rels/workbook.xml.rels'] = relationships(links)
  return zipSync(files)
}

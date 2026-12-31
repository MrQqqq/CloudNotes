import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { zipSync, strToU8 } from 'fflate'
import { readFileSync } from 'node:fs'
import { readBook, bookAccept, bookFileSupported } from '../src/bookFormat.ts'
import { launch } from './fixture.mjs'
import { formats } from '../shared/bookKinds.mjs'
globalThis.DOMParser = DOMParser

function binary(records, type = 'BOOKMOBI') {
  const db = Buffer.alloc(78 + 8 * records.length + 2)
  db.write(type, 60)
  db.writeUInt16BE(records.length, 76)
  let offset = db.length
  for (const [i, r] of records.entries()) {
    db.writeUInt32BE(offset, 78 + i * 8)
    offset += r.length
  }
  return Buffer.concat([db, ...records])
}
const source =
  '<html><head><title>首页</title><style>.red { color:red }</style></head><body lang="zh"><h1>第一章 海</h1><p>清晨出发。</p><mbp:pagebreak/><h2>第二章 岛</h2><p>归来。</p><script>ignored()</script></body></html>'
function kindle({
  body = Buffer.from(source),
  records = [body],
  compression = 1,
  encoding = 65001,
  lock = 0,
  flags = 0,
  version = 6,
} = {}) {
  const head = Buffer.alloc(448)
  head.writeUInt16BE(compression)
  head.writeUInt32BE(body.length, 4)
  head.writeUInt16BE(records.length, 8)
  head.writeUInt16BE(4096, 10)
  head.writeUInt16BE(lock, 12)
  head.write('MOBI', 16)
  head.writeUInt32BE(264, 20)
  head.writeUInt32BE(encoding, 28)
  head.writeUInt32BE(version, 36)
  head.writeUInt32BE(380, 84)
  head.writeUInt32BE(head.write('海上的风', 380), 88)
  head.writeUInt32BE(64, 128)
  head.writeUInt16BE(flags, 242)
  head.write('EXTH', 280)
  head.writeUInt32BE(26, 284)
  head.writeUInt32BE(1, 288)
  head.writeUInt32BE(100, 292)
  head.writeUInt32BE(14, 296)
  head.write('小山', 300)
  return [head, ...records]
}
const read = (data, filename) => readBook(new File([data], filename))

test('Android 文件提供方把 MOBI 标为通用二进制时仍会进入解析器', async () => {
  const data = binary(kindle())
  const file = new File([data], '小说.mobi', { type: 'application/octet-stream' })
  assert.equal(bookFileSupported(file), true)
  const book = await readBook(file)
  assert.equal(book.kind, 'MOBI')
  assert.equal(book.title, '海上的风')
  const providerName = new File([data], '传输文件', { type: 'application/octet-stream' })
  assert.equal(bookFileSupported(providerName), true)
  assert.equal((await readBook(providerName)).kind, 'MOBI')
  const unnamed = new File([data], '传输文件', { type: '' })
  assert.equal(bookFileSupported(unnamed), true)
  assert.equal((await readBook(unnamed)).kind, 'MOBI')
  const wildcard = new File([data], 'download', { type: '*/*' })
  assert.equal(bookFileSupported(wildcard), true)
  assert.equal((await readBook(wildcard)).kind, 'MOBI')
  assert.equal(bookFileSupported(new File([data], 'photo.jpg', { type: '' })), false)
  const reportedEmpty = new File([data], '大隋兴衰四十年（全4册）.mobi', { type: 'application/octet-stream' })
  Object.defineProperty(reportedEmpty, 'size', { value: 0 })
  assert.equal((await readBook(reportedEmpty)).kind, 'MOBI')
})

test('Android 选书允许任意文件，并由应用复制 content URI 后再解析', () => {
  const android = readFileSync('android/src/app/cloudnotes/personal/MainActivity.java', 'utf8')
  assert.match(android, /setAllowContentAccess\(true\)/)
  assert.match(android, /EXTRA_ALLOW_MULTIPLE/)
  assert.match(android, /getClipData\(\)/)
  assert.match(android, /FLAG_GRANT_READ_URI_PERMISSION/)
  assert.match(android, /ACTION_OPEN_DOCUMENT_TREE/)
  assert.match(android, /picked\/\[0-9\]/)
  assert.match(android, /connect-src 'self'/)
  assert.match(android, /font-src 'self'/)
  assert.match(android, /woff2/)
  assert.match(android, /setChrome/)
  assert.match(android, /setStatusBarColor/)
  assert.match(android, /setNavigationBarColor/)
  assert.match(android, /BOOKMOBI/)
  const books = readFileSync('src/books.tsx', 'utf8')
  assert.match(books, /Array\.from\(e\.target\.files \|\| \[\]\)/)
  assert.match(books, /readNativeBooks/)
  assert.match(books, /scanNativeFolder/)
  assert.doesNotMatch(books, /const files = e\.target\.files\s*\n\s*e\.target\.value = ''/)
})

test('MOBI 书名作者、页面分隔、UTF-8 跨记录与尾部索引，兼容 PRC 和无后缀文件', async () => {
  const raw = Buffer.from(source)
  const cut = raw.indexOf('晨') + 1
  const records = [raw.subarray(0, cut), raw.subarray(cut)].map((x) =>
    Buffer.concat([x, Buffer.from([0, 0x81])]),
  )
  const data = binary(kindle({ records, flags: 3 }))
  for (const file of ['小说.MOBI', '小说.prc', '传输文件']) {
    const b = await read(data, file)
    assert.equal(b.kind, 'MOBI')
    assert.equal(b.title, '海上的风')
    assert.equal(b.author, '小山')
    assert.deepEqual(b.chapters, [
      { title: '第一章 海', text: '清晨出发。' },
      { title: '第二章 岛', text: '归来。' },
    ])
  }
})
test('PalmDOC 压缩支持字面量、空格和重叠回溯，识别 AZW、PDB', async () => {
  const records = [Buffer.from([3, 97, 98, 99, 128, 27, 228])]
  const body = Buffer.from('abcabcabc d')
  const input = kindle({ body, compression: 2, records })
  const b = await read(binary(input), 'book.azw')
  assert.equal(b.kind, 'AZW')
  assert.equal(b.chapters[0].text, body.toString())
  const p = await read(binary([input[0].subarray(0, 16), ...records], 'TEXtREAd'), 'book.pdb')
  assert.equal(p.kind, 'PalmDOC')
  assert.equal(p.chapters[0].text, body.toString())
})
test('HUFF/CDIC 字典解压及循环引用保护', async () => {
  const body = Buffer.from('<p>清晨</p>')
  const parts = kindle({ body, compression: 17480, records: [Buffer.of(0)] })
  const h = Buffer.alloc(1304),
    d = Buffer.alloc(20 + body.length)
  parts[0].writeUInt32BE(2, 112)
  parts[0].writeUInt32BE(2, 116)
  h.write('HUFF')
  h.writeUInt32BE(24, 8)
  h.writeUInt32BE(1048, 12)
  h.writeUInt32BE(136, 24)
  d.write('CDIC')
  d.writeUInt32BE(16, 4)
  d.writeUInt32BE(1, 8)
  d.writeUInt32BE(1, 12)
  d.writeUInt16BE(2, 16)
  d.writeUInt16BE(32768 + body.length, 18)
  body.copy(d, 20)
  assert.equal((await read(binary([...parts, h, d]), '风.mobi')).chapters[0].text, '清晨')
  d.writeUInt16BE(1, 18)
  d[20] = 0
  await assert.rejects(read(binary([...parts, h, d]), '坏.mobi'), /结构/)
})
test('AZW3 提取第一条文本流，不读附带的样式信息', async () => {
  const body = Buffer.from(source + 'body{color:red}')
  const [header] = kindle({ body, version: 8 })
  const fdst = Buffer.alloc(28)
  header.writeUInt32BE(2, 192)
  fdst.write('FDST')
  fdst.writeUInt32BE(12, 4)
  fdst.writeUInt32BE(2, 8)
  fdst.writeUInt32BE(Buffer.byteLength(source), 16)
  const b = await read(binary([header, body, fdst]), '书.azw3')
  assert.equal(b.kind, 'AZW3')
  assert.equal(b.chapters.length, 2)
  assert.equal(b.chapters[1].text, '归来。')
})
test('拒绝有 DRM、损坏索引、不完整数据和伪装成 MOBI 的纯文本', async () => {
  await assert.rejects(read(binary(kindle({ lock: 2 })), 'a.azw3'), /加密/)
  const broken = binary(kindle())
  broken.writeUInt32BE(0xffffffff, 86)
  await assert.rejects(read(broken, 'a.mobi'), /结构/)
  await assert.rejects(read(binary(kindle()).subarray(0, 601), 'a.prc'), /结构/)
  await assert.rejects(read(source, 'a.mobi'), /结构/)
})
test('FB2 和 FB2.ZIP 提取元数据及正文，不包含图片和注释', async () => {
  const data = strToU8(
    '<FictionBook><description><title-info><author><first-name>Ann</first-name><last-name>Lee</last-name></author><book-title>归航</book-title></title-info></description><body><section><title><p>起航</p></title><p>蓝色的海。</p></section><section><title><p>终点</p></title><p>回家。</p></section></body><body name="notes"><p>注释</p></body><binary>AAAA</binary></FictionBook>',
  )
  for (const b of [await read(data, 'book.fb2'), await read(zipSync({ '书.fb2': data }), 'book.fb2.zip')]) {
    assert.equal(b.author, 'Ann Lee')
    assert.equal(b.title, '归航')
    assert.deepEqual(b.chapters, [
      { title: '起航', text: '蓝色的海。' },
      { title: '终点', text: '回家。' },
    ])
  }
})
test('HTML、Markdown 保留标题、实体、段落与链接文字，不执行脚本', async () => {
  const b = await read(
    '<html><head><title>笔记</title><meta name="author" content="齐齐"></head><body><h1>每日</h1><p>海&amp;天<br>早安</p><iframe src="https://example.invalid">忽略</iframe><script>ignore()</script></body></html>',
    'a.html',
  )
  assert.equal(b.author, '齐齐')
  assert.equal(b.title, '笔记')
  assert.deepEqual(
    b.chapters.map(({ title, text }) => ({ title, text })),
    [{ title: '每日', text: '海&天\n早安' }],
  )
  const md = await read('# 早晨\n\n**早上**好。\n\n## 晚上\n\n[晚安](https://example.invalid)', 'a.md')
  assert.deepEqual(
    md.chapters.map(({ title, text }) => ({ title, text })),
    [
      { title: '早晨', text: '早上好。' },
      { title: '晚上', text: '晚安' },
    ],
  )
})
test('分行标题正确断词，保留目录文字和以章节名开头的正文', async () => {
  const markup =
    '<body><p>目录</p><p>第一章 返航</p><p>第二章 抵达</p><h2>第一章<br/>返航</h2><p>第一章讲的是一艘船。</p><p>归来。</p></body>'
  const b = await read(binary(kindle({ body: Buffer.from(markup) })), '目录.mobi')
  assert.deepEqual(b.chapters, [
    { title: '正文', text: '目录\n第一章 返航\n第二章 抵达' },
    { title: '第一章 返航', text: '第一章讲的是一艘船。\n归来。' },
  ])
})
test('EPUB 区分正文加密与嵌入字体混淆，KFX 提示选择其他可读格式', async () => {
  const epub = (path) =>
    zipSync({
      'META-INF/container.xml': strToU8('<container><rootfile full-path="book.opf"/></container>'),
      'META-INF/encryption.xml': strToU8('<encryption><CipherReference URI="' + path + '"/></encryption>'),
      'book.opf': strToU8('<package><item href="c.xhtml" id="c"/><itemref idref="c"/></package>'),
      'c.xhtml': strToU8('<html><body><p>春天</p></body></html>'),
    })
  await assert.rejects(read(epub('c.xhtml'), 'a.epub'), /正文已加密/)
  assert.equal((await read(epub('font.otf'), 'b.epub')).chapters[0].text, '春天')
  await assert.rejects(read('unknown', 'a.kfx'), /暂不支持 KFX/)
})
test('DOCX 与 ODT 按标题分节，忽略附件、删除文字和样式', async () => {
  const doc = zipSync({
    'word/document.xml': strToU8(
      '<w:document xmlns:w="test"><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>散步</w:t></w:r></w:p><w:p><w:r><w:t>去</w:t></w:r><w:del><w:t>旧</w:t></w:del><w:r><w:t>看海</w:t></w:r></w:p></w:body></w:document>',
    ),
    'docProps/core.xml': strToU8('<props xmlns:dc="test"><dc:title>旅行</dc:title></props>'),
  })
  const word = await read(doc, 'a.docx')
  assert.equal(word.title, '旅行')
  assert.deepEqual(word.chapters, [{ title: '散步', text: '去看海' }])
  const odt = zipSync({
    'content.xml': strToU8(
      '<office:document-content><office:body><office:text><text:h>散步</text:h><text:p>去看海</text:p></office:text></office:body></office:document-content>',
    ),
  })
  assert.deepEqual((await read(odt, 'book.odt')).chapters, word.chapters)
})
function pdf(empty = false, skipFirst = false) {
  const data = empty ? '' : 'BT /F1 14 Tf 40 260 Td (Morning light) Tj ET'
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    skipFirst
      ? '<< /Type /Pages /Kids [6 0 R 3 0 R] /Count 2 >>'
      : '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream',
  ]
  if (skipFirst) objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 300] >>')
  let text = '%PDF-1.4\n',
    xref = 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n'
  for (const [i, obj] of objects.entries()) {
    xref += String(text.length).padStart(10, '0') + ' 00000 n \n'
    text += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
  }
  return (
    text +
    xref +
    'trailer\n<< /Size ' +
    (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' +
    text.length +
    '\n%%EOF\n'
  )
}
test('PDF 离线提取文字并标注页码，无文字页给出 OCR 提示', async () => {
  const out = await read(pdf(), 'demo.pdf')
  assert.deepEqual(out.chapters, [{ title: '第 1 页', text: 'Morning light' }])
  await assert.rejects(read(pdf(true), 'empty.pdf'), /OCR/)
})
test('PDF 首页空白时目录保留可读正文的实际页码', async () => {
  const out = await read(pdf(false, true), 'scan.pdf')
  assert.deepEqual(out.chapters, [{ title: '第 2 页', text: 'Morning light' }])
})
test('所有格式都可在文件选择器中选取，MOBI 正文可在私人书库取回', async (t) => {
  for (const list of Object.values(formats))
    for (const ext of list) assert.ok(bookAccept.split(',').includes('.' + ext))
  const novel = await read(binary(kindle()), 'test.mobi')
  const { client } = await launch(t)
  const me = client('本机验证')
  await me.auth()
  await me.api('library', {
    action: 'part',
    upload: 'demo',
    part: 0,
    chunk: Buffer.from(JSON.stringify(novel)).toString('base64'),
  })
  const { book } = await me.api('library', {
    action: 'commit',
    upload: 'demo',
    parts: 1,
    reading: { index: 1, ratio: 0.1, progress: 55, marks: [] },
  })
  assert.equal(book.kind, 'MOBI')
  const { chunk } = await me.api('library', { action: 'body', id: book.id, part: 0 })
  assert.deepEqual(JSON.parse(Buffer.from(chunk, 'base64')), novel.chapters)
})

// A minimal native INDX/CNCX. The chapter labels deliberately do not occur
// in the document so a heading-only parser cannot pass this test.
function kindleDirectory() {
  const parts = [
    '<body><p>序言🌊。</p>',
    '<p>夏日。</p><mbp:pagebreak/><p>继续。</p>',
    '<p>冬雪。</p></body>',
  ]
  const body = Buffer.from(parts.join(''))
  const input = kindle({ body })
  input[0].writeUInt32BE(2, 244)
  const head = Buffer.alloc(224)
  head.write('INDX')
  head.writeUInt32BE(192, 4)
  head.writeUInt32BE(1, 24)
  head.writeUInt32BE(65001, 28)
  head.writeUInt32BE(1, 52)
  head.write('TAGX', 192)
  head.writeUInt32BE(24, 196)
  head.writeUInt32BE(1, 200)
  head.set([1, 1, 1, 0, 3, 1, 2, 0, 0, 0, 0, 1], 204)
  const rows = Buffer.alloc(218)
  rows.write('INDX')
  rows.writeUInt32BE(208, 20)
  rows.writeUInt32BE(2, 24)
  rows.write('IDXT', 208)
  const a = Buffer.byteLength(parts[0]),
    b = a + Buffer.byteLength(parts[1])
  rows.set([1, 48, 3, 128 + a, 128], 192)
  rows.set([1, 49, 3, 128 + b, 135], 197)
  rows.writeUInt16BE(192, 212)
  rows.writeUInt16BE(197, 214)
  const labels = Buffer.concat([Buffer.of(134), Buffer.from('暖阳'), Buffer.of(134), Buffer.from('初雪')])
  return [...input, head, rows, labels]
}
test('MOBI 原生目录以字节定位，中文与表情不造成偏移，章中分页仍属于本章', async () => {
  const b = await read(binary(kindleDirectory()), '海上.mobi')
  assert.deepEqual(b.chapters.slice(-2), [
    { title: '暖阳', text: '夏日。\n继续。' },
    { title: '初雪', text: '冬雪。' },
  ])
})
test('旧 MOBI 从印刷目录的 filepos 定位，损坏的可选索引不会阻断正文', async () => {
  const contents =
    '<html><body><p>目录</p><p><a filepos="0000000000">启航</a></p><p><a filepos="1111111111">归来</a></p><mbp:pagebreak/>'
  const first = '<p>船离开了。🚢</p>'
  const second = '<p>船进港了。</p></body></html>'
  const bytes = (s) => String(Buffer.byteLength(s)).padStart(10, '0')
  const source =
    contents.replace('0000000000', bytes(contents)).replace('1111111111', bytes(contents + first)) +
    first +
    second
  const input = kindle({ body: Buffer.from(source) })
  input[0].writeUInt32BE(667, 244)
  const b = await read(binary(input), '旅行.mobi')
  assert.deepEqual(b.chapters.slice(-2), [
    { title: '启航', text: '船离开了。🚢' },
    { title: '归来', text: '船进港了。' },
  ])
})

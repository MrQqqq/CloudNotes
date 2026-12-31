import { JSDOM } from 'jsdom'
const win = new JSDOM('', { pretendToBeVisual: true }).window
globalThis.requestAnimationFrame = win.requestAnimationFrame.bind(win)
for (const name of [
  'window',
  'document',
  'HTMLElement',
  'Node',
  'DOMParser',
  'XMLSerializer',
  'MutationObserver',
  'Element',
  'getComputedStyle',
])
  globalThis[name] = win[name]
const { Editor } = await import('@tiptap/core'),
  { default: StarterKit } = await import('@tiptap/starter-kit'),
  { TableKit } = await import('@tiptap/extension-table'),
  { Markdown } = await import('@tiptap/markdown'),
  {
    writingMarks,
    unsupported,
    findText,
    replaceHits,
    headings,
    inkColor,
    inkToken,
    markdownBlocks,
    liveCaret,
    editSpan,
    livePreviewLine,
    sourceLines,
  } = await import('../src/writing.ts'),
  { math, mathMarkup } = await import('../src/formula.ts'),
  { documentBody } = await import('../src/document.ts')

import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import { readBook } from '../src/bookFormat.ts'
const { exportFile, mime, safeName, markdownSource } = await import('../src/exportFile.ts')
const { applyTableBatch } = await import('../src/tableOps.ts')
const { documentBlocks } = await import('../src/printModel.ts')
const { pdfFile } = await import('../src/pdfExport.ts')
const image =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
globalThis.Image = class {
  naturalWidth = 1
  naturalHeight = 1
  async decode() {
    assert.equal(this.src, image)
  }
}
const doc = {
  title: '春季计划 & 笔记',
  body: [
    '## 目标',
    '<u>测试</u>中文 <mark>高亮</mark> <span data-ink="plum">重点</span> **加粗** ~~删除~~ H<sub>2</sub>O x<sup>2</sup>',
    '[链接](https://example.org/notes?q=1&a=2)',
    '- [x] 写初稿\n- [ ] 发布',
    '![小图](assets/test.png)',
    '## 列表',
    '| 编号 | 数值 |\n| --- | --- |\n| 0012 | =1+1 |',
    '| 名称 | 状态 |\n| --- | --- |\n| 最后一项 | 已完成 |',
  ].join('\n\n'),
  assets: { 'test.png': image, 'unused.png': image },
}
const file = async (format, source = doc, title = true) => {
  const { name, data, type } = await exportFile(source, format, '春季', title)
  return new File([data], name, { type })
}
const xml = (zip, key) => {
  const s = strFromU8(zip[key])
  assert.equal(new DOMParser().parseFromString(s, 'application/xml').querySelector('parsererror'), null, key)
  return s
}
const unzip = async (f) => unzipSync(new Uint8Array(await f.arrayBuffer()))

test('编辑器将颜色、高亮、下划线、删除线、上下标与标题保存为可重开的源码', () => {
  const editor = new Editor({ extensions: [StarterKit, ...writingMarks, Markdown], contentType: 'markdown' })
  try {
    const text =
      '## 标题\n\n<span data-ink="ocean"><mark>蓝色</mark></span>和<u>下划线</u> H<sub>2</sub>O 与 x<sup>3</sup> ~~旧版~~'
    editor.commands.setContent(text, { contentType: 'markdown' })
    const saved = editor.getMarkdown()
    assert.equal(unsupported(saved), false)
    editor.commands.setContent(saved, { contentType: 'markdown' })
    const html = editor.getHTML()
    for (const part of ['data-ink="ocean"', '<mark>', '<u>', '<sub>', '<sup>', '<s>', '<h2>'])
      assert.ok(html.includes(part), html)
    assert.equal(unsupported('<span style="color: red">外部格式</span>'), true)
    assert.equal(unsupported('<iframe>'), true)
    assert.equal(unsupported('<mark class="extra">保留原文</mark>'), true)
    assert.deepEqual(
      headings('## 一\n~~~\n## 不是标题\n~~~\n###### 二').map((h) => [h[1].length, h[2]]),
      [
        [2, '一'],
        [6, '二'],
      ],
    )
  } finally {
    editor.destroy()
  }
})

test('按段查找，跨格式替换，保留标记并可一步撤销', () => {
  const editor = new Editor({
    extensions: [StarterKit, ...writingMarks, Markdown],
    contentType: 'markdown',
    content: '**春季**计划\n\n春季计划\n\n春季\n\n计划',
  })
  try {
    const hits = findText(editor, '春季计划', false)
    assert.equal(hits.length, 2)
    replaceHits(editor, hits, '夏季')
    assert.match(editor.getMarkdown(), /\*\*夏季\*\*/)
    assert.equal(findText(editor, '夏季', false).length, 2)
    editor.commands.undo()
    assert.equal(findText(editor, '春季计划', false).length, 2)
    assert.equal(findText('a.[b] A.[b]', 'a.[b]', true).length, 1)
    assert.equal(findText('a.[b] A.[b]', 'a.[b]', false).length, 2)
  } finally {
    editor.destroy()
  }
})

test('Markdown 保持原文，只打包实际引用的图片，文件名兼容桌面和移动端', async () => {
  const md = await file('md', { ...doc, body: '文本和 \x60assets/unused.png\x60' }, false)
  assert.equal(md.name, '春季.md')
  assert.equal(await md.text(), '文本和 \x60assets/unused.png\x60')
  const zip = await unzip(await file('md', doc, false))
  assert.deepEqual(Object.keys(zip).sort(), ['assets/test.png', '春季.md'])
  assert.equal(strFromU8(zip['春季.md']), doc.body)
  assert.doesNotMatch(safeName('../a:b\\c/\n??'), /[/\\:\n?]/)
  assert.equal(safeName('CON'), '_CON')
})

test('普通文档按编辑器 Markdown 表示导出 MD 文件', async () => {
  const editor = new Editor({ extensions: [StarterKit, Markdown], contentType: 'markdown' })
  try {
    editor.commands.setContent('## 会议记录\n\n**重点**内容\n\n- 第一项', { contentType: 'markdown' })
    const source = { title: '普通文档', body: editor.getMarkdown(), assets: {} }
    assert.match(markdownSource(source, true), /^# 普通文档\n\n## 会议记录/)
    const output = await exportFile(source, 'md', '普通文档', true)
    assert.equal(output.name, '普通文档.md')
    assert.match(await new Blob([output.data]).text(), /## 会议记录/)
  } finally {
    editor.destroy()
  }
})

test('表格支持在当前行列前后批量插入和删除', () => {
  const editor = new Editor({
    extensions: [StarterKit, TableKit, Markdown],
    contentType: 'markdown',
    content: '| A | B |\n| --- | --- |\n| C | D |',
  })
  try {
    editor.commands.setTextSelection(4)
    assert.equal(editor.isActive('table'), true)
    assert.equal(applyTableBatch(editor, { operation: 'insert', axis: 'row', side: 'after', count: 2 }), true)
    let rows = 0,
      cols = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'tableRow') rows++
      if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') cols++
    })
    assert.equal(rows, 4)
    assert.equal(cols, 8)
    assert.equal(applyTableBatch(editor, { operation: 'insert', axis: 'column', side: 'before', count: 2 }), true)
    rows = 0
    cols = 0
    editor.state.doc.descendants((node) => {
      if (node.type.name === 'tableRow') rows++
      if (node.type.name === 'tableCell' || node.type.name === 'tableHeader') cols++
    })
    assert.equal(rows, 4)
    assert.equal(cols, 16)
    assert.equal(applyTableBatch(editor, { operation: 'delete', axis: 'row', count: 2 }), true)
  } finally {
    editor.destroy()
  }
})

test('HTML 与预览共用白名单，离线图片内嵌，TXT 提取清单和表格', async () => {
  const out = await file('html', {
    ...doc,
    body:
      doc.body +
      '\n\n<script>bad()</script><img src="https://example.org/remote" onerror="bad()"><a href="javascript:bad()">x</a>',
  })
  const text = await out.text()
  assert.match(text, /data:image\/png;base64,/)
  assert.match(text, /<span data-ink="plum">重点<\/span>/)
  assert.doesNotMatch(text, /onerror=|javascript:|\/remote|<script|unused\.png/)
  assert.match(text, /春季计划 &amp; 笔记/)
  const plain = await (await file('txt')).text()
  assert.match(plain, /\[x\]\s*写初稿/)
  assert.match(plain, /0012\t=1\+1/)
  assert.doesNotMatch(plain, /<mark>|<sub>|assets\/test/)
})

test('Word 包含可编辑段落、章节、链接、表格、图像和样式，能读回正文', async () => {
  const output = await file('docx')
  const zip = await unzip(output)
  const body = xml(zip, 'word/document.xml')
  for (const tag of [
    'w:tbl',
    'w:hyperlink',
    'w:drawing',
    'w:highlight',
    'w:strike',
    'w:vertAlign',
    '8052ae',
    'Heading2',
  ])
    assert.ok(body.includes(tag), tag)
  assert.equal(Object.keys(zip).filter((k) => k.startsWith('word/media/') && k.endsWith('.png')).length, 1)
  const book = await readBook(output)
  assert.match(JSON.stringify(book.chapters), /最后一项/)
})

test('EPUB 第一项为无压缩 mimetype，目录、图文和各章节锚点一致', async () => {
  const output = await file('epub')
  const bytes = new Uint8Array(await output.arrayBuffer())
  assert.equal(bytes[8], 0)
  const zip = unzipSync(bytes)
  assert.equal(Object.keys(zip)[0], 'mimetype')
  assert.equal(strFromU8(zip.mimetype), mime.epub)
  xml(zip, 'book.opf')
  xml(zip, 'META-INF/container.xml')
  assert.ok(zip['images/pic0.png'])
  const nav = xml(zip, 'nav.xhtml'),
    text = xml(zip, 'text.xhtml')
  for (const h of nav.matchAll(/href="text.xhtml#([^"]+)"/g)) assert.ok(text.includes('id="' + h[1] + '"'))
  const book = await readBook(output)
  assert.ok(
    book.chapters.some((c) => c.title.includes('目标') && c.text.includes('高亮')),
    JSON.stringify(book.chapters),
  )
  assert.ok(book.chapters.some((c) => c.title.includes('列表') && c.text.includes('最后一项')))
})

test('Excel 多表独立工作表，保留开头零并阻止公式执行', async () => {
  const zip = await unzip(await file('xlsx'))
  for (const k in zip) xml(zip, k)
  const first = xml(zip, 'xl/worksheets/sheet1.xml')
  assert.match(first, /0012/)
  assert.match(first, /t="inlineStr"><is><t xml:space="preserve">=1\+1/)
  assert.doesNotMatch(first, /<f>|春季计划|最后一项/)
  assert.match(xml(zip, 'xl/worksheets/sheet2.xml'), /最后一项/)
  await assert.rejects(() => file('xlsx', { ...doc, body: '空白' }), /还没有表格/)
})

test('PDF 使用内嵌中文字体，跨页和图表后的文字可搜索复制', async () => {
  const { compileFonts } = await import('../scripts/pdfFonts.mjs')
  const fonts = await compileFonts()
  const root = documentBody(
    doc.body + '\n\n' + '第二段落文字可检索，包含中文和 English 123。\n\n'.repeat(65) + '末尾检查',
    doc.assets,
  )
  const blocks = documentBlocks(
    root,
    new Map([['test.png', { src: image, width: 1, height: 1, type: 'png', alt: '图片' }]]),
  )
  const blob = await pdfFile(blocks, doc.title, fonts)
  assert.ok(blob.size < 350000, '应只嵌入用过的 TrueType 字形')
  const book = await readBook(new File([blob], '春季.pdf'))
  assert.ok(book.chapters.length > 1)
  const text = book.chapters
    .map((x) => x.text)
    .join('')
    .replace(/\s/g, '')
  for (const expected of ['目标', '高亮', '最后一项', 'English123', '末尾检查'])
    assert.ok(text.includes(expected), text.slice(0, 260))
})

test('Android 和 Apple 允许导出同一组扩展名和 MIME 类型', () => {
  const android = readFileSync('android/src/app/cloudnotes/personal/MainActivity.java', 'utf8')
  const apple = readFileSync('apple/Sources/Browser.m', 'utf8')
  for (const [ext, type] of Object.entries({ ...mime, json: 'application/json' })) {
    assert.ok(android.includes('case "' + ext + '": if (!type.equals("' + type + '"))'))
    assert.ok(apple.includes('@"' + ext + '" : @"' + type + '"'))
  }
})

const { writingBlocks, changeLayout, defaultLayout, selectedLayout } = await import('../src/typesetting.ts')
function menuEditor(content) {
  return new Editor({
    extensions: [
      StarterKit.configure({ paragraph: false, heading: false }),
      ...writingBlocks,
      ...writingMarks,
      Markdown,
    ],
    contentType: 'markdown',
    content,
  })
}

test('有颜色的嵌套字体、字号和标记在普通编辑、源码、预览间保留', () => {
  const editor = menuEditor('一段文字')
  try {
    editor.commands.setTextSelection({ from: 1, to: 5 })
    editor.chain().setMark('ink', { ink: 'rose' }).setMark('typography', { font: 'kai-24' }).setBold().run()
    const text = editor.getMarkdown()
    assert.equal(unsupported(text), false)
    editor.commands.setContent(text, { contentType: 'markdown' })
    assert.match(editor.getHTML(), /data-font="kai-24"/)
    const rich = documentBody(text, {})
    assert.equal(rich.querySelector('[data-ink="rose"]').textContent, '一段文字')
    assert.equal(rich.querySelector('[data-font]').style.fontSize, '24px')
    assert.equal(rich.querySelector('strong').textContent, '一段文字')
  } finally {
    editor.destroy()
  }
})

test('自定义文字颜色可以写回，并进入预览和导出', () => {
  assert.equal(inkToken('#1265AE'), 'ocean')
  assert.equal(inkToken('#369'), 'hex-336699')
  assert.equal(inkColor('hex-336699'), '#336699')
  assert.equal(unsupported('<span data-ink="hex-336699">重点</span>'), false)
  assert.equal(unsupported('<span data-ink="hex-zzzzzz">重点</span>'), true)
  const editor = menuEditor('一段文字')
  try {
    editor.commands.setTextSelection({ from: 1, to: 5 })
    editor.chain().setMark('ink', { ink: 'hex-336699' }).run()
    const text = editor.getMarkdown()
    assert.match(text, /<span data-ink="hex-336699">一段文字<\/span>/)
    assert.equal(unsupported(text), false)
    editor.commands.setContent(text, { contentType: 'markdown' })
    assert.match(editor.getHTML(), /data-ink="hex-336699"/)
    assert.match(editor.getHTML(), /color:\s*(#336699|rgb\(51,\s*102,\s*153\))/i)
    const rich = documentBody(text, {})
    assert.equal(rich.querySelector('[data-ink="hex-336699"]').style.color, 'rgb(51, 102, 153)')
    const colored = documentBlocks(rich)
      .flatMap((block) => block.runs)
      .find((run) => run.color)
    assert.equal(colored.color, '#336699')
  } finally {
    editor.destroy()
  }
})

test('数学公式可以写回普通编辑，并在预览里保留公式文本', () => {
  const source = '能量 ' + mathMarkup('E = mc^2', 'inline') + '\n\n' + mathMarkup('a & b', 'block')
  assert.equal(unsupported(source), false)
  assert.equal(unsupported('<span data-math="inline">a < b</span>'), true)
  const editor = new Editor({
    extensions: [
      StarterKit.configure({ paragraph: false, heading: false }),
      ...writingBlocks,
      ...writingMarks,
      math,
      Markdown,
    ],
    contentType: 'markdown',
    content: source,
  })
  try {
    const text = editor.getMarkdown()
    assert.match(text, /data-math="inline">E = mc\^2<\/span>/)
    assert.match(text, /data-math="block">a &amp; b<\/span>/)
    assert.equal(unsupported(text), false)
    const rich = documentBody(text, {})
    assert.equal(rich.querySelector('[data-math="inline"]').textContent, 'E = mc^2')
    assert.equal(rich.querySelector('[data-math="block"]').textContent, 'a & b')
  } finally {
    editor.destroy()
  }
})

test('全选正文时段落菜单可用，混合缩进和行距可逐段调整，代码块不参与排版', () => {
  const editor = menuEditor('<span data-layout="center-4-20"></span>引言\n\n正文\n\n```\ncode\n```')
  try {
    editor.commands.selectAll()
    const state = selectedLayout(editor)
    assert.ok(state.increase && state.decrease && state.mixedAlign && state.mixedSpacing)
    changeLayout(editor, { align: 'right', spacing: 15 }, 1)
    assert.equal(selectedLayout(editor).mixedAlign, false)
    assert.match(editor.getMarkdown(), /right-4-15/)
    assert.match(editor.getMarkdown(), /right-1-15/)
    let codePos = -1
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'codeBlock') codePos = pos
    })
    editor.commands.setTextSelection(codePos + 1)
    assert.equal(selectedLayout(editor), undefined)
  } finally {
    editor.destroy()
  }
})

test('多段对齐、行距和缩进能重开，恢复默认后不保留隐藏样式', () => {
  const editor = menuEditor('## 本月目标\n\n第一段\n\n第二段')
  try {
    editor.commands.selectAll()
    changeLayout(editor, { align: 'center', spacing: 15 }, 1)
    const text = editor.getMarkdown()
    assert.ok(text.startsWith('## <span data-layout="center-1-15">'), text)
    assert.equal(unsupported(text), false)
    editor.commands.setContent(text, { contentType: 'markdown' })
    const html = documentBody(text, {})
    assert.equal(html.querySelectorAll('[data-layout]').length, 3)
    assert.equal(html.querySelector('p').style.paddingLeft, '2em')
    assert.equal(html.querySelector('h2').style.textAlign, 'center')
    assert.equal(html.querySelector('p').style.lineHeight, '1.5')
    editor.commands.selectAll()
    changeLayout(editor, defaultLayout)
    assert.equal(editor.getMarkdown().trim(), '## 本月目标\n\n第一段\n\n第二段')
  } finally {
    editor.destroy()
  }
})

test('文档预览拒绝任意字体、行距、内联 CSS 和未知标签', () => {
  const text =
    '<span data-font="other-300" style="background:url(https://example.org)">原文</span>\n\n<span data-layout="center-9-90"></span>文字'
  assert.equal(unsupported(text), true)
  assert.equal(unsupported('<span data-font="kai-24">未闭合'), true)
  assert.equal(unsupported('<span data-ink="ocean"><iframe></iframe></span>'), true)
  assert.doesNotMatch(documentBody(text, {}).innerHTML, /data-layout|data-font|url\(|style=/)
})

test('代码围栏识别语言并在普通文档预览中高亮关键字、字符串和注释', () => {
  const root = documentBody(
    ['```ts', 'const total: number = 42', '// keep this value', 'console.log("ready")', '```'].join('\n'),
    {},
  )
  const pre = root.querySelector('pre')
  assert.equal(pre?.dataset.language, 'typescript')
  assert.equal(pre?.querySelector('.tok-keyword')?.textContent, 'const')
  assert.equal(pre?.querySelector('.tok-type')?.textContent, 'number')
  assert.equal(pre?.querySelector('.tok-comment')?.textContent, '// keep this value')
  assert.equal(pre?.querySelector('.tok-string')?.textContent, '"ready"')
  assert.doesNotMatch(root.innerHTML, /<script|onerror=/i)
})

test('排版命令写入 Word 可编辑样式与 HTML、EPUB，复制文本不带控制标记', async () => {
  const source = {
    title: '转出',
    assets: {},
    body: '<span data-layout="right-1-20"></span><span data-font="serif-24">导出排版</span>',
  }
  const out = await unzip(await file('docx', source, false))
  const body = xml(out, 'word/document.xml')
  for (const part of ['w:val="right"', 'w:line="480"', 'w:left="460"', 'w:val="36"', 'SimSun'])
    assert.ok(body.includes(part), part)
  const html = await (await file('html', source, false)).text()
  assert.match(html, /text-align: right/)
  assert.match(html, /font-size: 24px/)
  const epub = await unzip(await file('epub', source, false))
  assert.match(xml(epub, 'text.xhtml'), /text-align: right/)
  assert.equal((await (await file('txt', source, false)).text()).trim(), '导出排版')
})

test('Markdown 按空行分块，代码围栏保持完整', () => {
  const text = (blocks, source) => blocks.map((block) => source.slice(block.start, block.end))
  assert.deepEqual(text(markdownBlocks('甲\n\n乙'), '甲\n\n乙'), ['甲\n', '乙'])
  assert.deepEqual(text(markdownBlocks('甲\n乙'), '甲\n乙'), ['甲\n乙'])
  const fenced = '```\n\n代码\n```'
  assert.deepEqual(text(markdownBlocks('甲\n\n' + fenced), '甲\n\n' + fenced), ['甲\n', fenced])
  assert.deepEqual(markdownBlocks(''), [])
})

test('换行后的当前行留在输入位置，已完成的标题行留在前面', () => {
  assert.deepEqual(liveCaret('# 你好', 4), { start: 0, end: 4 })
  assert.deepEqual(liveCaret('# 你好\n', 5), { start: 5, end: 5 })
  assert.deepEqual(liveCaret('# 你好\n正文', 5), { start: 5, end: 7 })
  assert.deepEqual(liveCaret('# 你好\n正文', 4), { start: 0, end: 4 })
  const fenced = '```\n代码'
  assert.deepEqual(liveCaret(fenced, fenced.length), { start: 0, end: fenced.length })
})

test('选区覆盖整行，正文和格式标记不用等换行就可以预览', () => {
  const src = '# 你好\n正文'
  assert.deepEqual(editSpan(src, 2, 2), { start: 0, end: 4 })
  assert.deepEqual(editSpan(src, 5, 7), { start: 5, end: 7 })
  assert.deepEqual(editSpan(src, 2, 6), { start: 0, end: 7 })
  assert.equal(livePreviewLine('# 你好'), true)
  assert.equal(livePreviewLine('# '), false)
  assert.equal(livePreviewLine('正文'), true)
  assert.equal(livePreviewLine('**加粗** 与 [链接](https://example.com)'), true)
  assert.equal(livePreviewLine('**未完成'), false)
  assert.equal(livePreviewLine('`代码` 与 [链接](https://example.com)'), true)
  assert.equal(livePreviewLine('- '), false)
  assert.equal(livePreviewLine('- 一项'), true)
  assert.equal(sourceLines('').length, 1)
  assert.equal(sourceLines('甲\n').length, 2)
  assert.equal(sourceLines('甲\n\n').length, 3)
})

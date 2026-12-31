import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { zipSync, strToU8 } from 'fflate'
import { chapterMatches, readBook } from '../src/bookFormat.ts'
globalThis.DOMParser = DOMParser

async function epub(body, nav = '', ncx = '') {
  const data = zipSync({
    'META-INF/container.xml': strToU8('<container><rootfile full-path="O/book.opf"/></container>'),
    'O/book.opf': strToU8(
      '<package><manifest><item id="n" properties="nav" href="dir/nav.xhtml"/><item id="x" href="dir/toc.ncx"/><item id="c" href="text/a%201.xhtml"/></manifest><spine><itemref idref="c"/></spine></package>',
    ),
    'O/dir/nav.xhtml': strToU8(
      '<html xmlns:epub="http://www.idpf.org/2007/ops"><body>' + nav + '</body></html>',
    ),
    'O/dir/toc.ncx': strToU8('<ncx><navMap>' + ncx + '</navMap></ncx>'),
    'O/text/a 1.xhtml': strToU8('<html><head><title>卷首</title></head><body>' + body + '</body></html>'),
  })
  return (await readBook(new File([data], 'test.epub'))).chapters.map(({ title, text }) => ({ title, text }))
}

test('EPUB 3 同文件多章按锚点定位，目录优先，不串入页码、地标和相同位置的旧 NCX', async () => {
  const nav =
    '<nav epub:type="landmarks"><a href="../text/a%201.xhtml#a">正文入口</a></nav>' +
    '<nav epub:type="toc"><a href="../text/a%201.xhtml#%E9%9B%A8">落雨</a><a href="../text/a%201.xhtml#a">晴空</a></nav>' +
    '<nav epub:type="page-list"><a href="../text/a%201.xhtml#a">1</a></nav>'
  const old =
    '<navPoint><navLabel><text>错误</text></navLabel><content src="../text/a%201.xhtml#a"/></navPoint>'
  const body = '<p>说明</p><section id="a"><h2>晴空</h2><p>阳光。</p></section><a name="雨"/><p>雨点。</p>'
  assert.deepEqual(await epub(body, nav, old), [
    { title: '卷首', text: '说明' },
    { title: '晴空', text: '阳光。' },
    { title: '落雨', text: '雨点。' },
  ])
})

test('EPUB 2 嵌套 navPoint 与行内锚点按正文顺序切开，缺失目标不顶替后文', async () => {
  const ncx =
    '<navPoint><navLabel><text>春天</text></navLabel><content src="../text/a%201.xhtml#s"/>' +
    '<navPoint><navLabel><text>夏天</text></navLabel><content src="../text/a%201.xhtml#t"/></navPoint></navPoint>' +
    '<navPoint><navLabel><text>未找到</text></navLabel><content src="../text/a%201.xhtml#missing"/></navPoint>'
  const body = '<p id="s">花开。<a id="t"/>蝉鸣。</p>'
  assert.deepEqual(await epub(body, '', ncx), [
    { title: '春天', text: '花开。' },
    { title: '夏天', text: '蝉鸣。' },
  ])
})

test('EPUB 没有导航时按可见标题先后分章，后面的 h1 不会覆盖 h2', async () => {
  assert.deepEqual(await epub('<h2>山</h2><p>清晨。</p><h1 hidden="">广告</h1><h1>海</h1><p>夜晚。</p>'), [
    { title: '山', text: '清晨。' },
    { title: '海', text: '夜晚。' },
  ])
})

test('TXT 重复卷首目录保留为一节，正文中提及章节名的句子不再触发分章', async () => {
  const text = '目录\n第一章 晴空\n第二章 落雨\n\n第一章 晴空\n第一回见他时，天已大亮。\n第二章 落雨\n雨点。'
  const book = await readBook(new File([text], '天气.txt'))
  assert.deepEqual(book.chapters, [
    { title: '目录', text: '第一章 晴空\n第二章 落雨' },
    { title: '第一章 晴空', text: '第一回见他时，天已大亮。' },
    { title: '第二章 落雨', text: '雨点。' },
  ])
})

test('目录搜索优先显示章名，章名命中跳章首，正文命中仍指向原章节', () => {
  const chapters = [
    { title: '目录', text: '海上\n归来' },
    { title: '启航', text: '小舟。' },
    { title: '归来', text: '家乡。\n海上归来。' },
  ]
  assert.deepEqual(chapterMatches(chapters, '归来'), [
    { i: 2, title: '归来' },
    { i: 0, title: '目录', hit: '归来' },
  ])
  assert.deepEqual(chapterMatches(chapters, '小舟'), [{ i: 1, title: '启航', hit: '小舟' }])
})
test('HTML 目录按内部链接定位，脚注与返回链接不另起一章', async () => {
  const html =
    '<nav><a href="#a">春分</a><a href="#b">夏至</a></nav><div id="a">百花开。<a href="#note">注</a></div><p id="b">蝉鸣。</p><p id="note">说明</p>'
  const { chapters } = await readBook(new File([html], 'test.html'))
  assert.deepEqual(
    chapters.map(({ title, text }) => ({ title, text })),
    [
      { title: '春分', text: '百花开。注' },
      { title: '夏至', text: '蝉鸣。\n说明' },
    ],
  )
})
test('FB2、Markdown、DOCX、ODT 目录按对应标题分节，首尾文字完整', async () => {
  const files = [
    [
      'fb2',
      '<FictionBook><body><section><title><p>海</p></title><p>蓝。</p></section><section><title><p>雪</p></title><p>白。</p></section></body></FictionBook>',
    ],
    ['md', '# 海\n\n蓝。\n\n# 雪\n\n白。'],
    [
      'docx',
      zipSync({
        'word/document.xml': strToU8(
          '<w:document><w:body>' +
            ['海', '蓝。', '雪', '白。']
              .map(
                (s, i) =>
                  '<w:p>' +
                  (i % 2 ? '' : '<w:pPr><w:pStyle w:val="Heading 1"/></w:pPr>') +
                  '<w:r><w:t>' +
                  s +
                  '</w:t></w:r></w:p>',
              )
              .join('') +
            '</w:body></w:document>',
        ),
      }),
    ],
    [
      'odt',
      zipSync({
        'content.xml': strToU8(
          '<office:document-content><office:body><office:text><text:h>海</text:h><text:p>蓝。</text:p><text:h>雪</text:h><text:p>白。</text:p></office:text></office:body></office:document-content>',
        ),
      }),
    ],
  ]
  for (const [ext, file] of files)
    assert.deepEqual(
      (await readBook(new File([file], 'test.' + ext))).chapters.map(({ title, text }) => ({ title, text })),
      [
        { title: '海', text: '蓝。' },
        { title: '雪', text: '白。' },
      ],
      ext,
    )
})

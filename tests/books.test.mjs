import test from 'node:test'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { strToU8, zipSync } from 'fflate'
import { readBook, parseTxt, parseEpub, maxBook } from '../src/bookFormat.ts'
globalThis.DOMParser = DOMParser

test('TXT 小说自动分章，识别简繁字符、UTF-8、UTF-16 与 GB18030', async () => {
  const utf = '楔子\r\n海边\r\n第一章 风起\r\n天边的云\r\n第２章 雨落\r\n长街\r\n尾声\n星星'
  const parsed = await readBook(new File([utf], '海风.TXT'))
  assert.equal(parsed.title, '海风')
  assert.deepEqual(
    parsed.chapters.map((x) => x.title),
    ['楔子', '第一章 风起', '第２章 雨落', '尾声'],
  )
  assert.equal(parsed.chapters[1].text, '天边的云')
  const wide = parseTxt(Buffer.from('\ufeff第一回\n山川', 'utf16le'), '山川')
  assert.equal(wide.chapters[0].text, '山川')
  const gb = parseTxt(Uint8Array.of(0xb5, 0xda, 0xd2, 0xbb, 0xd5, 0xc2, 0x0a, 0xd6, 0xd0, 0xce, 0xc4), '旧书')
  assert.deepEqual(gb.chapters, [{ title: '第一章', text: '中文' }])
})
test('无标题长文按阅读段拆分，保留全部字符和表情', () => {
  const body = '文'.repeat(29999) + '🌙' + '灯'.repeat(49000)
  const c = parseTxt(strToU8(body), '夜读').chapters
  assert.equal(c.length, 3)
  assert.equal(c.map((x) => x.text).join(''), body)
  assert.ok(c.every((x) => x.text.isWellFormed()))
})
test('EPUB 按 spine 阅读顺序加载，解析相对目录与书名作者，忽略脚本和外部图片', async () => {
  const book = zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(
      '<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>',
    ),
    'OEBPS/content.opf': strToU8(
      '<package xmlns="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/"><metadata><dc:title>两座岛</dc:title><dc:creator>匿名</dc:creator></metadata><manifest><item id="two" href="Text/b.xhtml"/><item id="toc" href="nav/nav.xhtml" properties="nav"/><item id="one" href="Text/a%201.xhtml"/></manifest><spine><itemref idref="one"/><itemref idref="two"/></spine></package>',
    ),
    'OEBPS/nav/nav.xhtml': strToU8(
      '<html><body><nav><a href="../Text/b.xhtml#s">小岛</a></nav></body></html>',
    ),
    'OEBPS/Text/a 1.xhtml': strToU8(
      '<html xmlns="http://www.w3.org/1999/xhtml"><body><h2>出发</h2><p>风从<strong>海上</strong>来。</p><script>text()</script><img src="https://example.invalid/a.png"/><p>靠岸</p></body></html>',
    ),
    'OEBPS/Text/b.xhtml': strToU8('<html><body><p>第二座岛。</p></body></html>'),
  })
  const novel = await readBook(new File([book], 'sample.epub'))
  assert.equal(novel.author, '匿名')
  assert.equal(novel.title, '两座岛')
  assert.deepEqual(
    novel.chapters.map(({ title, text }) => ({ title, text })),
    [
      { title: '出发', text: '风从海上来。\n靠岸' },
      { title: '小岛', text: '第二座岛。' },
    ],
  )
  assert.match(novel.chapters[0].html || '', /<strong>海上<\/strong>/)
})
test('拒绝空文件、非书籍、超限文件和包含自定义实体的书籍', async () => {
  await assert.rejects(readBook(new File([''], 'empty.txt')), /正文/)
  await assert.rejects(readBook(new File(['sample'], 'sample.exe')), /TXT/)
  await assert.rejects(readBook({ size: maxBook + 1, name: 'long.epub' }), /200 MB/)
  await assert.rejects(
    parseEpub(zipSync({ 'META-INF/container.xml': strToU8('<!DOCTYPE x [<!ENTITY a "b">]><x/>') }), 'unsafe'),
    /实体/,
  )
})

test('本机书架回收站可恢复进度和书签，永久删除后旧窗口不能写回', async () => {
  await import('fake-indexeddb/auto')
  const { insertBook, trashBook, restoreBook, removeBook, shelf, trashShelf, saveBook, loadChapters } =
    await import('../src/bookShelf.ts')
  const novel = parseTxt(strToU8('第一章 远山\n青山'), '旅行')
  const book = await insertBook('guest', 'trash-1', novel)
  await trashBook('guest', book.id)
  assert.deepEqual(await shelf('guest'), [])
  assert.equal((await trashShelf('guest'))[0].id, book.id)
  assert.deepEqual(await loadChapters('guest', book.id), novel.chapters)
  const restored = await restoreBook('guest', book.id)
  assert.equal(restored.deleted, 0)
  assert.equal((await shelf('guest'))[0].id, book.id)
  await trashBook('guest', book.id)
  await saveBook('guest', { ...book, stamp: book.stamp + 10, progress: 40 })
  assert.deepEqual(await shelf('guest'), [])
  await removeBook('guest', book.id)
  assert.deepEqual(await trashShelf('guest'), [])
  assert.equal(await loadChapters('guest', book.id), undefined)
})

test('书架按空间隔离，进度和书签可恢复，删除后旧阅读窗口不能重新写回', async () => {
  await import('fake-indexeddb/auto')
  const { insertBook, removeBook, shelf, saveBook, loadChapters } = await import('../src/bookShelf.ts')
  const novel = parseTxt(strToU8('第一章 远山\n青山\n第二章 归途\n小桥'), '旅行')
  const guest = await insertBook('guest', 'a1', novel)
  const mine = await insertBook('account', 'a1', novel)
  assert.deepEqual(await shelf('other'), [])
  assert.equal(await loadChapters('other', 'a1'), undefined)
  const point = { index: 1, ratio: 0.5, anchor: 6 }
  const saved = {
    ...mine,
    ...point,
    stamp: mine.stamp + 1,
    chapter: '第二章 归途',
    progress: 75,
    marks: [{ ...point, id: 'm1', snippet: '小桥' }],
  }
  await saveBook('account', saved)
  await saveBook('account', mine)
  assert.deepEqual(await shelf('account'), [saved])
  assert.deepEqual(await loadChapters('account', mine.id), novel.chapters)
  await removeBook('account', mine.id)
  await saveBook('account', saved)
  assert.deepEqual(await shelf('account'), [])
  assert.equal(await loadChapters('account', mine.id), undefined)
  assert.deepEqual(await shelf('guest'), [guest])
  assert.deepEqual(await loadChapters('guest', guest.id), novel.chapters)
})

test('EPUB 2 支持 NCX 相对目录和单个 XHTML 中的多章小说', async () => {
  const book = zipSync({
    'META-INF/container.xml': strToU8('<container><rootfile full-path="content.opf"/></container>'),
    'content.opf': strToU8(
      '<package><manifest><item href="toc.ncx" id="toc"/><item href="prologue.xhtml" id="p"/><item href="novel.xhtml" id="n"/></manifest><spine><itemref idref="p"/><itemref idref="n"/></spine></package>',
    ),
    'toc.ncx': strToU8(
      '<ncx><navMap><navPoint><navLabel><text>引子</text></navLabel><content src="./prologue.xhtml#intro"/></navPoint></navMap></ncx>',
    ),
    'prologue.xhtml': strToU8('<html><body><p id="intro">春去秋来。</p></body></html>'),
    'novel.xhtml': strToU8(
      '<html><body><h2>第一章 初见</h2><p>春天。</p><h2>第二章 再会</h2><p>秋天。</p></body></html>',
    ),
  })
  const novel = await parseEpub(book, '山谷')
  assert.deepEqual(
    novel.chapters.map(({ title, text }) => ({ title, text })),
    [
      { title: '引子', text: '春去秋来。' },
      { title: '第一章 初见', text: '春天。' },
      { title: '第二章 再会', text: '秋天。' },
    ],
  )
})

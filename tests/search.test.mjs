import test from 'node:test'
import assert from 'node:assert/strict'
import {
  matchesQuery,
  inScope,
  noteHaystack,
  roomHaystack,
  bookHaystack,
  searchScopes,
} from '../src/searchIndex.ts'
import { parseTxtAsync } from '../shared/textBook.mjs'
import { visualBox } from '../src/editorViewport.ts'

test('统一搜索按分类匹配笔记、协作文档和电子书', () => {
  assert.deepEqual(searchScopes, ['全部', '笔记', '协作文档', '电子书'])
  assert.equal(matchesQuery(noteHaystack({ title: '周报', body: '核对数据', tags: ['工作'] }), '工作'), true)
  assert.equal(matchesQuery(roomHaystack({ title: '产品简报', owner: 'a@example.test' }), '简报'), true)
  assert.equal(matchesQuery(bookHaystack({ title: '灯塔来信', author: 'CloudNotes' }), '灯塔'), true)
  assert.equal(inScope('全部', '电子书'), true)
  assert.equal(inScope('笔记', '电子书'), false)
  assert.equal(matchesQuery('山川', '海洋'), false)
})

test('较大的 TXT 仍按原规则分章，解析过程可以让出主线程', async () => {
  const body = Array.from({ length: 9000 }, (_, i) => '第' + ((i % 20) + 1) + '行 正文内容').join('\n')
  const parsed = await parseTxtAsync(new TextEncoder().encode('第一章 开始\n' + body), '长文')
  assert.equal(parsed.kind, 'TXT')
  assert.ok(parsed.chapters.length >= 1)
  assert.match(parsed.chapters[0].text, /正文内容/)
})

test('软键盘打开时用可见视口高度计算编辑区域', () => {
  globalThis.window = {
    innerHeight: 800,
    visualViewport: { height: 460, offsetTop: 0 },
  }
  const box = visualBox()
  assert.equal(box.height, 460)
  assert.equal(box.keyboard, 340)
  assert.equal(box.open, true)
  delete globalThis.window
})

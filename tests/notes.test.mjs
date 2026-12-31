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

const { Editor } = await import('@tiptap/core')
const { default: StarterKit } = await import('@tiptap/starter-kit')
const { Markdown } = await import('@tiptap/markdown')
const { Callout } = await import('../src/editor/calloutExtension.ts')
const { WikiLink } = await import('../src/editor/wikiLinkExtension.ts')
const { serializeCallout, parseCalloutHeader, readCalloutKind } = await import('../src/editor/callout.ts')
const { extractWikiLinks, collectBacklinks, wikiMarkup, resolveWikiTarget } = await import('../src/editor/wikiLink.ts')
const { filterSlashCommands, slashItems } = await import('../src/editor/slashItems.ts')
const { captureMemo, convertMemoToDoc, appendMemoToNote, parseTags } = await import('../src/editor/memoFlow.ts')
const { documentBody } = await import('../src/document.ts')

import test from 'node:test'
import assert from 'node:assert/strict'

function noteEditor(content) {
  return new Editor({
    extensions: [StarterKit, Callout, WikiLink, Markdown],
    contentType: 'markdown',
    content,
  })
}

function note(data) {
  return {
    id: 'dddddddddddddddddddddddddddddddd',
    kind: 'doc',
    title: '',
    body: '',
    folder: '',
    tags: [],
    star: false,
    deleted: 0,
    archived: false,
    mode: 'rich',
    tasks: [],
    assets: {},
    created: 1,
    time: 1,
    ...data,
  }
}

test('提示块可以在普通编辑和 Markdown 之间往返，并在预览中保留样式', () => {
  assert.equal(readCalloutKind('提示'), 'info')
  assert.equal(readCalloutKind('WARNING'), 'warning')
  assert.equal(parseCalloutHeader('> [!技巧]').kind, 'tip')
  assert.match(serializeCallout('danger', '先备份再升级'), /^> \[!IMPORTANT\]\n> 先备份再升级$/)
  const source = ['> [!NOTE]', '> 登录后才会同步', '', '> [!WARNING]', '> 删除前先导出'].join('\n')
  const editor = noteEditor(source)
  try {
    const html = editor.getHTML()
    assert.match(html, /data-callout="info"/)
    assert.match(html, /data-callout="warning"/)
    const saved = editor.getMarkdown()
    assert.match(saved, /> \[!NOTE\]/)
    assert.match(saved, /> \[!WARNING\]/)
    editor.commands.setContent(saved, { contentType: 'markdown' })
    assert.match(editor.getHTML(), /登录后才会同步/)
    const preview = documentBody(saved, {})
    assert.equal(preview.querySelector('[data-callout="info"]')?.textContent?.includes('登录后才会同步'), true)
    assert.equal(preview.querySelector('[data-callout="warning"]')?.textContent?.includes('删除前先导出'), true)
  } finally {
    editor.destroy()
  }
})

test('双链可以解析标题和编号，并算出反向链接', () => {
  const target = note({ id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', title: '春季计划', body: '目标' })
  const source = note({
    id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    title: '会议记录',
    body: '详见 [[' + target.id + '|春季计划]] 和 [[春季计划]]\n\n```\n[[春季计划]]\n```',
  })
  const other = note({ id: 'cccccccccccccccccccccccccccccccc', kind: 'memo', title: '无关', body: '没有链接' })
  const refs = extractWikiLinks(source.body)
  assert.equal(refs.length, 2)
  assert.equal(refs[0].id, target.id)
  assert.equal(refs[1].title, '春季计划')
  assert.equal(wikiMarkup({ id: target.id, label: '春季计划' }), '[[' + target.id + '|春季计划]]')
  assert.equal(resolveWikiTarget({ title: '春季计划' }, [target, source, other])?.id, target.id)
  const backs = collectBacklinks(target, [target, source, other])
  assert.deepEqual(
    backs.map((item) => item.id),
    [source.id],
  )
  const editor = noteEditor('请阅读 [[' + target.id + '|春季计划]]')
  try {
    const saved = editor.getMarkdown()
    assert.match(saved, /\[\[aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\|春季计划\]\]/)
    editor.commands.setContent(saved, { contentType: 'markdown' })
    assert.match(editor.getHTML(), /data-note="aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"/)
    const preview = documentBody(saved, {})
    assert.equal(preview.querySelector('a.wiki-link')?.textContent, '春季计划')
  } finally {
    editor.destroy()
  }
})

test('斜杠指令支持中英文关键词筛选', () => {
  assert.equal(filterSlashCommands('').length, slashItems.length)
  assert.ok(filterSlashCommands('标题').some((item) => item.id === 'h1'))
  assert.ok(filterSlashCommands('h2').some((item) => item.id === 'h2'))
  assert.ok(filterSlashCommands('callout').some((item) => item.id === 'callout'))
  assert.ok(filterSlashCommands('提示').some((item) => item.id === 'callout'))
  assert.ok(filterSlashCommands('表格').some((item) => item.id === 'table'))
  assert.ok(filterSlashCommands('wiki').some((item) => item.id === 'wiki'))
  assert.equal(filterSlashCommands('不存在的指令').length, 0)
})

test('速记可以整理为文档，也可以追加到已有笔记', () => {
  assert.deepEqual(parseTags('学习, 读书会 #春游'), ['学习', '读书会', '春游'])
  const memo = captureMemo({ body: '记得核对目录', tags: ['读书'], folder: '' })
  assert.equal(memo.kind, 'memo')
  assert.deepEqual(memo.tags, ['读书'])
  const doc = convertMemoToDoc(memo)
  assert.equal(doc.kind, 'doc')
  assert.equal(doc.id, memo.id)
  assert.match(doc.body, /记得核对目录/)
  const target = note({ title: '读书笔记', body: '已有段落' })
  const merged = appendMemoToNote(target, memo)
  assert.match(merged.body, /已有段落/)
  assert.match(merged.body, /记得核对目录/)
  assert.equal(merged.body.includes('## 记得核对目录'), false)
  assert.equal(merged.kind, 'doc')
  const titled = appendMemoToNote(target, { ...memo, title: '读书摘录' })
  assert.match(titled.body, /## 读书摘录/)
})

import { JSDOM } from 'jsdom'
import test from 'node:test'
import assert from 'node:assert/strict'
import { zipSync, strToU8 } from 'fflate'
import { inspectBackup, readImportedDoc } from '../src/importDoc.ts'
import { readReadingFace, readingFaceCss } from '../src/readerFonts.ts'

const win = new JSDOM('', { pretendToBeVisual: true }).window
globalThis.window = win
globalThis.document = win.document
globalThis.btoa = (value) => Buffer.from(value, 'binary').toString('base64')
test.after(() => win.close())

const png = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='),
  (ch) => ch.charCodeAt(0),
)

test('阅读字体偏好只接受已知字体，楷体使用内置文楷', () => {
  assert.equal(readReadingFace('kai'), 'kai')
  assert.equal(readReadingFace('comic'), 'auto')
  assert.match(readingFaceCss('kai'), /CNKai/)
  assert.match(readingFaceCss('sans'), /Noto Sans CJK SC/)
})

test('备份预检列出文档、图片和标题，拒绝损坏文件', async () => {
  const item = {
    id: 'doc1',
    kind: 'doc',
    title: '海边笔记',
    body: '',
    created: 1,
    time: 1,
    folder: '',
    tags: [],
    star: false,
    deleted: 0,
    archived: false,
    mode: 'rich',
    tasks: [],
    assets: { 'pic.webp': 'data:image/webp;base64,UklGRg==' },
  }
  const file = new File(
    [JSON.stringify({ app: 'cloudnotes', version: 1, items: [item] })],
    'backup.json',
    { type: 'application/json' },
  )
  const { preview } = await inspectBackup(file)
  assert.equal(preview.count, 1)
  assert.equal(preview.docs, 1)
  assert.equal(preview.images, 1)
  assert.deepEqual(preview.titles, ['海边笔记'])
  await assert.rejects(inspectBackup(new File(['{}'], 'bad.json')), /备份文件/)
})

test('带图片的 Markdown ZIP 可以导回正文和附件', async () => {
  const zip = zipSync({
    '海边.md': strToU8('# 海边\n\n![灯塔](assets/tower.png)\n'),
    'assets/tower.png': png,
    '../escape.png': png,
  })
  const imported = await readImportedDoc(new File([zip], '海边.zip', { type: 'application/zip' }))
  assert.equal(imported.title, '海边')
  assert.match(imported.body, /assets\/tower\.png/)
  assert.match(imported.assets['tower.png'], /^data:image\/png;base64,/)
  const plain = await readImportedDoc(new File(['一段文字'], '随手.txt', { type: 'text/plain' }))
  assert.equal(plain.title, '随手')
  assert.equal(plain.body, '一段文字')
})

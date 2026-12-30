import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import { logo, renderIcon, windowsIcon } from '../scripts/icons.mjs'

test('iOS 和 PWA 自适应图标铺满底色，macOS 图标留出透明边距', () => {
  for (const format of ['ios', 'maskable', 'mac', 'rounded']) {
    const image = renderIcon(128, format)
    assert.equal(image.width, 128)
    assert.equal(image.height, 128)
    const rgba = image.pixels
    if (format === 'ios' || format === 'maskable') {
      for (let i = 3; i < rgba.length; i += 4) assert.equal(rgba[i], 255)
    } else {
      assert.equal(rgba[3], 0)
      assert.equal(rgba[4 * (64 * 128 + 4) + 3], format === 'mac' ? 0 : 255)
    }
    assert.equal(rgba[4 * (64 * 128 + 64) + 3], 255)
  }
  const manifest = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8'))
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable' && icon.src === '/maskable.png'))
  assert.notDeepEqual(renderIcon(96, 'ios').asPng(), renderIcon(96, 'maskable').asPng())
})

test('ICO 中的每个尺寸均有可读取的 PNG 和正确的目录偏移', () => {
  const bytes = windowsIcon()
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  assert.equal(bytes.readUInt32LE(), 65536)
  assert.equal(bytes.readUInt16LE(4), sizes.length)
  let offset = 6 + 16 * sizes.length
  for (const [i, size] of sizes.entries()) {
    const pos = 6 + 16 * i
    assert.equal(bytes[pos] || 256, size)
    assert.equal(bytes[pos + 1] || 256, size)
    assert.equal(bytes.readUInt32LE(pos + 12), offset)
    const end = offset + bytes.readUInt32LE(pos + 8)
    assert.deepEqual(bytes.subarray(offset, end), renderIcon(size).asPng())
    offset = end
  }
  assert.equal(offset, bytes.length)
})

test('Android 彩色和单色图标与 SVG 主图一致，支持系统主题图标', () => {
  const paths = (source) =>
    Array.from(new DOMParser().parseFromString(source, 'application/xml').getElementsByTagName('path'))
  const expected = paths(logo)
  for (const mono of [false, true]) {
    const xml = readFileSync('android/res/drawable/' + (mono ? 'book_mono' : 'book') + '.xml', 'utf8')
    const vectors = paths(xml)
    assert.deepEqual(
      vectors.map((e) => e.getAttribute('android:pathData')),
      expected
        .filter((e) => !mono || e.getAttribute('fill') !== 'url(#silk)')
        .map((e) => e.getAttribute('d')),
    )
    if (mono) assert.ok(vectors.every((e) => e.getAttribute('android:fillColor') === '#FFFFFF'))
  }
  const adaptive = readFileSync('android/res/mipmap-anydpi-v33/ic_launcher.xml', 'utf8')
  assert.match(adaptive, /<monochrome android:drawable="@drawable\/book_mono"/)
})

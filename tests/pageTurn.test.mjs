import test from 'node:test'
import assert from 'node:assert/strict'
import {
  preference,
  watchReadingArea,
  turnModes,
  turnEffects,
  tapDirection,
  tapAction,
  indexText,
  dragDistance,
  swipeDirection,
  pageAtRatio,
  stepPage,
  firstAtOrAfter,
  columnOf,
} from '../src/pageTurn.ts'

test('点击翻页保留中间阅读区域，边缘与正文外点击互不混淆', () => {
  assert.deepEqual(
    [-1, 0, 80, 148, 220, 300, 359, 371].map((x) => tapDirection(x, 360)),
    [0, -1, -1, 0, 0, 1, 1, 0],
  )
  assert.equal(tapDirection(0, 0), 0)
})
test('四种阅读模式下轻点中央开关工具栏，边缘遵守点按偏好', () => {
  for (const mode of turnModes) {
    for (const alsoTap of [false, true]) {
      const tap = (x) => tapAction(x, 400, mode, alsoTap)
      const turns = mode === 'tap' || (mode !== 'scroll' && alsoTap)
      assert.equal(tap(200), 'tools')
      assert.equal(tap(144), 'tools')
      assert.equal(tap(256), 'tools')
      assert.equal(tap(143), turns ? -1 : null)
      assert.equal(tap(257), turns ? 1 : null)
      assert.equal(tap(-2), null)
      assert.equal(tap(450), null)
      assert.equal(tapAction(0, 0, mode, alsoTap), null)
    }
  }
})

test('章节移到页边后，旧书签和新进度仍指向同一段正文', (t) => {
  const heading = '第九章　遥远的灯塔'
  const paragraph = { closest: () => null }
  const nodes = ['岸边的一座灯塔，', '天色已晚，潮水退去。'].map((data) => ({
    data,
    length: data.length,
    parentElement: paragraph,
  }))
  const index = nodes[0].length + 2
  let offset = 0
  const bounds = { getBoundingClientRect: () => ({ left: index, top: index * 10 }) }
  globalThis.NodeFilter = { SHOW_TEXT: 4 }
  globalThis.document = {
    createTreeWalker: () => {
      let i = 0
      return { nextNode: () => nodes[i++] }
    },
    createRange: () => ({
      setStart: (node, start) => {
        offset = (node === nodes[0] ? 0 : nodes[0].length) + start
      },
      setEnd() {},
      getBoundingClientRect: () => ({ left: offset, width: 0.5, top: offset * 10 }),
    }),
  }
  t.after(() => {
    delete globalThis.document
    delete globalThis.NodeFilter
  })
  const text = indexText({ parentElement: bounds }, heading.length)
  const anchor = index + heading.length
  assert.equal(text.firstVisible(bounds, true), anchor)
  assert.equal(text.firstVisible(bounds, false), anchor)
  assert.equal(text.rectAt(anchor).left, index)
  assert.equal(text.excerpt(anchor), '已晚，潮水退去。')
  assert.equal(text.rectAt(0).left, 0)
  assert.ok(text.excerpt(0).startsWith('岸边'))
  assert.equal(text.firstVisible({ getBoundingClientRect: () => ({ top: 0 }) }, false), 0)
})

test('左右、上下手势分别判定方向，忽略斜滑、短抖动和关闭滑动后的输入', () => {
  const turn = (mode, x, y, time = 350) =>
    swipeDirection(dragDistance(mode, x, y), mode === 'vertical' ? 740 : 360, time)
  for (const sign of [-1, 1]) {
    assert.equal(turn('horizontal', sign * 120, 20), -sign)
    assert.equal(turn('vertical', 20, sign * 142), -sign)
    assert.equal(turn('vertical', sign * 110, 5), 0)
    assert.equal(turn('horizontal', 4, sign * 190), 0)
    for (const mode of turnModes) {
      assert.equal(turn(mode, sign * 81, sign * 91), 0)
      assert.equal(turn(mode, sign * 7, 0, 20), 0)
    }
  }
  assert.equal(turn('horizontal', -30, 1, 128), 1)
  assert.equal(turn('horizontal', -30, 1, 480), 0)
  assert.equal(turn('tap', 200, 2), 0)
  assert.equal(turn('scroll', 0, 200), 0)
})
test('快速翻页按顺序跨章，逆向回到上一章最后一页，全书两端停止', () => {
  const counts = [1, 2, 1, 8, 3]
  const positions = counts.flatMap((count, index) =>
    Array.from({ length: count }, (_, page) => ({ index, page })),
  )
  for (const [at, { index, page }] of positions.entries()) {
    for (const step of [-1, 1]) {
      const next = stepPage(index, counts.length, { page, pages: counts[index] }, step)
      if (next?.page === -1) next.page = counts[next.index] - 1
      assert.deepEqual(next, positions[at + step] ?? null)
    }
  }
})
test('旧进度映射到新分页，字号变化后以实际文字的位置为准', () => {
  for (let count = 1; count < 50; count++) {
    for (let page = 0; page < count; page++)
      assert.equal(pageAtRatio(page / Math.max(1, count - 1), count), page)
  }
  const article = { getBoundingClientRect: () => ({ left: -640, width: 320 }) }
  assert.equal(columnOf(article, { left: 20, width: 19 }, 4), 2)
  assert.equal(columnOf(article, { left: 357, width: 18 }, 4), 3)
  assert.equal(columnOf(article, { left: -640, width: 18 }, 4), 0)
  let calls = 0
  assert.equal(
    firstAtOrAfter(30000, (offset) => {
      calls++
      return offset >= 23798
    }),
    23798,
  )
  assert.ok(calls <= 16)
  assert.equal(
    firstAtOrAfter(20, () => false),
    20,
  )
})
test('记住有效的翻页方式和过渡，历史无效配置回到安全默认值', () => {
  for (const m of turnModes) assert.equal(preference(turnModes, m, 'horizontal'), m)
  for (const fx of turnEffects) assert.equal(preference(turnEffects, fx, 'cover'), fx)
  assert.equal(preference(turnModes, null, 'horizontal'), 'horizontal')
  assert.equal(preference(turnEffects, 'other', 'cover'), 'cover')
})

function viewport(t, { supports = false, height = 770, width = 360, collapsed = false } = {}) {
  const device = Object.assign(new EventTarget(), {
    innerHeight: height,
    CSS: { supports: () => supports },
    visualViewport: Object.assign(new EventTarget(), { height, scale: 1 }),
  })
  globalThis.window = device
  globalThis.document = new EventTarget()
  const dialog = { style: { height: '' } }
  const pane = {
    clientWidth: width,
    get clientHeight() {
      const cssHeight = parseInt(dialog.style.height) || (collapsed ? 76 : device.innerHeight)
      return this.clientWidth ? Math.max(0, cssHeight - 76) : 0
    },
  }
  const sizes = []
  const stop = watchReadingArea(dialog, pane, () => sizes.push([pane.clientWidth, pane.clientHeight]))
  t.after(() => {
    stop()
    delete globalThis.window
    delete globalThis.document
  })
  return { device, dialog, pane, sizes, stop }
}

test('旧安卓 WebView 不支持 dvh 时留出完整正文，旋转和恢复后按可见高度重排', (t) => {
  const { device, pane, sizes, stop } = viewport(t, { collapsed: true })
  assert.deepEqual(sizes, [[360, 694]])
  pane.clientWidth = 770
  device.innerHeight = 360
  device.visualViewport.height = 360
  device.dispatchEvent(new Event('resize'))
  device.visualViewport.dispatchEvent(new Event('resize'))
  assert.deepEqual(sizes, [
    [360, 694],
    [770, 284],
  ])
  device.visualViewport.height = 310
  device.visualViewport.dispatchEvent(new Event('resize'))
  assert.deepEqual(sizes.at(-1), [770, 234])
  stop()
  device.visualViewport.height = 290
  device.dispatchEvent(new Event('pageshow'))
  device.visualViewport.dispatchEvent(new Event('resize'))
  assert.equal(sizes.length, 3)
})

test('支持 dvh 但正文为零时修正高度，隐藏期间不触发错误的分页进度', (t) => {
  const { pane, sizes, device } = viewport(t, { supports: true, collapsed: true, width: 0 })
  assert.equal(sizes.length, 0)
  pane.clientWidth = 360
  device.dispatchEvent(new Event('pageshow'))
  assert.deepEqual(sizes, [[360, 694]])
  pane.clientWidth = 0
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(sizes.length, 1)
  pane.clientWidth = 360
  document.dispatchEvent(new Event('visibilitychange'))
  assert.deepEqual(sizes, [
    [360, 694],
    [360, 694],
  ])
})

test('正常的动态视口继续交给 CSS，双指放大不修改阅读高度', (t) => {
  const { device, dialog, sizes } = viewport(t, { supports: true })
  device.visualViewport.scale = 2
  device.visualViewport.height = 385
  device.visualViewport.dispatchEvent(new Event('resize'))
  assert.equal(dialog.style.height, '')
  assert.deepEqual(sizes, [[360, 694]])
})

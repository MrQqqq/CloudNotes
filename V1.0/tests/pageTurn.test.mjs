import test from 'node:test'
import assert from 'node:assert/strict'
import {
  preference,
  turnModes,
  turnEffects,
  tapDirection,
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

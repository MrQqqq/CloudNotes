export const turnModes = ['tap', 'horizontal', 'vertical', 'scroll'] as const
export type TurnMode = (typeof turnModes)[number]
export const turnEffects = ['cover', 'slide', 'fade', 'none'] as const
export type TurnEffect = (typeof turnEffects)[number]
export type Step = -1 | 1
export type View = { page: number; pages: number }

// The pane is absolutely positioned inside a flex item. In WebViews without
// dynamic viewport units, an auto-sized dialog can shrink to just its two bars.
export function watchReadingArea(dialog: HTMLDialogElement, pane: HTMLElement, reflow: () => void) {
  const viewport = window.visualViewport
  const dynamicHeight = window.CSS?.supports('height', '100dvh')
  let manual = !dynamicHeight || !!dialog.style.height
  let width = 0,
    height = 0

  function measure() {
    // Use the visible height at normal zoom. Pinch zoom should magnify the
    // current page, not change its line breaks or advance reading progress.
    const available = Math.round(
      viewport?.scale === 1 && viewport.height > 0 ? viewport.height : window.innerHeight,
    )
    if (pane.clientWidth && !pane.clientHeight && available > 0) manual = true
    if (manual && available > 0 && dialog.style.height !== available + 'px') {
      dialog.style.height = available + 'px'
    }
    const w = pane.clientWidth,
      h = pane.clientHeight
    if (w === width && h === height) return
    width = w
    height = h
    if (w > 0 && h > 0) reflow()
  }

  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
  observer?.observe(pane)
  window.addEventListener('resize', measure)
  window.addEventListener('orientationchange', measure)
  window.addEventListener('pageshow', measure)
  viewport?.addEventListener('resize', measure)
  document.addEventListener('visibilitychange', measure)
  measure()
  return () => {
    observer?.disconnect()
    window.removeEventListener('resize', measure)
    window.removeEventListener('orientationchange', measure)
    window.removeEventListener('pageshow', measure)
    viewport?.removeEventListener('resize', measure)
    document.removeEventListener('visibilitychange', measure)
  }
}

export function preference<T extends string>(options: readonly T[], raw: string | null, fallback: T): T {
  return options.find((value) => value === raw) ?? fallback
}

export function tapDirection(x: number, width: number) {
  if (width <= 0 || x < 0 || x > width) return 0
  if (x < width * 0.36) return -1
  return x > width * 0.64 ? 1 : 0
}

// A short tap in the middle always toggles the tools, including in continuous scroll.
export function tapAction(x: number, width: number, mode: TurnMode, alsoTap: boolean) {
  if (width <= 0 || x < 0 || x > width) return null
  const side = tapDirection(x, width)
  if (!side) return 'tools'
  return mode === 'tap' || (mode !== 'scroll' && alsoTap) ? side : null
}

// Return a distance along the active axis only after the gesture has a clear direction.
export function dragDistance(mode: TurnMode, dx: number, dy: number) {
  if (mode === 'tap' || mode === 'scroll') return 0
  const vertical = mode === 'vertical'
  const [along, across] = vertical ? [dy, dx] : [dx, dy]
  return Math.abs(along) > Math.max(8, 1.35 * Math.abs(across)) ? along : 0
}
export function swipeDirection(distance: number, length: number, time: number) {
  if (length <= 0) return 0
  const threshold = Math.min(76, Math.max(36, length * 0.115))
  if (Math.abs(distance) < threshold && !(time < 230 && Math.abs(distance) >= 26)) return 0
  return distance < 0 ? 1 : -1
}

export function pageAtRatio(ratio: number, pages: number) {
  return Math.max(0, Math.min(pages - 1, Math.round(ratio * (pages - 1))))
}

export function stepPage(index: number, count: number, { page, pages }: View, direction: Step) {
  const target = page + direction
  if (target >= 0 && target < pages) return { index, page: target }
  const next = index + direction
  if (next < 0 || next >= count) return null
  return { index: next, page: direction > 0 ? 0 : -1 }
}

export function firstAtOrAfter(length: number, atOrAfter: (offset: number) => boolean) {
  let low = 0,
    high = length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (atOrAfter(mid)) high = mid
    else low = mid + 1
  }
  return low
}

// Use positions in the actual rendered text. Font changes, highlights, and column
// breaks do not change these offsets. Index once per chapter, not on each gesture.
// Saved anchors in older books include the chapter heading, now outside the article.
export function indexText(article: HTMLElement, headingLength = 0) {
  const nodes: { text: Text; start: number; end: number }[] = []
  let total = 0
  const walk = document.createTreeWalker(article, NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    if (!node.length || node.parentElement?.closest('button')) continue
    nodes.push({ text: node, start: total, end: total + node.length })
    total += node.length
  }
  const range = document.createRange()
  function bodyRect(offset: number) {
    const at = Math.min(total - 1, Math.max(0, offset))
    const node = nodes[firstAtOrAfter(nodes.length, (i) => nodes[i].end > at)]
    if (!node) return article.getBoundingClientRect()
    range.setStart(node.text, at - node.start)
    range.setEnd(node.text, at - node.start + 1)
    return range.getBoundingClientRect()
  }
  function firstVisible(pane: HTMLElement, paged: boolean) {
    const bounds = pane.getBoundingClientRect()
    const left = article.parentElement!.getBoundingClientRect().left
    const offset = firstAtOrAfter(total, (i) => {
      const r = bodyRect(i)
      return paged ? r.left + r.width / 2 >= left - 0.5 : r.top >= bounds.top - 1
    })
    const position = Math.min(offset, Math.max(0, total - 1))
    return position === 0 ? 0 : headingLength + position
  }
  function excerpt(anchor: number) {
    const offset = Math.max(0, anchor - headingLength)
    let result = ''
    for (
      let i = firstAtOrAfter(nodes.length, (j) => nodes[j].end > offset);
      i < nodes.length && result.length < 45;
      i++
    ) {
      const n = nodes[i]
      result += n.text.data.slice(Math.max(0, offset - n.start), Math.max(0, offset - n.start) + 45)
      if (n.text.parentElement?.closest('p,h1') !== nodes[i + 1]?.text.parentElement?.closest('p,h1'))
        result += ' '
    }
    return [...result.trim()].slice(0, 45).join('')
  }
  return { rectAt: (anchor: number) => bodyRect(anchor - headingLength), firstVisible, excerpt }
}

export function columnOf(article: HTMLElement, rect: DOMRect, pages: number) {
  const box = article.getBoundingClientRect()
  return Math.min(
    pages - 1,
    Math.max(0, Math.floor((rect.left + rect.width / 2 - box.left + 0.25) / Math.max(1, box.width))),
  )
}

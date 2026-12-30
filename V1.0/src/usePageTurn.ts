import { useLayoutEffect, useRef, type PointerEvent, type WheelEvent, type RefObject } from 'react'
import {
  dragDistance,
  swipeDirection,
  tapAction,
  type TurnMode,
  type TurnEffect,
  type Step,
} from './pageTurn'

type Gesture = {
  id: number
  x: number
  y: number
  time: number
  distance: number
  moved: boolean
}
const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches

// Both the outgoing and incoming text stay clipped to their own viewport.
// The toolbar, chapter controls, and selected color scheme remain stationary.
export function usePageTurn(
  pane: RefObject<HTMLElement | null>,
  mode: TurnMode,
  effect: TurnEffect,
  alsoTap: boolean,
  flip: (direction: Step) => void,
  toggleTools: () => void,
) {
  const finger = useRef<Gesture | null>(null)
  const stop = useRef(() => {})
  const wheel = useRef({ at: 0, total: 0, locked: false })
  const vertical = mode === 'vertical' || mode === 'scroll'
  const translate = (distance: number) =>
    vertical ? 'translate3d(0,' + distance + 'px,0)' : 'translate3d(' + distance + 'px,0,0)'
  const animate = () => effect !== 'none' && !reduced() && typeof pane.current?.animate === 'function'
  const extent = (el: HTMLElement) => (vertical ? el.clientHeight : el.clientWidth)
  function reset() {
    finger.current = null
    stop.current()
    if (pane.current) pane.current.style.transform = ''
  }
  useLayoutEffect(() => reset, [mode, effect])
  function rebound() {
    const el = pane.current
    if (!el?.style.transform) return
    const from = el.style.transform
    el.style.transform = ''
    if (animate()) {
      const back = el.animate([{ transform: from }, { transform: translate(0) }], {
        duration: 145,
        easing: 'ease-out',
      })
      stop.current = () => back.cancel()
    }
  }
  function transition(direction: Step) {
    const el = pane.current
    stop.current()
    if (!el || !animate()) {
      if (el) el.style.transform = ''
      return
    }
    const offset = el.style.transform || translate(0)
    el.style.transform = ''
    const distance = extent(el) * direction
    const old = el.cloneNode(true) as HTMLElement
    old.setAttribute('aria-hidden', 'true')
    old.inert = true
    old.tabIndex = -1
    old.style.pointerEvents = 'none'
    el.after(old)
    old.scrollTop = el.scrollTop
    const settings = { duration: effect === 'fade' ? 175 : 265, easing: 'cubic-bezier(.2,.72,.24,1)' }
    const shadow = vertical ? '0 4px 24px rgba(19,15,8,.24)' : '4px 0 24px rgba(19,15,8,.24)'
    let outgoing: Keyframe[], incoming: Keyframe[] | undefined
    if (effect === 'fade') {
      outgoing = [{ opacity: 1 }, { opacity: 0 }]
    } else if (effect === 'cover') {
      if (direction > 0) {
        old.style.boxShadow = shadow
        outgoing = [{ transform: offset }, { transform: translate(-distance) }]
        incoming = [
          { transform: translate(distance * 0.14), filter: 'brightness(.88)' },
          { transform: translate(0), filter: 'brightness(1)' },
        ]
      } else {
        old.style.zIndex = '-1'
        outgoing = [
          { transform: offset },
          { transform: translate(-distance * 0.14), filter: 'brightness(.88)' },
        ]
        incoming = [
          { transform: translate(distance), boxShadow: shadow },
          { transform: translate(0), boxShadow: shadow },
        ]
      }
    } else {
      const delta = offset === translate(0) ? 0 : new DOMMatrixReadOnly(offset)[vertical ? 'm42' : 'm41']
      outgoing = [{ transform: offset }, { transform: translate(-distance) }]
      incoming = [{ transform: translate(distance + delta) }, { transform: translate(0) }]
    }
    const a = old.animate(outgoing, settings)
    const b = incoming ? el.animate(incoming, settings) : undefined
    function cleanup() {
      a.onfinish = null
      old.remove()
      a.cancel()
      b?.cancel()
      stop.current = () => {}
    }
    stop.current = cleanup
    a.onfinish = cleanup
  }
  function onPointerDown(e: PointerEvent<HTMLElement>) {
    if (!e.isPrimary || finger.current) {
      finger.current = null
      rebound()
      return
    }
    if (
      e.button !== 0 ||
      e.ctrlKey ||
      e.shiftKey ||
      e.metaKey ||
      (e.target as HTMLElement).closest('button,a,input') ||
      window.getSelection()?.toString()
    )
      return
    stop.current()
    finger.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      time: e.timeStamp,
      distance: 0,
      moved: false,
    }
    if (mode !== 'scroll' && e.pointerType !== 'mouse') e.currentTarget.setPointerCapture(e.pointerId)
  }
  function onPointerMove(e: PointerEvent<HTMLElement>) {
    const g = finger.current
    if (!g || g.id !== e.pointerId) return
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y
    if (Math.hypot(dx, dy) > 9) g.moved = true
    if (!g.moved || mode === 'scroll') return
    if (window.getSelection()?.toString()) {
      finger.current = null
      rebound()
      return
    }
    g.distance = dragDistance(mode, dx, dy)
    if (!animate() || effect === 'fade') return
    const shift = 64 * Math.tanh(g.distance / 190)
    e.currentTarget.style.transform = translate(shift)
  }
  function onPointerUp(e: PointerEvent<HTMLElement>) {
    const g = finger.current
    finger.current = null
    if (!g || g.id !== e.pointerId || window.getSelection()?.toString()) {
      rebound()
      return
    }
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y,
      elapsed = e.timeStamp - g.time
    const el = e.currentTarget
    const action =
      !g.moved && Math.hypot(dx, dy) <= 9 && elapsed < 420
        ? tapAction(e.clientX - el.getBoundingClientRect().left, el.clientWidth, mode, alsoTap)
        : swipeDirection(dragDistance(mode, dx, dy), extent(el), elapsed)
    if (action === 'tools') toggleTools()
    else if (action) flip(action)
    rebound()
  }
  function onPointerCancel() {
    finger.current = null
    rebound()
  }
  function onWheel(e: WheelEvent<HTMLElement>) {
    if (mode === 'scroll' || e.ctrlKey || window.getSelection()?.toString()) return
    const w = wheel.current
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (e.timeStamp - w.at > 165 || w.total * delta < 0) {
      w.total = 0
      w.locked = false
    }
    w.at = e.timeStamp
    if (w.locked) return
    w.total += delta * (e.deltaMode === 0 ? 1 : 40)
    if (Math.abs(w.total) >= 48) {
      w.locked = true
      flip(w.total > 0 ? 1 : -1)
    }
  }
  return {
    transition,
    reset,
    events: {
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onLostPointerCapture: onPointerCancel,
      onPointerLeave: (e: PointerEvent<HTMLElement>) => {
        if (e.pointerType === 'mouse') onPointerCancel()
      },
      onWheel,
    },
  }
}

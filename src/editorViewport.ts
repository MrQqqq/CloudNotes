import { useEffect, type RefObject } from 'react'

export function visualBox() {
  const viewport = window.visualViewport
  const height = Math.round(viewport?.height || window.innerHeight)
  const offset = Math.round(viewport?.offsetTop || 0)
  const keyboard = Math.max(0, Math.round(window.innerHeight - height - offset))
  return { height, offset, keyboard, open: keyboard > 80 }
}

export function applyEditorViewport() {
  const box = visualBox()
  const root = document.documentElement
  root.style.setProperty('--vv-height', box.height + 'px')
  root.style.setProperty('--vv-offset', box.offset + 'px')
  root.style.setProperty('--keyboard-inset', box.keyboard + 'px')
  root.classList.toggle('keyboard-open', box.open)
  return box
}

function revealCaret(root: HTMLElement | null, visibleBottom: number) {
  const selection = window.getSelection()
  if (!selection?.rangeCount) return
  const rect = selection.getRangeAt(0).getBoundingClientRect()
  if (!rect.height && !rect.width) return
  const scroller =
    root?.querySelector<HTMLElement>('.writing-area, .team-paper, .writer-body') || root
  if (!scroller) return
  if (rect.bottom > visibleBottom - 24) scroller.scrollTop += rect.bottom - visibleBottom + 48
  else if (rect.top < 72) scroller.scrollTop -= 72 - rect.top
}

export function useEditorViewport(root: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const update = () => {
      const box = applyEditorViewport()
      if (box.open) revealCaret(root.current, box.offset + box.height)
    }
    update()
    const viewport = window.visualViewport
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    viewport?.addEventListener('resize', update)
    viewport?.addEventListener('scroll', update)
    document.addEventListener('selectionchange', update)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
      viewport?.removeEventListener('resize', update)
      viewport?.removeEventListener('scroll', update)
      document.removeEventListener('selectionchange', update)
      document.documentElement.classList.remove('keyboard-open')
    }
  }, [root])
}

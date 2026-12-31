export type FloatMenuState = {
  open: boolean
  index: number
  query: string
  from: number
  to: number
}

export function emptyMenu(): FloatMenuState {
  return { open: false, index: 0, query: '', from: 0, to: 0 }
}

export function placeMenu(menu: HTMLElement, view: { coordsAtPos: (pos: number) => { left: number; bottom: number } }, pos: number) {
  const coords = view.coordsAtPos(pos)
  const width = Math.min(320, window.innerWidth - 16)
  const left = Math.max(8, Math.min(coords.left, window.innerWidth - width - 8))
  const top = Math.min(coords.bottom + 6, window.innerHeight - 12)
  menu.style.left = left + 'px'
  menu.style.top = top + 'px'
  menu.style.width = width + 'px'
}

export function moveIndex(index: number, delta: number, length: number) {
  if (!length) return 0
  return (index + delta + length) % length
}

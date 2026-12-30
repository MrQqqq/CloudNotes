import { useEffect, useLayoutEffect, useState, useRef, useId, type KeyboardEvent } from 'react'
import { Check, type LucideIcon } from 'lucide-react'

export type Command = {
  name: string
  icon: LucideIcon
  run: () => unknown
  active?: boolean
  disabled?: boolean
  shortcut?: string
  value?: string
  danger?: boolean
}
export type Group = { label?: string; compact?: boolean; commands: Command[] }
export type Menu = { name: string; groups: Group[] }

export function CommandBar({ menus }: { menus: Menu[] }) {
  const [index, open] = useState(-1)
  const id = useId()
  const bar = useRef<HTMLDivElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const trigger = (n: number) => bar.current?.querySelectorAll<HTMLButtonElement>('[aria-haspopup="menu"]')[n]
  const entries = () =>
    Array.from(panel.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') || [])
  const keyboard = useRef<'' | 'start' | 'end'>('')
  const hovered = useRef(-1)
  const current = menus[index]
  function choose(n: number, key: typeof keyboard.current = '') {
    hovered.current = -1
    keyboard.current = key
    open(n)
  }
  function close(restore = false) {
    if (restore) trigger(index)?.focus({ preventScroll: true })
    open(-1)
  }
  useLayoutEffect(() => {
    const button = trigger(index),
      popup = panel.current
    if (!button || !popup) return
    const place = () => {
      const anchor = button.getBoundingClientRect()
      const width = document.documentElement.clientWidth
      const left =
        width < 600
          ? (width - popup.offsetWidth) / 2
          : Math.max(8, Math.min(anchor.left, width - popup.offsetWidth - 10))
      const bounds = bar.current!.getBoundingClientRect()
      const available = window.innerHeight - anchor.bottom - 16
      const flip = available < 220 && anchor.top > available
      popup.style.left = left - bounds.left + 'px'
      popup.style.maxHeight = Math.max(100, flip ? anchor.top - 18 : available) + 'px'
      popup.style.bottom = flip ? bounds.bottom - anchor.top + 5 + 'px' : 'auto'
      popup.style.top = flip ? 'auto' : anchor.bottom - bounds.top + 5 + 'px'
    }
    place()
    if (keyboard.current) {
      entries()
        .at(keyboard.current === 'end' ? -1 : 0)
        ?.focus()
      keyboard.current = ''
    }
    const outside = (e: Event) => {
      if (!bar.current?.contains(e.target as Node)) open(-1)
    }
    const keydown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close(true)
        return
      }
      // A pointer click keeps the text selection in the editor. Hand the first
      // arrow key to the visible menu before the editor moves the cursor.
      if (bar.current?.contains(e.target as Node)) return
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        entries()
          .at(e.key === 'ArrowUp' ? -1 : 0)
          ?.focus()
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        choose((index + (e.key === 'ArrowLeft' ? -1 : 1) + menus.length) % menus.length, 'start')
      } else {
        if (!['Control', 'Alt', 'Meta', 'Shift'].includes(e.key)) open(-1)
        return
      }
      e.preventDefault()
      e.stopPropagation()
    }
    document.addEventListener('pointerdown', outside, true)
    document.addEventListener('focusin', outside, true)
    document.addEventListener('keydown', keydown, true)
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('focusin', outside, true)
      document.removeEventListener('keydown', keydown, true)
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [index])

  function keys(e: KeyboardEvent, n: number, inPanel = false) {
    const items = entries()
    const i = items.indexOf(document.activeElement as HTMLButtonElement)
    if (e.key === 'Tab') {
      open(-1)
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const next = (n + (e.key === 'ArrowLeft' ? -1 : 1) + menus.length) % menus.length
      trigger(next)?.focus()
      if (index >= 0) choose(next, 'start')
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      if (inPanel) {
        const pos =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? items.length - 1
              : (i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length
        items[pos]?.focus()
      } else if (n === index) items.at(e.key === 'ArrowUp' ? -1 : 0)?.focus()
      else choose(n, e.key === 'ArrowUp' ? 'end' : 'start')
    } else return
    e.preventDefault()
    e.stopPropagation()
  }

  return (
    <div className="command-bar" ref={bar}>
      <div role="menubar" className="command-tabs" aria-label="文档编辑菜单">
        {menus.map((menu, i) => (
          <button
            key={menu.name}
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={index === i}
            aria-controls={index === i ? id : undefined}
            onPointerEnter={(e) => {
              if (e.pointerType === 'mouse' && index >= 0 && index !== i) {
                choose(i)
                hovered.current = i
              }
            }}
            onMouseDown={(e) => e.preventDefault()}
            onKeyDown={(e) => keys(e, i)}
            onClick={(e) => {
              if (index !== i) choose(i, e.detail === 0 ? 'start' : '')
              else if (hovered.current === i) hovered.current = -1
              else close()
            }}
          >
            {menu.name}
          </button>
        ))}
      </div>
      {current && (
        <div
          className="command-popup"
          key={current.name}
          ref={panel}
          id={id}
          role="menu"
          aria-label={current.name}
          onKeyDown={(e) => keys(e, index, true)}
        >
          {current.groups
            .filter((g) => g.commands.length > 0)
            .map((group, i) => (
              <div key={i} className="command-group" role="group" aria-label={group.label}>
                {group.label && <div className="command-label">{group.label}</div>}
                <div className={group.compact ? 'command-grid' : ''}>
                  {group.commands.map(
                    ({ name, icon: Icon, active, run, shortcut, disabled, danger, value }) => (
                      <button
                        key={name}
                        className={danger ? 'danger' : ''}
                        aria-label={name}
                        type="button"
                        title={name}
                        role={active === undefined ? 'menuitem' : 'menuitemcheckbox'}
                        aria-checked={active}
                        tabIndex={-1}
                        disabled={disabled}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => {
                          close()
                          run()
                        }}
                      >
                        <Icon />
                        <span>{name}</span>
                        {value && <small>{value}</small>}
                        {active && !group.compact ? (
                          <Check className="command-tick" />
                        ) : (
                          shortcut && <kbd>{shortcut}</kbd>
                        )}
                      </button>
                    ),
                  )}
                </div>
              </div>
            ))}
        </div>
      )}
    </div>
  )
}

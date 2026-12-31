import { Extension, type Editor } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { insertCallout } from './calloutExtension.ts'
import { emptyMenu, moveIndex, placeMenu, type FloatMenuState } from './floatMenu.ts'
import { filterSlashCommands, slashItems, type SlashItem } from './slashItems.ts'

const slashKey = new PluginKey<FloatMenuState>('slashCommand')

function slashQuery(view: EditorView) {
  const { $from, empty } = view.state.selection
  if (!empty || !$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') return
  const text = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
  const match = /(?:^|\s)\/([^\n]*)$/.exec(text)
  if (!match) return
  const slashAt = text.lastIndexOf('/')
  return {
    query: match[1],
    from: $from.start() + slashAt,
    to: $from.pos,
  }
}

function applySlash(editor: Editor, item: SlashItem) {
  const chain = editor.chain().focus()
  if (item.id === 'h1') chain.setHeading({ level: 1 }).run()
  else if (item.id === 'h2') chain.setHeading({ level: 2 }).run()
  else if (item.id === 'h3') chain.setHeading({ level: 3 }).run()
  else if (item.id === 'bullet') chain.toggleBulletList().run()
  else if (item.id === 'ordered') chain.toggleOrderedList().run()
  else if (item.id === 'task') chain.toggleTaskList().run()
  else if (item.id === 'callout') insertCallout(editor, 'info')
  else if (item.id === 'code') chain.toggleCodeBlock().run()
  else if (item.id === 'table') chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()
  else if (item.id === 'quote') chain.toggleBlockquote().run()
  else if (item.id === 'divider') chain.setHorizontalRule().run()
  else if (item.id === 'wiki') chain.insertContent('[[').run()
}

function renderSlashMenu(menu: HTMLElement, items: SlashItem[], index: number, pick: (item: SlashItem) => void) {
  menu.replaceChildren()
  const title = document.createElement('div')
  title.className = 'float-menu-title'
  title.textContent = items.length ? '插入块' : '没有匹配的指令'
  menu.append(title)
  items.forEach((item, i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'float-menu-item' + (i === index ? ' active' : '')
    button.setAttribute('aria-selected', i === index ? 'true' : 'false')
    const name = document.createElement('strong')
    name.textContent = item.title
    const hint = document.createElement('small')
    hint.textContent = item.hint
    button.append(name, hint)
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      pick(item)
    })
    menu.append(button)
  })
}

export const SlashCommand = Extension.create({
  name: 'slashCommand',
  addProseMirrorPlugins() {
    const editor = this.editor
    let menu: HTMLDivElement | undefined
    const close = () => {
      menu?.remove()
      menu = undefined
    }
    const choose = (view: EditorView, item: SlashItem, from: number, to: number) => {
      view.dispatch(view.state.tr.delete(from, to))
      applySlash(editor, item)
      close()
    }
    return [
      new Plugin<FloatMenuState>({
        key: slashKey,
        state: {
          init: emptyMenu,
          apply(tr, value, _old, next) {
            const meta = tr.getMeta(slashKey) as (FloatMenuState & { dismissed?: boolean }) | undefined
            const found = slashQuery({ state: next } as EditorView)
            if (meta?.dismissed) return { ...emptyMenu(), query: found?.query || '', from: found?.from || 0 }
            if (meta) return { ...meta, from: tr.mapping.map(meta.from), to: tr.mapping.map(meta.to) }
            if (!found) return emptyMenu()
            if (!value.open && value.from === found.from && value.query === found.query) return value
            return {
              open: true,
              query: found.query,
              from: found.from,
              to: found.to,
              index: value.open && value.query === found.query ? value.index : 0,
            }
          },
        },
        props: {
          handleKeyDown(view, event) {
            const state = slashKey.getState(view.state)
            if (!state?.open) return false
            const items = filterSlashCommands(state.query)
            if (event.key === 'Escape') {
              view.dispatch(
                view.state.tr.delete(state.from, state.to).setMeta(slashKey, { ...emptyMenu(), dismissed: true }),
              )
              close()
              return true
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              const index = moveIndex(state.index, event.key === 'ArrowDown' ? 1 : -1, items.length)
              view.dispatch(view.state.tr.setMeta(slashKey, { ...state, index }))
              return true
            }
            if (event.key === 'Enter' && items[state.index]) {
              event.preventDefault()
              choose(view, items[state.index], state.from, state.to)
              return true
            }
            return false
          },
        },
        view() {
          return {
            update(view) {
              const next = slashKey.getState(view.state) || emptyMenu()
              if (!next.open) {
                close()
                return
              }
              const items = filterSlashCommands(next.query)
              if (!menu) {
                menu = document.createElement('div')
                menu.className = 'float-menu slash-menu'
                menu.setAttribute('role', 'listbox')
                menu.setAttribute('aria-label', '斜杠指令')
                document.body.append(menu)
              }
              renderSlashMenu(menu, items, Math.min(next.index, Math.max(0, items.length - 1)), (item) =>
                choose(view, item, next.from, next.to),
              )
              placeMenu(menu, view, next.to)
            },
            destroy: close,
          }
        },
      }),
    ]
  },
})

export { filterSlashCommands, slashItems }

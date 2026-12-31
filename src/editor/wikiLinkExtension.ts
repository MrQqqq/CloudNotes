import { Node, mergeAttributes } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { emptyMenu, moveIndex, placeMenu, type FloatMenuState } from './floatMenu.ts'
import { noteTitle, parseWikiInner, resolveWikiTarget, searchNotes, wikiMarkup, type NoteRef } from './wikiLink.ts'

export type WikiLinkOptions = {
  notes: () => NoteRef[]
  excludeId: () => string
  onOpen: (id: string) => void
}

const wikiKey = new PluginKey<FloatMenuState>('wikiLinkMenu')

function liveNotes(options: WikiLinkOptions) {
  return options.notes()
}

function wikiQuery(view: EditorView) {
  const { $from, empty } = view.state.selection
  if (!empty || !$from.parent.isTextblock || $from.parent.type.name === 'codeBlock') return
  const text = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
  const match = /\[\[([^\]\n]*)$/.exec(text)
  if (!match) return
  return {
    query: match[1],
    from: $from.start() + match.index,
    to: $from.pos,
  }
}

function renderWikiMenu(
  menu: HTMLElement,
  items: NoteRef[],
  index: number,
  pick: (note: NoteRef) => void,
) {
  menu.replaceChildren()
  const title = document.createElement('div')
  title.className = 'float-menu-title'
  title.textContent = items.length ? '链接到笔记' : '没有匹配的笔记'
  menu.append(title)
  items.forEach((note, i) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'float-menu-item' + (i === index ? ' active' : '')
    button.setAttribute('aria-selected', i === index ? 'true' : 'false')
    const name = document.createElement('strong')
    name.textContent = noteTitle(note)
    const meta = document.createElement('small')
    meta.textContent = note.kind === 'memo' ? '收件箱' : '普通文档'
    button.append(name, meta)
    button.addEventListener('mousedown', (event) => {
      event.preventDefault()
      pick(note)
    })
    menu.append(button)
  })
}

export const WikiLink = Node.create<WikiLinkOptions>({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addOptions() {
    return {
      notes: () => [],
      excludeId: () => '',
      onOpen: () => {},
    }
  },
  addAttributes() {
    return {
      id: { default: '' },
      title: { default: '' },
      label: { default: '' },
    }
  },
  parseHTML() {
    return [
      {
        tag: 'a[data-note]',
        getAttrs: (el) => {
          const id = el.getAttribute('data-note') || ''
          const label = el.textContent || ''
          return { id, title: label, label }
        },
      },
      {
        tag: 'span[data-wiki]',
        getAttrs: (el) => parseWikiInner(el.getAttribute('data-wiki') || el.textContent || ''),
      },
    ]
  },
  renderHTML({ node }) {
    const label = node.attrs.label || node.attrs.title || '内部链接'
    return [
      'a',
      mergeAttributes({
        class: 'wiki-link',
        'data-note': node.attrs.id || '',
        href: node.attrs.id ? '#note/' + node.attrs.id : '#note',
      }),
      label,
    ]
  },
  parseMarkdown(token) {
    return { type: 'wikiLink', attrs: { id: token.id || '', title: token.title || '', label: token.label || '' } }
  },
  renderMarkdown(node) {
    return wikiMarkup({
      id: String(node.attrs?.id || ''),
      title: String(node.attrs?.title || ''),
      label: String(node.attrs?.label || ''),
    })
  },
  markdownTokenizer: {
    name: 'wikiLink',
    level: 'inline',
    start: (src) => src.indexOf('[['),
    tokenize(src) {
      const match = /^\[\[([^\]\n]+)\]\]/.exec(src)
      if (!match) return
      const parsed = parseWikiInner(match[1])
      return { type: 'wikiLink', raw: match[0], ...parsed, text: parsed.label }
    },
  },
  addProseMirrorPlugins() {
    const options = this.options
    let menu: HTMLDivElement | undefined
    const close = () => {
      menu?.remove()
      menu = undefined
    }
    const insert = (view: EditorView, note: NoteRef, from: number, to: number) => {
      const label = noteTitle(note)
      const node = view.state.schema.nodes.wikiLink.create({ id: note.id, title: label, label })
      view.dispatch(view.state.tr.replaceWith(from, to, node).scrollIntoView())
      view.focus()
      close()
    }
    return [
      new Plugin<FloatMenuState>({
        key: wikiKey,
        state: {
          init: emptyMenu,
          apply(tr, value, _old, next) {
            const meta = tr.getMeta(wikiKey) as (FloatMenuState & { dismissed?: boolean }) | undefined
            const found = wikiQuery({ state: next } as EditorView)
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
          handleClick(_view, _pos, event) {
            const target = (event.target as HTMLElement | null)?.closest?.('a.wiki-link, a[data-note]')
            if (!target) return false
            const id = target.getAttribute('data-note') || ''
            const found = id
              ? resolveWikiTarget({ id }, liveNotes(options))
              : resolveWikiTarget({ title: target.textContent || '', label: target.textContent || '' }, liveNotes(options))
            if (!found) return false
            event.preventDefault()
            options.onOpen(found.id)
            return true
          },
          handleKeyDown(view, event) {
            const state = wikiKey.getState(view.state)
            if (!state?.open) return false
            const items = searchNotes(state.query, liveNotes(options), options.excludeId())
            if (event.key === 'Escape') {
              view.dispatch(
                view.state.tr.delete(state.from, state.to).setMeta(wikiKey, { ...emptyMenu(), dismissed: true }),
              )
              close()
              return true
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              const index = moveIndex(state.index, event.key === 'ArrowDown' ? 1 : -1, items.length)
              view.dispatch(view.state.tr.setMeta(wikiKey, { ...state, index }))
              return true
            }
            if (event.key === 'Enter' && items[state.index]) {
              event.preventDefault()
              insert(view, items[state.index], state.from, state.to)
              return true
            }
            return false
          },
        },
        view() {
          return {
            update(view) {
              const next = wikiKey.getState(view.state) || emptyMenu()
              if (!next.open) {
                close()
                return
              }
              const items = searchNotes(next.query, liveNotes(options), options.excludeId())
              if (!menu) {
                menu = document.createElement('div')
                menu.className = 'float-menu wiki-menu'
                menu.setAttribute('role', 'listbox')
                menu.setAttribute('aria-label', '内部笔记链接')
                document.body.append(menu)
              }
              renderWikiMenu(menu, items, Math.min(next.index, Math.max(0, items.length - 1)), (note) =>
                insert(view, note, next.from, next.to),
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

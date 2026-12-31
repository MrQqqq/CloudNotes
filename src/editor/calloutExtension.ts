import { Node, mergeAttributes, type Editor } from '@tiptap/core'
import { calloutKinds, calloutLabels, matchCalloutBlock, readCalloutKind, serializeCallout, type CalloutKind } from './callout.ts'

function paintCallout(dom: HTMLElement, kind: CalloutKind) {
  dom.dataset.callout = kind
  dom.className = 'callout callout-' + kind
}

export const Callout = Node.create({
  name: 'callout',
  group: 'block',
  content: 'block+',
  defining: true,
  addAttributes() {
    return {
      kind: {
        default: 'info',
        parseHTML: (el) => readCalloutKind(el.getAttribute('data-callout')),
        renderHTML: (attrs) => ({ 'data-callout': readCalloutKind(attrs.kind) }),
      },
    }
  },
  parseHTML() {
    return [{ tag: 'aside[data-callout]' }, { tag: 'div[data-callout]' }]
  },
  renderHTML({ node, HTMLAttributes }) {
    const kind = readCalloutKind(node.attrs.kind)
    return ['aside', mergeAttributes(HTMLAttributes, { class: 'callout callout-' + kind, 'data-callout': kind }), 0]
  },
  addNodeView() {
    return ({ node, editor, getPos }) => {
      const dom = document.createElement('aside')
      paintCallout(dom, readCalloutKind(node.attrs.kind))
      const bar = document.createElement('div')
      bar.className = 'callout-bar'
      bar.contentEditable = 'false'
      const label = document.createElement('span')
      label.className = 'callout-label'
      const switcher = document.createElement('div')
      switcher.className = 'callout-switch'
      switcher.setAttribute('role', 'group')
      switcher.setAttribute('aria-label', '提示块样式')
      const paint = (kind: CalloutKind) => {
        paintCallout(dom, kind)
        label.textContent = calloutLabels[kind]
        switcher.querySelectorAll('button').forEach((button) => {
          button.setAttribute('aria-pressed', button.dataset.kind === kind ? 'true' : 'false')
        })
      }
      for (const kind of calloutKinds) {
        const button = document.createElement('button')
        button.type = 'button'
        button.dataset.kind = kind
        button.textContent = calloutLabels[kind]
        button.addEventListener('mousedown', (event) => {
          event.preventDefault()
          const pos = typeof getPos === 'function' ? getPos() : undefined
          if (typeof pos !== 'number') return
          editor.chain().command(({ tr }) => {
            tr.setNodeMarkup(pos, undefined, { kind })
            return true
          }).run()
        })
        switcher.append(button)
      }
      bar.append(label, switcher)
      const body = document.createElement('div')
      body.className = 'callout-body'
      body.dataset.placeholder = '在这里写下提示内容'
      dom.append(bar, body)
      paint(readCalloutKind(node.attrs.kind))
      return {
        dom,
        contentDOM: body,
        update(next) {
          if (next.type.name !== 'callout') return false
          paint(readCalloutKind(next.attrs.kind))
          return true
        },
      }
    }
  },
  parseMarkdown(token, helpers) {
    const kind = readCalloutKind(token.kind)
    const children = helpers.parseChildren(token.tokens || [])
    return helpers.createNode('callout', { kind }, children.length ? children : [helpers.createNode('paragraph')])
  },
  renderMarkdown(node, helpers) {
    const inner = helpers.renderChildren(node.content || [], '\n\n')
    return serializeCallout(readCalloutKind(node.attrs?.kind), inner)
  },
  markdownTokenizer: {
    name: 'callout',
    level: 'block',
    start(src) {
      const match = /(?:^|\n)\s{0,3}>\s*\[!/.exec(src)
      return match ? match.index + (match[0].startsWith('\n') ? 1 : 0) : -1
    },
    tokenize(src, _tokens, lexer) {
      const block = matchCalloutBlock(src)
      if (!block) return
      const tokens = block.body ? lexer.blockTokens(block.body) : []
      return {
        type: 'callout',
        raw: block.raw + (src[block.raw.length] === '\n' ? '\n' : ''),
        kind: block.kind,
        text: block.body,
        tokens,
      }
    },
  },
})

export function insertCallout(editor: Editor, kind: CalloutKind = 'info') {
  editor
    .chain()
    .focus()
    .insertContent({
      type: 'callout',
      attrs: { kind },
      content: [{ type: 'paragraph' }],
    })
    .run()
}

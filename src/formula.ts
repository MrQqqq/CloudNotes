import { Node } from '@tiptap/core'
import katex from 'katex'

export function encodeMath(tex: string) {
  return tex.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
export function decodeMath(text: string) {
  return text.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
}
export function mathMarkup(tex: string, display: 'inline' | 'block') {
  return '<span data-math="' + display + '">' + encodeMath(tex) + '</span>'
}

export function paintMath(el: HTMLElement, tex: string, display: boolean) {
  el.classList.toggle('block', display)
  el.dataset.math = display ? 'block' : 'inline'
  try {
    el.innerHTML = katex.renderToString(tex, { throwOnError: false, displayMode: display })
  } catch {
    el.textContent = tex
  }
}

export const math = Node.create({
  name: 'math',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      tex: { default: '' },
      display: { default: 'inline' },
    }
  },
  parseHTML() {
    return [
      {
        tag: 'span[data-math]',
        getAttrs: (el) => {
          const display = el.getAttribute('data-math') === 'block' ? 'block' : 'inline'
          return { tex: el.textContent || '', display }
        },
      },
    ]
  },
  renderHTML({ node }) {
    const display = node.attrs.display === 'block' ? 'block' : 'inline'
    return ['span', { 'data-math': display, class: 'math-formula' + (display === 'block' ? ' block' : '') }, node.attrs.tex]
  },
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement('span')
      dom.className = 'math-formula'
      const draw = (tex: string, display: string) => paintMath(dom, tex, display === 'block')
      draw(node.attrs.tex, node.attrs.display)
      return {
        dom,
        update(next) {
          if (next.type.name !== 'math') return false
          draw(next.attrs.tex, next.attrs.display)
          return true
        },
      }
    }
  },
  parseMarkdown(token) {
    return { type: 'math', attrs: { tex: token.tex, display: token.display } }
  },
  renderMarkdown(node) {
    const display = node.attrs?.display === 'block' ? 'block' : 'inline'
    return mathMarkup(String(node.attrs?.tex || ''), display)
  },
  markdownTokenizer: {
    name: 'math',
    level: 'inline',
    start: (src) => src.indexOf('<span data-math='),
    tokenize(src) {
      const match = /^<span data-math="(inline|block)">([\s\S]*?)<\/span>/.exec(src)
      if (!match || /[<>]/.test(match[2])) return
      return { type: 'math', raw: match[0], tex: decodeMath(match[2]), display: match[1] }
    },
  },
})

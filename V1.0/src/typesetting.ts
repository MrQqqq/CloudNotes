import { Mark, type Editor, type NodeConfig } from '@tiptap/core'
import Paragraph from '@tiptap/extension-paragraph'
import Heading from '@tiptap/extension-heading'

export const faces = {
  auto: { label: '默认字体', css: '', word: '' },
  sans: { label: '黑体', css: '"PingFang SC","Microsoft YaHei",sans-serif', word: 'Microsoft YaHei' },
  serif: { label: '宋体', css: '"Songti SC",SimSun,"Noto Serif SC",serif', word: 'SimSun' },
  kai: { label: '楷体', css: '"Kaiti SC",KaiTi,STKaiti,serif', word: 'KaiTi' },
  mono: { label: '等宽', css: 'Consolas,Menlo,monospace', word: 'Consolas' },
}
export type Face = keyof typeof faces
export const sizes = [0, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48]
export const alignments = ['left', 'center', 'right', 'justify'] as const
export type Layout = { align: (typeof alignments)[number]; indent: number; spacing: number }
export const defaultLayout: Layout = { align: 'left', indent: 0, spacing: 0 }
const layoutPattern = /^(left|center|right|justify)-([0-4])-(0|10|12|15|18|20|25|30)$/
export const fontPattern = /^(auto|sans|serif|kai|mono)-(0|12|14|16|18|20|24|28|32|36|48)$/
export const layoutMarker =
  /^<span data-layout="((?:left|center|right|justify)-[0-4]-(?:0|10|12|15|18|20|25|30))"><\/span>/

export function readLayout(value?: string | null): Layout | undefined {
  const m = layoutPattern.exec(value || '')
  return m ? { align: m[1] as Layout['align'], indent: +m[2], spacing: +m[3] } : undefined
}
export function layoutStyle(l: Layout) {
  return (
    'text-align:' +
    l.align +
    ';padding-left:' +
    l.indent * 2 +
    'em;' +
    (l.spacing ? 'line-height:' + l.spacing / 10 + ';' : '')
  )
}
export function readFont(value?: string | null) {
  const m = fontPattern.exec(value || '')
  return m ? { face: m[1] as Face, size: +m[2] } : undefined
}
export function fontStyle(value: string) {
  const font = readFont(value)
  if (!font) return ''
  const css = faces[font.face].css
  return (css ? 'font-family:' + css + ';' : '') + (font.size ? 'font-size:' + font.size + 'px;' : '')
}

// Markdown headings and paragraphs keep their normal syntax. A nonprinting
// prefix is emitted only for paragraphs that actually override the defaults.
function layoutExtension(): Partial<NodeConfig> {
  return {
    addAttributes() {
      return {
        ...this.parent?.(),
        layout: {
          default: null,
          parseHTML: (el) =>
            readLayout(el.getAttribute('data-layout')) ? el.getAttribute('data-layout') : null,
          renderHTML: (attrs) => {
            const l = readLayout(attrs.layout)
            return l ? { 'data-layout': attrs.layout, style: layoutStyle(l) } : {}
          },
        },
      }
    },
    parseMarkdown(token, h) {
      const tokens = token.tokens || []
      const start = tokens[0]?.raw || ''
      const second = tokens[1]?.raw || ''
      const marker = layoutMarker.exec(start + second)
      if (!marker) return this.parent!(token, h)
      const children = h.parseInline(tokens.slice(marker[0] === start ? 1 : 2))
      const attrs =
        this.name === 'heading' ? { level: token.depth, layout: marker[1] } : { layout: marker[1] }
      return h.createNode(this.name, attrs, children)
    },
    renderMarkdown(node, h, ctx) {
      const text = this.parent!(node, h, ctx)
      const layout = node.attrs?.layout
      if (!readLayout(layout)) return text
      const prefix = '<span data-layout="' + layout + '"></span>'
      return this.name === 'heading' ? text.replace(/^(#+ )/, '$1' + prefix) : prefix + text
    },
  }
}
export const writingBlocks = [Paragraph.extend(layoutExtension()), Heading.extend(layoutExtension())]

// AllSelection starts at the document root. Inspect the selected blocks, not just the cursor's parent.
function visitLayout(editor: Editor, visit: (layout: Layout, pos: number) => void) {
  const { doc, selection } = editor.state
  doc.nodesBetween(selection.from, selection.to, (node, pos) => {
    if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return
    // Table and list cells use their enclosing Markdown syntax for indentation.
    const path = doc.resolve(pos)
    if (path.depth && path.parent.type.name !== 'blockquote') return false
    visit(readLayout(node.attrs.layout) || defaultLayout, pos)
    return false
  })
}

export function selectedLayout(editor: Editor) {
  let first: Layout | undefined
  let increase = false,
    decrease = false,
    mixedAlign = false,
    mixedSpacing = false
  visitLayout(editor, (layout) => {
    first ??= layout
    increase ||= layout.indent < 4
    decrease ||= layout.indent > 0
    mixedAlign ||= first.align !== layout.align
    mixedSpacing ||= first.spacing !== layout.spacing
  })
  return first && { layout: first as Layout, increase, decrease, mixedAlign, mixedSpacing }
}

export function changeLayout(editor: Editor, patch: Partial<Layout>, relative = 0) {
  const { tr, doc } = editor.state
  visitLayout(editor, (old, pos) => {
    const node = doc.nodeAt(pos)!
    const l = { ...old, ...patch }
    l.indent = Math.max(0, Math.min(4, l.indent + relative))
    const value = [l.align, l.indent, l.spacing].join('-')
    const layout = value === 'left-0-0' ? null : value
    if (node.attrs.layout !== layout) tr.setNodeMarkup(pos, undefined, { ...node.attrs, layout })
  })
  if (tr.docChanged) editor.view.dispatch(tr)
  editor.commands.focus()
}

// A colored span can contain a font span, and vice versa. Stop at the
// matching closing tag instead of consuming the first closing span.
export function spanEnd(src: string, offset: number) {
  const tags = /<span\b[^>\n]*>|<\/span>/gi
  tags.lastIndex = offset
  let depth = 1,
    m
  while ((m = tags.exec(src))) {
    depth += m[0][1] === '/' ? -1 : 1
    if (!depth) return m.index
  }
  return -1
}
export const typography = Mark.create({
  name: 'typography',
  addAttributes() {
    return { font: { default: 'auto-0', parseHTML: (el) => el.getAttribute('data-font') } }
  },
  parseHTML() {
    return [
      { tag: 'span[data-font]', getAttrs: (el) => (readFont(el.getAttribute('data-font')) ? {} : false) },
    ]
  },
  renderHTML({ mark }) {
    return ['span', { 'data-font': mark.attrs.font, style: fontStyle(mark.attrs.font) }, 0]
  },
  parseMarkdown(token, h) {
    return h.applyMark('typography', h.parseInline(token.tokens || []), { font: token.font })
  },
  renderMarkdown(node, h) {
    return '<span data-font="' + node.attrs?.font + '">' + h.renderChildren(node) + '</span>'
  },
  markdownTokenizer: {
    name: 'typography',
    level: 'inline',
    start: (src) => src.indexOf('<span data-font='),
    tokenize(src, _tokens, lexer) {
      const open = /^<span data-font="([^"]+)">/.exec(src)
      if (!open || !readFont(open[1])) return
      const end = spanEnd(src, open[0].length)
      if (end <= open[0].length) return
      const text = src.slice(open[0].length, end)
      return {
        type: 'typography',
        raw: src.slice(0, end + 7),
        font: open[1],
        text,
        tokens: lexer.inlineTokens(text),
      }
    },
  },
})

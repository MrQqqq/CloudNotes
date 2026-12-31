import TaskItem from '@tiptap/extension-task-item'
import { renderNestedMarkdownContent } from '@tiptap/core'
import { splitAnchor } from '../shared/model.mjs'

type Token = {
  text?: string
  mainContent?: string
  tokens?: { type?: string; text?: string; raw?: string; tokens?: Token['tokens'] }[]
  checked?: boolean
  nestedTokens?: unknown[]
}

function takeAnchor(token: Token) {
  const source = token.text || token.mainContent || ''
  const parsed = splitAnchor(source)
  const next: Token = {
    ...token,
    text: parsed.raw,
    mainContent: parsed.raw,
    tokens: trimAnchorTokens(stripAnchorTokens(token.tokens, parsed.anchor)),
  }
  return { token: next, anchor: parsed.anchor }
}

function stripAnchorTokens(tokens: Token['tokens'], anchor: string): Token['tokens'] {
  if (!tokens?.length) return tokens
  return tokens
    .map((item) => {
      if (item.tokens) return { ...item, tokens: stripAnchorTokens(item.tokens, anchor) }
      const raw = item.raw || item.text || ''
      if (item.type === 'html' && splitAnchor(raw).anchor) return null
      if (anchor && splitAnchor(raw).anchor === anchor) {
        const cleaned = splitAnchor(raw).raw
        return cleaned ? { ...item, raw: cleaned, text: cleaned } : null
      }
      if (splitAnchor(raw).anchor) {
        const cleaned = splitAnchor(item.text || raw).raw
        return { ...item, raw: cleaned, text: cleaned }
      }
      return item
    })
    .filter(Boolean) as Token['tokens']
}

function trimAnchorTokens(tokens: Token['tokens']): Token['tokens'] {
  if (!tokens?.length) return tokens
  const next = tokens.map((item) => ({ ...item }))
  for (let i = next.length - 1; i >= 0; i--) {
    const item = next[i]
    if (item.tokens) {
      item.tokens = trimAnchorTokens(item.tokens)
      break
    }
    if (item.type === 'text' || item.text) {
      item.text = (item.text || '').replace(/\s+$/, '')
      item.raw = (item.raw || item.text || '').replace(/\s+$/, '')
      break
    }
  }
  return next
}

export const AnchoredTaskItem = TaskItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      anchor: {
        default: null,
        keepOnSplit: false,
        parseHTML: (element) => element.getAttribute('data-anchor'),
        renderHTML: (attributes) => (attributes.anchor ? { 'data-anchor': attributes.anchor } : {}),
      },
    }
  },
  parseMarkdown(token, helpers) {
    const extracted = takeAnchor(token as Token)
    const content = []
    if (extracted.token.tokens?.length)
      content.push(helpers.createNode('paragraph', {}, helpers.parseInline(extracted.token.tokens as never)))
    else if (extracted.token.text)
      content.push(helpers.createNode('paragraph', {}, [helpers.createNode('text', { text: extracted.token.text })]))
    else content.push(helpers.createNode('paragraph', {}, []))
    if (extracted.token.nestedTokens?.length)
      content.push(...helpers.parseChildren(extracted.token.nestedTokens as never))
    return helpers.createNode(
      'taskItem',
      { checked: extracted.token.checked || false, anchor: extracted.anchor || null },
      content,
    )
  },
  renderMarkdown(node, helpers) {
    const prefix = `- [${node.attrs?.checked ? 'x' : ' '}] `
    const markdown = renderNestedMarkdownContent(node, helpers as never, prefix, undefined, {
      indentMainContent: true,
    })
    const anchor = node.attrs?.anchor
    if (!anchor) return markdown
    return markdown.replace(/^(-\s+\[[ xX]\]\s+[^\n]*)$/m, (line) => splitAnchor(line).raw + ' <!--cn:' + anchor + '-->')
  },
})

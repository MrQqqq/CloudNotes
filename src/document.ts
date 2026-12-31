import { marked } from 'marked'
import DOMPurify from 'dompurify'
import { readFont, readLayout, fontStyle, layoutStyle } from './typesetting.ts'
import { inkColor } from './writing.ts'
import { highlightCode, highlightLanguage } from './codeHighlight.ts'
import { decorateNoteDom, prepareNoteHtmlSource } from './editor/noteMarkup.ts'

export type DocumentSource = { title: string; body: string; assets: Record<string, string> }

// Preview and export must resolve the same local attachments and never fetch external media.
export function documentBody(body: string, assets: DocumentSource['assets']) {
  const html = marked.parse(prepareNoteHtmlSource(body), { async: false, gfm: true, breaks: true })
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'p',
      'br',
      'hr',
      'pre',
      'code',
      'em',
      'u',
      'mark',
      'span',
      'sup',
      'sub',
      'strong',
      'del',
      'blockquote',
      'aside',
      'a',
      'img',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ol',
      'ul',
      'li',
      'input',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ],
    ALLOWED_ATTR: [
      'href',
      'src',
      'title',
      'alt',
      'type',
      'checked',
      'disabled',
      'start',
      'align',
      'data-ink',
      'data-font',
      'data-layout',
      'data-math',
      'data-callout',
      'data-note',
      'class',
    ],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
  })!
  fragment.querySelectorAll<HTMLElement>('[data-math]').forEach((el) => {
    if (el.tagName !== 'SPAN' || (el.dataset.math !== 'inline' && el.dataset.math !== 'block'))
      el.removeAttribute('data-math')
  })
  fragment.querySelectorAll('[src]:not(img)').forEach((el) => el.removeAttribute('src'))
  fragment.querySelectorAll<HTMLElement>('[data-ink]').forEach((el) => {
    const token = el.getAttribute('data-ink') || ''
    const color = el.tagName === 'SPAN' ? inkColor(token) : undefined
    if (!color) el.removeAttribute('data-ink')
    else if (token.startsWith('hex-')) el.style.color = color
  })
  fragment.querySelectorAll<HTMLElement>('[data-font]').forEach((el) => {
    const font = el.dataset.font!
    if (el.tagName === 'SPAN' && readFont(font)) el.style.cssText = fontStyle(font)
    else delete el.dataset.font
  })
  fragment.querySelectorAll<HTMLElement>('[data-layout]').forEach((el) => {
    const layout = el.dataset.layout!,
      l = readLayout(layout)
    const p = el.parentElement
    delete el.dataset.layout
    if (
      l &&
      el.tagName === 'SPAN' &&
      !el.childNodes.length &&
      p &&
      p.firstChild === el &&
      /^(P|H[1-6])$/.test(p.tagName)
    ) {
      p.dataset.layout = layout
      p.style.cssText = layoutStyle(l)
      el.remove()
    }
  })
  fragment.querySelectorAll<HTMLElement>('pre > code').forEach((code) => {
    const language = highlightLanguage(code.className.match(/(?:^|\s)language-([^\s]+)/i)?.[1] || '')
    const pre = code.parentElement
    if (language && pre) {
      pre.dataset.language = language
      code.dataset.language = language
    }
    code.innerHTML = highlightCode(code.textContent || '', language)
  })
  fragment.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || ''
    const name = src.slice(7)
    if (
      src.startsWith('assets/') &&
      Object.hasOwn(assets, name) &&
      /^data:image\/(?:png|webp|jpeg);base64,/.test(assets[name])
    ) {
      img.src = assets[name]
      img.dataset.attachment = name
    } else img.replaceWith(document.createTextNode('[外部图片 · ' + (img.alt || '未加载') + ']'))
  })
  fragment.querySelectorAll('input').forEach((el) => {
    if (el.type !== 'checkbox') el.remove()
    else el.disabled = true
  })
  fragment.querySelectorAll('a').forEach((a) => {
    const href = a.getAttribute('href') || ''
    if (a.classList.contains('wiki-link') || a.hasAttribute('data-note') || href.startsWith('#note/')) {
      a.classList.add('wiki-link')
      if (!a.getAttribute('data-note') && href.startsWith('#note/')) a.setAttribute('data-note', href.slice(6))
      return
    }
    if (!/^(https?:\/\/|mailto:)/i.test(href)) {
      a.removeAttribute('href')
      return
    }
    a.rel = 'noopener noreferrer'
    a.target = '_blank'
  })
  const box = document.createElement('div')
  box.appendChild(fragment)
  decorateNoteDom(box)
  return box
}

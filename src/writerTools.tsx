import { useState, useMemo, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import type { Editor } from '@tiptap/core'
import { useEditorState } from '@tiptap/react'
import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Highlighter,
  Subscript,
  Superscript,
  Code,
  Code2,
  Eraser,
  Minus,
  Palette,
  Table,
  ListChecks,
  List,
  ListOrdered,
  Quote,
  ArrowDown,
  ArrowUp,
  Check,
  Search,
  ChevronsDown,
  ChevronsUp,
  PaintRoller,
  Undo2,
  Redo2,
  TextSelect,
  Copy,
  FileCode2,
  Type,
  Link,
  Unlink,
  CalendarDays,
  Clock,
  ImagePlus,
  Pilcrow,
  Heading1,
  Heading2,
  Heading3,
  Heading4,
  Heading5,
  Heading6,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  IndentDecrease,
  IndentIncrease,
  ListCollapse,
  ChartNoAxesColumn,
  Keyboard,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Rows3,
  Columns3,
  Plus,
  Sigma,
} from 'lucide-react'
import { Modal } from './ui'
import { notify, plain, rowsOf } from './data'
import { documentBody } from './document'
import { documentBlocks, plainDocument } from './printModel'
import { CommandBar, type Command, type Menu } from './commandBar'
import {
  faces,
  readFont,
  selectedLayout,
  defaultLayout,
  changeLayout,
  alignments,
  sizes,
  type Face,
  type Layout,
} from './typesetting'
import { headings as countHeadings } from './writing'
import { findText, replaceHits, inks, inkColor, inkToken, type Ink } from './writing'
import { mathMarkup, paintMath } from './formula'
import { applyTableBatch } from './tableOps'

export function ToolStrip({ children, label }: { children: ReactNode; label: string }) {
  const element = useRef<HTMLDivElement>(null)
  const [expanded, expand] = useState(false),
    [overflows, overflow] = useState(false)
  useEffect(() => {
    const el = element.current!
    const resize = () => {
      if (!expanded) overflow(el.scrollWidth > el.clientWidth + 1)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    resize()
    return () => observer.disconnect()
  }, [expanded, children])
  const title = expanded ? '收起工具栏' : '展开全部工具'
  return (
    <>
      <div
        className={'tool-scroll' + (expanded ? ' wrapped-tools' : '')}
        role="group"
        aria-label={label}
        ref={element}
      >
        {children}
      </div>
      {(expanded || overflows) && (
        <button
          className="icon expand-tools"
          title={title}
          aria-label={title}
          aria-expanded={expanded}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => expand(!expanded)}
        >
          {expanded ? <ChevronsUp /> : <ChevronsDown />}
        </button>
      )}
    </>
  )
}

type Insert = (before: string, after?: string, placeholder?: string, replace?: boolean) => void
const colors: Record<Ink, string> = { ocean: '蓝色', leaf: '绿色', plum: '紫色', rose: '红色', amber: '橙色' }
const recentInkKey = 'cn-inks'
const recentInkLimit = 8

function readRecentInks() {
  try {
    const saved = JSON.parse(localStorage.getItem(recentInkKey) || '[]')
    if (!Array.isArray(saved)) return []
    return saved.filter((item): item is string => typeof item === 'string' && !!inkColor(item)).slice(0, recentInkLimit)
  } catch {
    return []
  }
}
function rememberInk(token: string) {
  const next = [token, ...readRecentInks().filter((item) => item !== token)].slice(0, recentInkLimit)
  try {
    localStorage.setItem(recentInkKey, JSON.stringify(next))
  } catch {
    /* The note still receives the color when this browser cannot store preferences. */
  }
  return next
}
function swatchInk(color: string) {
  const value = Number.parseInt(color.slice(1), 16)
  const brightness = ((value >> 16) & 255) * 299 + ((value >> 8) & 255) * 587 + (value & 255) * 114
  return brightness < 160000 ? '#fff' : '#132f3d'
}
function inkName(token: string) {
  return token in colors ? colors[token as Ink] : (inkColor(token) || token).toUpperCase()
}
function InkSwatch({ token, pressed, onPick }: { token: string; pressed: boolean; onPick: (token: string) => void }) {
  const color = inkColor(token) || '#132f3d'
  return (
    <button type="button" aria-label={inkName(token)} aria-pressed={pressed} onClick={() => onPick(token)}>
      <span style={{ background: color, color: swatchInk(color) }}>{pressed && <Check size={16} />}</span>
      {inkName(token)}
    </button>
  )
}
function InkDialog({
  current,
  onClose,
  onPick,
  onClear,
}: {
  current?: string
  onClose: () => void
  onPick: (token: string) => void
  onClear?: () => void
}) {
  const [recent, setRecent] = useState(readRecentInks)
  const [draft, setDraft] = useState(inkColor(current) || inks.ocean)
  const choose = (token: string) => {
    setRecent(rememberInk(token))
    onPick(token)
  }
  const pickScreen = async () => {
    const Dropper = (window as Window & { EyeDropper?: new () => { open: () => Promise<{ sRGBHex: string }> } })
      .EyeDropper
    if (!Dropper) {
      notify('当前浏览器不能从屏幕取色，请使用选色盘')
      return
    }
    try {
      const picked = await new Dropper().open()
      const token = inkToken(picked.sRGBHex)
      if (token) choose(token)
      else notify('没有识别到可用的颜色')
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return
      notify('没有取到颜色')
    }
  }
  return (
    <Modal title="文字颜色" onClose={onClose}>
      <div className="ink-panel">
        {recent.length > 0 && (
          <section>
            <h3>最近使用</h3>
            <div className="ink-swatches recent">
              {recent.map((token) => (
                <InkSwatch key={token} token={token} pressed={token === current} onPick={choose} />
              ))}
            </div>
          </section>
        )}
        <section>
          <h3>预设颜色</h3>
          <div className="ink-swatches">
            {(Object.keys(inks) as Ink[]).map((token) => (
              <InkSwatch key={token} token={token} pressed={token === current} onPick={choose} />
            ))}
          </div>
        </section>
        <section>
          <h3>选色盘</h3>
          <div className="ink-picker">
            <input
              type="color"
              aria-label="选色盘"
              value={draft}
              onInput={(event) => setDraft(event.currentTarget.value)}
            />
            <b>{draft.toUpperCase()}</b>
            <button
              type="button"
              className="primary"
              onClick={() => {
                const token = inkToken(draft)
                if (token) choose(token)
              }}
            >
              使用这个颜色
            </button>
          </div>
          <button type="button" className="soft ink-drop" onClick={() => void pickScreen()}>
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 20l4.2-1.1a2 2 0 0 0 1-.6L18.5 9a2.1 2.1 0 0 0-3-3L6.2 15.3a2 2 0 0 0-.6 1L4 20z" />
              <path d="M14.2 7.2l2.6 2.6M8 19.5a2.2 2.2 0 0 1-3.2-3" />
            </svg>
            从像素取色
          </button>
        </section>
      </div>
      {onClear && (
        <button type="button" className="list-action" onClick={onClear}>
          <Eraser />
          恢复默认文字颜色
        </button>
      )}
    </Modal>
  )
}
function MathDialog({
  tex,
  display,
  editing,
  onClose,
  onInsert,
}: {
  tex: string
  display: boolean
  editing: boolean
  onClose: () => void
  onInsert: (tex: string, display: 'inline' | 'block') => void
}) {
  const [value, setValue] = useState(tex || 'E = mc^2')
  const [block, setBlock] = useState(display)
  const preview = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (preview.current) paintMath(preview.current, value.trim() || '\\,', block)
  }, [value, block])
  return (
    <Modal title={editing ? '编辑数学公式' : '插入数学公式'} onClose={onClose}>
      <div className="math-editor">
        <label>
          LaTeX
          <textarea
            data-initial-focus
            spellCheck={false}
            value={value}
            aria-label="数学公式"
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <div className="row">
          <button type="button" className={block ? 'soft' : 'primary'} aria-pressed={!block} onClick={() => setBlock(false)}>
            行内
          </button>
          <button type="button" className={block ? 'primary' : 'soft'} aria-pressed={block} onClick={() => setBlock(true)}>
            独占一行
          </button>
        </div>
        <div className="math-preview" ref={preview} />
        <small>使用 LaTeX 书写，例如 \frac{'{a}'}{'{b}'} 或 E = mc^2。</small>
        <button
          className="primary"
          disabled={!value.trim()}
          onClick={() => onInsert(value.trim(), block ? 'block' : 'inline')}
        >
          {editing ? '保存公式' : '插入公式'}
        </button>
      </div>
    </Modal>
  )
}
const levels = ['正文', '一级标题', '二级标题', '三级标题', '四级标题', '五级标题', '六级标题']
const spacingOptions = [0, 10, 12, 15, 18, 20, 25, 30]
type ToolProps = {
  editor: Editor | null
  raw?: RefObject<HTMLTextAreaElement | null>
  insert?: Insert
  find: () => void
  photo?: () => void
  file: Command[]
  view: Command[]
  extras: Command[]
  children: ReactNode
  team?: boolean
  source: string
}
const command = (
  name: string,
  icon: typeof Bold,
  run: () => unknown,
  more: Partial<Command> = {},
): Command => ({ name, icon, run, ...more })
const group = (commands: Command[], label?: string, compact?: boolean) => ({ commands, label, compact })
function spacingName(value: number) {
  return value ? value / 10 + ' 倍' : '默认行距'
}

export function EditorTools({
  editor: rich,
  insert,
  raw,
  find,
  photo,
  file,
  view,
  extras,
  children,
  team,
  source,
}: ToolProps) {
  const [dialog, show] = useState('')
  const [rows, R] = useState(3),
    [cols, C] = useState(2)
  const [brush, copy] = useState<{ name: string; attrs: Record<string, unknown> }[] | null>(null)
  const [font, setFont] = useState<{ face: Face; size: number }>({ face: 'auto', size: 0 })
  const [link, L] = useState(''),
    [label, K] = useState('')
  const md = !!insert
  const editor = rich
  useEditorState({ editor, selector: ({ transactionNumber }) => transactionNumber })
  const active = (name: string) => !md && !!editor?.isActive(name)
  const getSelection = () => {
    if (insert) {
      const field = raw?.current
      return field?.value.substring(field.selectionStart, field.selectionEnd) || ''
    }
    if (!editor) return ''
    const { from, to } = editor.state.selection
    return editor.state.doc.textBetween(from, to, '\n')
  }
  const localUndo = !team
  const displayFont = readFont(editor?.getAttributes('typography').font) || { face: 'auto' as const, size: 0 }
  const selected = !md && editor ? selectedLayout(editor) : undefined
  const layout = selected?.layout || defaultLayout
  const layoutAvailable = !!selected
  const setLayout = (patch: Partial<Layout>, step = 0) => {
    if (editor) changeLayout(editor, patch, step)
  }
  const titleLevel = md ? 0 : editor?.getAttributes('heading').level || 0
  const setLevel = (level: number) => {
    if (insert) {
      const field = raw?.current
      if (!field) return
      const start = field.value.lastIndexOf('\n', field.selectionStart - 1) + 1
      const end = field.value.indexOf('\n', Math.max(field.selectionStart, field.selectionEnd - 1))
      field.setSelectionRange(start, end < 0 ? field.value.length : end)
      const lines = getSelection()
        .split('\n')
        .map(
          (line) =>
            (level ? '#'.repeat(level) + ' ' : '') +
            (line.replace(/^ {0,3}#{1,6}[ \t]+/, '') || (level ? '标题' : '')),
        )
      insert(lines.join('\n'), '', '', true)
    } else if (editor) {
      if (level)
        editor
          .chain()
          .focus()
          .setHeading({ level: level as 1 | 2 | 3 | 4 | 5 | 6 })
          .run()
      else editor.chain().focus().setParagraph().run()
    }
  }
  const paint = () => {
    if (!editor) return
    const names = ['bold', 'italic', 'strike', 'underline', 'mark', 'sup', 'sub', 'ink', 'typography']
    if (!brush) {
      copy(names.filter(active).map((name) => ({ name, attrs: editor.getAttributes(name) })))
      notify('已复制文字格式，选中目标文字后再点格式刷')
    } else if (editor.state.selection.empty) {
      copy(null)
      notify('已取消格式刷')
    } else {
      const chain = editor.chain().focus()
      for (const n of names) chain.unsetMark(n)
      for (const mark of brush) chain.setMark(mark.name, mark.attrs)
      chain.run()
      copy(null)
    }
  }
  function text(value: string) {
    if (insert) insert(value, '', '', true)
    else editor?.chain().focus().insertContent({ type: 'text', text: value }).run()
  }
  const mark = (
    name: string,
    icon: typeof Bold,
    type: string,
    before: string,
    after = before,
    shortcut?: string,
  ) =>
    command(
      name,
      icon,
      () => (insert ? insert(before, after, name) : editor?.chain().focus().toggleMark(type).run()),
      { active: active(type), shortcut: md ? undefined : shortcut },
    )
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'
  const undo = command(
    '撤销',
    Undo2,
    () => (md ? (raw?.current?.focus(), document.execCommand('undo')) : editor?.chain().focus().undo().run()),
    { shortcut: mod + 'Z', disabled: team || (!md && !editor?.can().undo()) },
  )
  const redo = command(
    '重做',
    Redo2,
    () => (md ? (raw?.current?.focus(), document.execCommand('redo')) : editor?.chain().focus().redo().run()),
    { shortcut: mod + '⇧Z', disabled: team || (!md && !editor?.can().redo()) },
  )
  const all = command(
    '全选正文',
    TextSelect,
    () => {
      if (md) {
        raw?.current?.focus()
        raw?.current?.select()
      } else editor?.chain().focus().selectAll().run()
    },
    { shortcut: mod + 'A' },
  )
  const search = command('查找与替换', Search, find, { shortcut: team ? undefined : mod + 'F' })
  const plainText = () => plainDocument(documentBlocks(documentBody(source, {})))
  const copyText = (markdown: boolean) =>
    command(markdown ? '复制 Markdown' : '复制纯文本', markdown ? FileCode2 : Copy, async () => {
      const content = markdown ? source : plainText()
      try {
        if (!navigator.clipboard?.writeText) throw Error()
        await navigator.clipboard.writeText(content)
        notify('已复制全文')
      } catch {
        show(markdown ? 'copy-md' : 'copy-text')
      }
    })
  const basic = [
    mark('粗体', Bold, 'bold', '**', '**', mod + 'B'),
    mark('斜体', Italic, 'italic', '*', '*', mod + 'I'),
    mark('下划线', Underline, 'underline', '<u>', '</u>', mod + 'U'),
    mark('删除线', Strikethrough, 'strike', '~~'),
  ]
  const high = mark('高亮', Highlighter, 'mark', '<mark>', '</mark>')
  const color = command('文字颜色', Palette, () => show('color'), { active: active('ink') })
  const typography = command(
    '字体与字号',
    Type,
    () => {
      setFont(displayFont)
      show('font')
    },
    { value: faces[displayFont.face].label + (displayFont.size ? ' · ' + displayFont.size + ' px' : '') },
  )
  const paintStyle = command(brush ? '应用格式刷' : '格式刷', PaintRoller, paint, { active: !!brush })
  const clear = command('清除格式', Eraser, () =>
    editor?.chain().focus().unsetAllMarks().clearNodes().resetAttributes('paragraph', 'layout').run(),
  )
  const sub = mark('下标', Subscript, 'sub', '<sub>', '</sub>'),
    sup = mark('上标', Superscript, 'sup', '<sup>', '</sup>')
  const inline = mark('行内代码', Code, 'code', '\x60')
  const code = command(
    '代码块',
    Code2,
    () =>
      insert
        ? insert('\x60\x60\x60\n', '\n\x60\x60\x60', '代码')
        : editor?.chain().focus().toggleCodeBlock().run(),
    { active: active('codeBlock') },
  )
  const check = command(
    '清单',
    ListChecks,
    () => (insert ? insert('- [ ] ', '', '清单项') : editor?.chain().focus().toggleTaskList().run()),
    { active: active('taskList') },
  )
  const bullet = command(
    '无序列表',
    List,
    () => (insert ? insert('- ') : editor?.chain().focus().toggleBulletList().run()),
    { active: active('bulletList') },
  )
  const ordered = command(
    '有序列表',
    ListOrdered,
    () => (insert ? insert('1. ') : editor?.chain().focus().toggleOrderedList().run()),
    { active: active('orderedList') },
  )
  const quote = command(
    '引用',
    Quote,
    () => (insert ? insert('> ') : editor?.chain().focus().toggleBlockquote().run()),
    { active: active('blockquote') },
  )
  const rule = command('分隔线', Minus, () =>
    insert ? insert('\n\n---\n\n') : editor?.chain().focus().setHorizontalRule().run(),
  )
  const table = command('插入表格', Table, () => show('table'), { disabled: active('table') })
  const formula = command('插入数学公式', Sigma, () => show('math'), { active: active('math') })
  const photoTools = photo ? [command('插入图片', ImagePlus, photo)] : []
  const linkAction = command(
    '插入链接',
    Link,
    () => {
      if (active('link') && editor?.state.selection.empty) editor.commands.extendMarkRange('link')
      K(getSelection())
      L((!md && editor?.getAttributes('link').href) || 'https://')
      show('link')
    },
    { active: active('link') },
  )
  const removeLink = command(
    '移除链接',
    Unlink,
    () => editor?.chain().focus().extendMarkRange('link').unsetLink().run(),
    { disabled: !active('link') },
  )
  const date = command('当前日期', CalendarDays, () =>
    text(new Date().toLocaleDateString('zh-CN', { year: 'numeric', month: 'long', day: 'numeric' })),
  )
  const time = command('当前时间', Clock, () =>
    text(new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })),
  )
  const headings = levels.map((label, i) =>
    command(
      label,
      [Pilcrow, Heading1, Heading2, Heading3, Heading4, Heading5, Heading6][i],
      () => setLevel(i),
      { active: !md && titleLevel === i },
    ),
  )
  const alignment = alignments.map((align, i) =>
    command(
      ['左对齐', '居中', '右对齐', '两端对齐'][i],
      [AlignLeft, AlignCenter, AlignRight, AlignJustify][i],
      () => setLayout({ align }),
      {
        active: layoutAvailable && !selected.mixedAlign && layout.align === align,
        disabled: !layoutAvailable,
      },
    ),
  )
  const spacing = command('行距', ListCollapse, () => show('spacing'), {
    value: selected?.mixedSpacing ? '多种行距' : spacingName(layout.spacing),
    disabled: !layoutAvailable,
  })
  const increase = command('增加缩进', IndentIncrease, () => setLayout({}, 1), {
    disabled: !selected?.increase,
  })
  const decrease = command('减少缩进', IndentDecrease, () => setLayout({}, -1), {
    disabled: !selected?.decrease,
  })
  const stats = command('字数统计', ChartNoAxesColumn, () => show('stats'))
  const shortcuts = command('键盘快捷键', Keyboard, () => show('keys'))
  const tabOps = editor && !md ? tableCommands(editor) : []
  const history = localUndo ? [undo, redo] : []
  const menus: Menu[] = [
    { name: '文件', groups: [group(file)] },
    {
      name: '编辑',
      groups: [group(history), group([all, copyText(false), copyText(true)]), group([search])],
    },
    {
      name: '插入',
      groups: [
        group([...photoTools, linkAction, formula, ...(!md ? [removeLink] : []), table]),
        group([check, quote, rule, code]),
        group([date, time]),
      ],
    },
    {
      name: '格式',
      groups: [
        group(basic, '文字样式', true),
        group([typography, color, high]),
        group([sup, sub, inline]),
        ...(!md ? [group([paintStyle, clear])] : []),
      ],
    },
    {
      name: '段落',
      groups: [
        ...(!md ? [group(alignment, '对齐方式', true), group([spacing, increase, decrease])] : []),
        group(headings, '段落样式'),
        group([bullet, ordered, check, quote]),
      ],
    },
    {
      name: '表格',
      groups: [
        group([table]),
        ...(!md
          ? [
              group(tabOps.slice(0, 4), active('table') ? '插入行列' : '请先将光标放入表格'),
              group(tabOps.slice(4)),
            ]
          : []),
      ],
    },
    { name: '工具', groups: [group([search, stats]), group(extras), group([shortcuts])] },
    { name: '视图', groups: [group(view)] },
  ]
  const quick = (c: Command) => (
    <button
      key={c.name}
      className={'icon ' + (c.active ? 'active' : '')}
      aria-label={c.name}
      title={c.name + (c.shortcut ? ' · ' + c.shortcut : '')}
      aria-pressed={c.active}
      disabled={c.disabled}
      onMouseDown={(e) => e.preventDefault()}
      onClick={c.run}
    >
      <c.icon />
    </button>
  )
  const dismiss = () => show('')
  const selectionText = dialog === 'stats' ? getSelection() : ''
  const countText = dialog === 'stats' ? plain(source) : ''
  return (
    <>
      <CommandBar menus={menus} />
      <div className={team ? 'team-format' : 'toolbar'}>
        <ToolStrip label={team ? '协作格式与插入' : '格式与插入'}>
          {history.map(quick)}
          {history.length > 0 && <i />}
          <select
            className="block-level"
            aria-label="段落样式"
            title="段落样式"
            value={titleLevel}
            onChange={(e) => setLevel(Number(e.target.value))}
          >
            {levels.map((name, i) => (
              <option key={i} value={i}>
                {md && !i ? '标题' : name}
              </option>
            ))}
          </select>
          {quick(typography)}
          {[...basic, high, color, ...(!md ? [paintStyle, clear] : [])].map(quick)}
          <i />
          {[check, bullet, ordered, quote, table, linkAction, formula, ...photoTools, search].map(quick)}
          <i />
          {[...(!md ? [...alignment, spacing, decrease, increase] : []), rule, inline, code, sup, sub].map(
            quick,
          )}
        </ToolStrip>
        {children}
      </div>

      {dialog === 'font' && (
        <Modal title="字体与字号" onClose={dismiss}>
          <div className="stack">
            <div
              className="font-sample"
              style={{ fontFamily: faces[font.face].css || undefined, fontSize: font.size || 18 }}
            >
              {getSelection().slice(0, 45) || '记录想法，梳理思路。CloudNotes'}
            </div>
            <div className="row font-options">
              <label className="grow">
                字体
                <select
                  value={font.face}
                  onChange={(e) => setFont({ ...font, face: e.target.value as Face })}
                >
                  {Object.entries(faces).map(([key, f]) => (
                    <option key={key} value={key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grow">
                字号
                <select
                  value={font.size}
                  onChange={(e) => setFont({ ...font, size: Number(e.target.value) })}
                >
                  {sizes.map((size) => (
                    <option key={size} value={size}>
                      {size ? size + ' px' : '默认字号'}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <small>字体由当前设备提供。缺少所选字体时会使用替代字体。</small>
            <div className="action-row">
              <button className="soft" onClick={() => setFont({ face: 'auto', size: 0 })}>
                恢复默认
              </button>
              <button
                className="primary"
                onClick={() => {
                  const value = font.face + '-' + font.size
                  dismiss()
                  if (insert) {
                    if (value !== 'auto-0') insert('<span data-font="' + value + '">', '</span>', '文字')
                    else if (/^<span data-font="[\w-]+">[\s\S]*<\/span>$/.test(getSelection()))
                      insert(
                        getSelection().replace(/^<span data-font="[\w-]+">|<\/span>$/g, ''),
                        '',
                        '',
                        true,
                      )
                    else notify('请选中含字体标签的完整源码，或在普通模式清除格式')
                  } else if (value === 'auto-0') editor?.chain().focus().unsetMark('typography').run()
                  else editor?.chain().focus().setMark('typography', { font: value }).run()
                }}
              >
                应用
              </button>
            </div>
          </div>
        </Modal>
      )}
      {dialog === 'spacing' && (
        <Modal title="段落行距" onClose={dismiss}>
          <div className="spacing-options">
            {spacingOptions.map((n) => (
              <button
                key={n}
                aria-pressed={!selected?.mixedSpacing && n === layout.spacing}
                onClick={() => {
                  dismiss()
                  setLayout({ spacing: n })
                }}
              >
                {spacingName(n)}
              </button>
            ))}
          </div>
        </Modal>
      )}
      {dialog === 'link' && (
        <Modal title="插入链接" onClose={dismiss}>
          <div className="stack">
            <label>
              显示文字
              <input value={label} onChange={(e) => K(e.target.value)} placeholder="链接名称" />
            </label>
            <label>
              链接地址
              <input value={link} onChange={(e) => L(e.target.value)} placeholder="https://" />
            </label>
            <button
              className="primary"
              onClick={() => {
                const href = link.trim()
                if (!/^(https?:\/\/|mailto:)\S+$/i.test(href)) {
                  alert('请输入完整网址或 mailto 链接')
                  return
                }
                dismiss()
                if (insert)
                  insert(
                    '[' +
                      (label || href).replace(/([\\\[\]])/g, '\\$1') +
                      '](' +
                      href.replaceAll('(', '%28').replaceAll(')', '%29') +
                      ')',
                    '',
                    '',
                    true,
                  )
                else if (editor && label && label === getSelection())
                  editor.chain().focus().setLink({ href }).run()
                else
                  editor
                    ?.chain()
                    .focus()
                    .insertContent({
                      type: 'text',
                      text: label || href,
                      marks: [{ type: 'link', attrs: { href } }],
                    })
                    .run()
              }}
            >
              确定
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'stats' && (
        <Modal title="字数统计" onClose={dismiss}>
          <div className="doc-counts">
            {[
              ['正文字数', countText.replace(/\s/g, '').length],
              ['选中文字', selectionText.replace(/\s/g, '').length],
              ['标题', countHeadings(source).length],
              ['清单项', rowsOf(source).length],
              ['图片', source.match(/!\[[^\]]*\]\(assets\//g)?.length || 0],
              ['预计阅读', Math.max(1, Math.ceil(countText.length / 450)) + ' 分钟'],
            ].map(([label, value]) => (
              <div key={label}>
                <small>{label}</small>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </Modal>
      )}
      {dialog === 'keys' && (
        <Modal title="键盘快捷键" onClose={dismiss}>
          <div className="key-help">
            {[...history, all, ...(!md ? basic : []), search, ...view]
              .filter((c) => c.shortcut)
              .map((c) => (
                <div key={c.name}>
                  {c.name}
                  <kbd>{c.shortcut}</kbd>
                </div>
              ))}
            <div>
              切换菜单<kbd>← →</kbd>
            </div>
            <div>
              选择命令<kbd>↑ ↓</kbd>
            </div>
            <div>
              关闭菜单<kbd>Esc</kbd>
            </div>
          </div>
        </Modal>
      )}
      {dialog.startsWith('copy-') && (
        <Modal title="复制全文" onClose={dismiss}>
          <p className="hint">设备未开放自动复制，请在下方选中文字后复制。</p>
          <textarea
            data-initial-focus
            readOnly
            className="copy-full"
            value={dialog === 'copy-md' ? source : plainText()}
            onFocus={(e) => e.target.select()}
          />
        </Modal>
      )}
      {dialog === 'table' && (
        <Modal title="插入表格" onClose={() => dismiss()}>
          <div className="stack">
            <div className="row">
              <label className="grow">
                行数（含表头）
                <select value={rows} onChange={(e) => R(Number(e.target.value))}>
                  {Array.from({ length: 19 }, (_, i) => (
                    <option key={i}>{i + 2}</option>
                  ))}
                </select>
              </label>
              <label className="grow">
                列数
                <select value={cols} onChange={(e) => C(Number(e.target.value))}>
                  {Array.from({ length: 10 }, (_, i) => (
                    <option key={i}>{i + 1}</option>
                  ))}
                </select>
              </label>
            </div>
            <button
              className="primary"
              onClick={() => {
                dismiss()
                if (insert) {
                  const line = (value: string) => '|' + (' ' + value + ' |').repeat(cols) + '\n'
                  insert('\n' + line('标题') + line('---') + line('').repeat(rows - 1) + '\n')
                } else editor?.chain().focus().insertTable({ rows, cols, withHeaderRow: true }).run()
              }}
            >
              插入 {rows} 行 × {cols} 列
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'math' && (
        <MathDialog
          tex={!md && editor?.isActive('math') ? String(editor.getAttributes('math').tex || '') : getSelection()}
          display={Boolean(!md && editor?.isActive('math') && editor.getAttributes('math').display === 'block')}
          editing={!md && !!editor?.isActive('math')}
          onClose={() => dismiss()}
          onInsert={(tex, display) => {
            dismiss()
            if (!md && editor?.isActive('math'))
              editor.chain().focus().updateAttributes('math', { tex, display }).run()
            else if (insert) insert(mathMarkup(tex, display), '', '', true)
            else editor?.chain().focus().insertContent({ type: 'math', attrs: { tex, display } }).run()
          }}
        />
      )}
      {dialog === 'color' && (
        <InkDialog
          current={!md && editor?.isActive('ink') ? String(editor.getAttributes('ink').ink || '') : undefined}
          onClose={() => dismiss()}
          onPick={(token) => {
            dismiss()
            if (insert) insert('<span data-ink="' + token + '">', '</span>', '文字')
            else editor?.chain().focus().setMark('ink', { ink: token }).run()
          }}
          onClear={
            md
              ? undefined
              : () => {
                  dismiss()
                  editor?.chain().focus().unsetMark('ink').run()
                }
          }
        />
      )}
    </>
  )
}

function tableCommands(editor: Editor) {
  const disabled = !editor.isActive('table')
  return [
    command('上方插行', ArrowUp, () => editor.chain().focus().addRowBefore().run(), { disabled }),
    command('下方插行', ArrowDown, () => editor.chain().focus().addRowAfter().run(), { disabled }),
    command('左侧插列', ArrowLeft, () => editor.chain().focus().addColumnBefore().run(), { disabled }),
    command('右侧插列', ArrowRight, () => editor.chain().focus().addColumnAfter().run(), { disabled }),
    command('删除当前行', Rows3, () => editor.chain().focus().deleteRow().run(), { disabled }),
    command('删除当前列', Columns3, () => editor.chain().focus().deleteColumn().run(), { disabled }),
    command(
      '删除整张表格',
      Trash2,
      () => {
        if (confirm('删除整张表格及其内容？')) editor.chain().focus().deleteTable().run()
      },
      { disabled, danger: true },
    ),
  ]
}
export function TableTools({ editor }: { editor: Editor }) {
  const active = useEditorState({ editor, selector: ({ editor }) => editor.isActive('table') })
  const [batch, setBatch] = useState(false)
  const [operation, setOperation] = useState<'insert' | 'delete'>('insert')
  const [axis, setAxis] = useState<'row' | 'column'>('row')
  const [side, setSide] = useState<'before' | 'after'>('after')
  const [count, setCount] = useState(2)
  if (!active) return null
  const applyBatch = () => {
    const amount = Math.max(1, Math.min(20, count))
    if (operation === 'delete' && amount > 1 && !confirm(`确定删除当前${axis === 'row' ? '行' : '列'}及其后续 ${amount - 1} ${axis === 'row' ? '行' : '列'}吗？`)) return
    if (applyTableBatch(editor, { operation, axis, side, count: amount })) setBatch(false)
  }
  return (
    <>
      <div className="table-controls">
      {tableCommands(editor).map((c) => (
        <button key={c.name} onClick={c.run} className={c.danger ? 'danger' : ''}>
          {c.name}
        </button>
      ))}
        <button onClick={() => setBatch(true)}>
          <Plus />
          批量增删
        </button>
      </div>
      {batch && (
        <Modal title="批量增删表格行列" onClose={() => setBatch(false)}>
          <div className="stack table-batch-dialog">
            <label>
              操作
              <select value={operation} onChange={(event) => setOperation(event.target.value as typeof operation)}>
                <option value="insert">插入</option>
                <option value="delete">删除</option>
              </select>
            </label>
            <label>
              对象
              <select value={axis} onChange={(event) => setAxis(event.target.value as typeof axis)}>
                <option value="row">行</option>
                <option value="column">列</option>
              </select>
            </label>
            {operation === 'insert' && (
              <label>
                位置
                <select value={side} onChange={(event) => setSide(event.target.value as typeof side)}>
                  <option value="before">当前行列之前</option>
                  <option value="after">当前行列之后</option>
                </select>
              </label>
            )}
            <label>
              数量
              <select value={count} onChange={(event) => setCount(Number(event.target.value))}>
                {Array.from({ length: 20 }, (_, index) => index + 1).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint">
              {operation === 'insert'
                ? `将在当前${axis === 'row' ? '行' : '列'}${side === 'before' ? '之前' : '之后'}连续插入 ${count} ${axis === 'row' ? '行' : '列'}。`
                : `从当前${axis === 'row' ? '行' : '列'}开始删除 ${count} ${axis === 'row' ? '行' : '列'}。`}
            </p>
            <div className="action-row">
              <button className="soft" onClick={() => setBatch(false)}>
                取消
              </button>
              <button className={operation === 'delete' ? 'primary destructive' : 'primary'} onClick={applyBatch}>
                {operation === 'insert' ? '批量插入' : '批量删除'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
export function FindReplace({
  editor,
  source,
  raw,
  change,
  place,
  close,
}: {
  editor?: Editor
  source: string
  raw?: RefObject<HTMLTextAreaElement | null>
  change?: (text: string, pos: number) => void
  place?: RefObject<((start: number, end?: number) => void) | null>
  close: () => void
}) {
  const [query, Q] = useState(() => {
      const input = raw?.current
      const text = editor
        ? editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to, '\n')
        : input?.value.slice(input.selectionStart, input.selectionEnd) || ''
      return text.length < 150 && !text.includes('\n') ? text : ''
    }),
    [value, V] = useState(''),
    [match, M] = useState(false),
    [index, I] = useState(0),
    [notice, N] = useState('')
  const revision = useEditorState({
    editor: editor || null,
    selector: ({ transactionNumber }) => transactionNumber,
  })
  const hits = useMemo(
    () => findText(editor || source, query, match),
    [editor, source, query, match, revision],
  )
  const current = Math.min(index, hits.length - 1),
    hit = hits[current]
  const context = (from: number, to: number) =>
    editor
      ? editor.state.doc.textBetween(Math.max(0, from), Math.min(to, editor.state.doc.content.size), ' ')
      : source.slice(Math.max(0, from), to)
  function move(delta: number) {
    if (hits.length) I((current + hits.length + delta) % hits.length)
  }
  function replace(all: boolean) {
    if (!hit) return
    const targets = all ? hits : [hit]
    if (source.length + (value.length - query.length) * targets.length > 1000000 || targets.length > 10000) {
      N('匹配项或结果过长，请缩小查找范围')
      return
    }
    if (all && targets.length > 1 && !confirm('将替换 ' + targets.length + ' 处内容，确定继续？')) return
    if (editor) replaceHits(editor, targets, value)
    else {
      const parts: string[] = []
      let start = 0
      for (const { from, to } of targets) {
        parts.push(source.slice(start, from), value)
        start = to
      }
      parts.push(source.slice(start))
      const next = parts.join('')
      change?.(next, targets[0].from + value.length)
    }
    I(all ? 0 : current)
    N('已替换 ' + targets.length + ' 处')
  }
  return (
    <Modal title="查找与替换" onClose={close}>
      <div className="stack">
        <div className="row tight">
          <input
            className="grow"
            data-initial-focus
            aria-label="查找内容"
            placeholder={editor ? '查找正文' : '查找 Markdown 源码'}
            value={query}
            onChange={(e) => {
              Q(e.target.value)
              I(0)
              N('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) move(e.shiftKey ? -1 : 1)
            }}
          />
          <button className="icon" disabled={!hit} aria-label="上一处" onClick={() => move(-1)}>
            <ArrowUp />
          </button>
          <button className="icon" disabled={!hit} aria-label="下一处" onClick={() => move(1)}>
            <ArrowDown />
          </button>
        </div>
        <div className="row between">
          <label className="check">
            <input
              type="checkbox"
              checked={match}
              onChange={(e) => {
                M(e.target.checked)
                I(0)
              }}
            />
            区分大小写
          </label>
          <small aria-live="polite">
            {notice} {query && (hit ? current + 1 + ' / ' + hits.length : !notice ? '未找到匹配项' : '')}
          </small>
        </div>
        {hit && (
          <button
            className="hit-preview"
            title="定位到正文"
            onClick={() => {
              close()
              requestAnimationFrame(() => {
                if (editor) editor.chain().focus().setTextSelection(hit).scrollIntoView().run()
                else if (place?.current) place.current(hit.from, hit.to)
                else if (raw?.current) {
                  const el = raw.current
                  el.focus()
                  el.setSelectionRange(hit.from, hit.to)
                  el.scrollTop = Math.max(0, (source.slice(0, hit.from).split('\n').length - 3) * 27)
                }
              })
            }}
          >
            <span>
              {context(hit.from - 28, hit.from)}
              <mark>{context(hit.from, hit.to)}</mark>
              {context(hit.to, hit.to + 28)}
            </span>
            <small>定位</small>
          </button>
        )}
        <input
          aria-label="替换内容"
          placeholder="替换为（留空则删除）"
          value={value}
          onChange={(e) => V(e.target.value)}
        />
        <div className="action-row">
          <button disabled={!hit} className="soft" onClick={() => replace(true)}>
            全部替换
          </button>
          <button disabled={!hit} className="primary" onClick={() => replace(false)}>
            替换当前
          </button>
        </div>
      </div>
    </Modal>
  )
}

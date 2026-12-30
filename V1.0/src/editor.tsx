import { Users, Maximize, Minimize, Columns2, PanelTopOpen } from 'lucide-react'
import { useEffect, useState, useRef, type ReactNode, useDeferredValue } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import {
  Star,
  ArrowLeft,
  Heading2,
  Heading3,
  Bold,
  Italic,
  List,
  ListOrdered,
  ListChecks,
  Quote,
  Code2,
  Table,
  Link,
  ImagePlus,
  Undo2,
  Redo2,
  Share2,
  Ellipsis,
  CalendarPlus,
  Trash2,
  Archive,
  Download,
  History as HistoryIcon,
  FolderInput,
  AlarmClock,
  Check,
  Plus,
  Menu,
  Tags,
} from 'lucide-react'
import {
  type Item,
  type Task,
  plain,
  task,
  put,
  reconcile,
  visibleTitle,
  rowsOf,
  notify,
  current,
  useWorkspace,
  relative,
  blank,
} from './data'
import { ShareDialog, History } from './share'
import { DocumentTitle, Modal, Preview, errorMsg, SyncStatus, type EditTask } from './ui'
import { exportDoc, chooseFile, imageFile, addPicture } from './files'
export function unsupported(s: string) {
  return /<\/?(?!br\b)[a-z][^>\n]*>|<!--|\$\$|\[\^[^\]]+\]|^\s*:::\w+|^\s*~~~(?:mermaid|math)|^\s*\x60{3,}(?:mermaid|math)/im.test(
    s,
  )
}
export function Organize({ item, close, save }: { item: Item; close: () => void; save: (d: Item) => void }) {
  const s = useWorkspace()
  const folders = Object.values(s.entries)
    .map((e) => e.item)
    .filter((d) => d.kind === 'folder' && !d.deleted)
  const [folder, F] = useState(item.folder),
    [tags, T] = useState(item.tags.join(' ')),
    [name, N] = useState('')
  return (
    <Modal title="整理文档" onClose={close}>
      <div className="stack">
        <label>
          位置
          <select value={folder} onChange={(e) => F(e.target.value)}>
            <option value="">我的文档</option>
            <option value="inbox">收件箱</option>
            {folders.map((d) => (
              <option value={d.id} key={d.id}>
                {d.title}
              </option>
            ))}
            <option value="new">＋ 新建文件夹</option>
          </select>
        </label>
        {folder === 'new' && (
          <input
            autoFocus
            value={name}
            maxLength={40}
            onChange={(e) => N(e.target.value)}
            placeholder="文件夹名称"
          />
        )}
        <label>
          标签
          <input value={tags} onChange={(e) => T(e.target.value)} placeholder="学习  读书会（用空格分隔）" />
        </label>
        <button
          className="primary"
          onClick={async () => {
            let id = folder
            if (folder === 'new') {
              if (!name.trim()) return
              const found =
                folders.find((d) => d.title === name.trim()) || blank('folder', { title: name.trim() })
              await put(found)
              id = found.id
            }
            const values = [...new Set(tags.split(/[\s，,#]+/).filter(Boolean))]
            if (values.length > 100 || values.some((v) => v.length > 80)) {
              alert('标签过多或名称太长')
              return
            }
            const latest = current().entries[item.id]?.item || item
            if (latest.deleted) {
              notify('原文已被移入回收站')
              close()
              return
            }
            save({
              ...latest,
              tags: values,
              folder: id === 'inbox' ? '' : id,
              kind: id === 'inbox' ? 'memo' : 'doc',
            })
            close()
          }}
        >
          保存
        </button>
      </div>
    </Modal>
  )
}
export function DeleteDialog({ d, close, finish }: { d: Item; close: () => void; finish: () => void }) {
  const [keep, K] = useState(true),
    [busy, B] = useState(false)
  return (
    <Modal title="移入回收站" onClose={close}>
      <p className="hint">《{visibleTitle(d)}》将在回收站保留 30 天。同步删除时将撤回已发布的链接。</p>
      {d.tasks.length > 0 && (
        <label className="check">
          <input type="checkbox" checked={keep} onChange={(e) => K(e.target.checked)} />将 {d.tasks.length}{' '}
          项计划保留为独立任务
        </label>
      )}
      <div className="action-row">
        <button className="soft" onClick={close}>
          取消
        </button>
        <button
          disabled={busy}
          className="primary destructive"
          onClick={async () => {
            const latest = current().entries[d.id]?.item
            if (latest && latest.time !== d.time) {
              close()
              notify('原文有变化，请确认后再删除')
              return
            }
            B(true)
            if (keep)
              for (const t of d.tasks)
                await put(
                  blank('task', {
                    title: t.text.slice(0, 600),
                    tasks: [{ ...t, line: undefined, raw: undefined, whole: false, detached: false }],
                  }),
                )
            await put({ ...d, deleted: Date.now(), tasks: keep ? [] : d.tasks }, true)
            finish()
            notify('已移入回收站')
          }}
        >
          移入回收站
        </button>
      </div>
    </Modal>
  )
}
type Props = {
  item: Item
  collaborate: () => void
  back: () => void
  edit: EditTask
  login: () => void
  focus?: string
}
export function Writer({ item, collaborate, back, edit, login, focus }: Props) {
  const state = useWorkspace()
  const [dialog, D] = useState(''),
    [preview, V] = useState(false),
    [, setPos] = useState(0),
    [font, F] = useState(Number(localStorage.getItem('xy-font')) || 17)
  const [link, L] = useState('https://'),
    [label, K] = useState('')
  const [zen, Z] = useState(false),
    [split, S] = useState(false)
  const [canSplit, wide] = useState(() => matchMedia('(min-width:960px)').matches)
  const deferredBody = useDeferredValue(item.body)
  const raw = useRef<HTMLTextAreaElement>(null)
  const rendered = useRef<HTMLDivElement>(null)
  function scrollPreview() {
    const source = raw.current,
      target = rendered.current
    if (!source || !target) return
    const range = source.scrollHeight - source.clientHeight
    if (range > 0) target.scrollTop = (source.scrollTop / range) * (target.scrollHeight - target.clientHeight)
  }
  const latest = useRef(item)
  latest.current = item
  const ref = useRef(item.body)
  const md = item.mode === 'md' || unsupported(item.body)
  const panel = useRef<HTMLDivElement>(null)
  const splitActive = split && md && !preview && canSplit
  useEffect(() => {
    if (splitActive) scrollPreview()
  }, [splitActive, deferredBody])
  useEffect(() => {
    const media = matchMedia('(min-width:960px)')
    const resize = () => wide(media.matches)
    media.addEventListener('change', resize)
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (e.key === 'F8') {
        e.preventDefault()
        Z((v) => !v)
      }
      if (e.key === 'Escape' && zen) Z(false)
    }
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('keydown', key)
      media.removeEventListener('change', resize)
    }
  }, [zen])
  useEffect(() => {
    if (!zen) return
    const app = panel.current?.closest('.app')
    app?.classList.add('zen')
    return () => app?.classList.remove('zen')
  }, [zen])
  const update = (d: Item) => {
    latest.current = d
    void put(d)
  }
  function body(value: string, n?: number) {
    const d = latest.current
    ref.current = value
    update({ ...reconcile(d, value), position: n || 0 })
  }
  const editor = useEditor(
    {
      extensions: [
        StarterKit.configure({ link: { openOnClick: false, defaultProtocol: 'https' }, underline: false }),
        TaskList,
        TaskItem,
        TableKit,
        Image.extend({
          renderHTML({ HTMLAttributes: a }) {
            const file = String(a.src || '').slice(7)
            return a.src?.startsWith('assets/') && Object.hasOwn(latest.current.assets, file)
              ? ['img', { ...a, src: latest.current.assets[file] }]
              : ['span', { class: 'muted' }, '[外部图片 · ' + (a.alt || '未加载') + ']']
          },
        }),
        Placeholder.configure({ placeholder: '从这里继续写…' }),
        Markdown,
      ],
      content: md ? '' : item.body,
      contentType: 'markdown',
      editorProps: {
        attributes: { 'aria-label': '文档正文' },
        handlePaste(_view, e) {
          const file = e.clipboardData?.files[0]
          if (file?.type.startsWith('image/')) {
            void photo(file)
            return true
          }
          return false
        },
        handleDrop(_v, e) {
          const file = e.dataTransfer?.files[0]
          if (file?.type.startsWith('image/')) {
            void photo(file)
            return true
          }
          return false
        },
      },
      onUpdate({ editor: e }) {
        body(e.getMarkdown(), e.state.selection.from)
      },
      onSelectionUpdate({ editor: e }) {
        setPos(e.state.selection.from)
      },
    },
    [item.id],
  )
  useEffect(() => {
    if (!editor || md) return
    if (item.body !== ref.current || (editor.isEmpty && item.body)) {
      editor.commands.setContent(item.body, { contentType: 'markdown', emitUpdate: false })
      ref.current = item.body
    }
  }, [item.body, md, editor])
  function locate(t: Task) {
    D('')
    V(false)
    requestAnimationFrame(() => {
      if (t.detached || t.line === undefined) {
        panel.current?.scrollIntoView()
        return
      }
      if (md && raw.current) {
        const input = raw.current
        const offset = item.body
          .split('\n')
          .slice(0, t.line)
          .reduce((n, l) => n + l.length + 1, 0)
        input.focus()
        input.setSelectionRange(offset, offset + (item.body.split('\n')[t.line]?.length || 0))
        input.scrollTop = Math.max(0, t.line * 27 - 100)
      } else if (editor) {
        const k = rowsOf(item.body).findIndex((r) => r.line === t.line)
        const row =
          editor.view.dom.querySelectorAll('li[data-checked]')[k] ||
          editor.view.dom.querySelectorAll('li:has(input[type=checkbox])')[k]
        if (row) {
          row.scrollIntoView({ block: 'center' })
          row.classList.add('flash')
          setTimeout(() => row.classList.remove('flash'), 2000)
        }
      }
    })
  }
  useEffect(() => {
    if (!editor) return
    const t = item.tasks.find((t) => t.id === focus)
    if (t) {
      locate(t)
      return
    }
    if (item.position && md && raw.current) {
      const field = raw.current,
        offset = Math.min(item.position, item.body.length)
      field.setSelectionRange(offset, offset)
      field.scrollTop = Math.max(0, item.body.slice(0, offset).split('\n').length * 27 - 120)
    }
    if (item.position && item.position > 2 && !md) {
      const target = Math.min(editor.state.doc.content.size - 1, item.position)
      if (target > 0)
        try {
          editor.commands.setTextSelection(target)
          const node = editor.view.domAtPos(target).node
          node.parentElement?.scrollIntoView({ block: 'nearest' })
        } catch {}
    }
  }, [editor, focus])
  const switchMode = (next: boolean) => {
    if (!next && unsupported(item.body)) {
      alert('文中包含扩展语法。为保留原文，请继续使用源码和预览。')
      return
    }
    if (!next && editor) editor.commands.setContent(item.body, { contentType: 'markdown', emitUpdate: false })
    V(false)
    update({ ...item, position: next === md ? item.position : 0, mode: next ? 'md' : 'rich' })
  }
  function insert(before: string, after = '', placeholder = '', replace = false) {
    const input = raw.current
    if (!input) return
    const from = input.selectionStart,
      to = input.selectionEnd
    const value = replace ? '' : input.value.slice(from, to) || placeholder
    const text = before + value + after
    const result = input.value.slice(0, from) + text + input.value.slice(to)
    input.focus()
    // Using the textarea's editing transaction keeps toolbar edits in the browser's undo stack.
    if (!document.execCommand?.('insertText', false, text) || latest.current.body !== result)
      body(result, from + text.length)
    requestAnimationFrame(() => {
      input.focus()
      input.setSelectionRange(from + before.length, from + before.length + value.length)
    })
  }
  async function photo(file?: File) {
    try {
      const img = await imageFile(file || (await chooseFile('image/*')))
      latest.current = { ...latest.current, assets: addPicture(latest.current.assets, img) }
      if (md) insert('\n' + img.md + '\n')
      else editor?.chain().focus().setImage({ src: img.src, alt: '图片' }).run()
    } catch (e) {
      errorMsg(e)
    }
  }
  function getSelection() {
    if (md) {
      const i = raw.current?.selectionStart || 0,
        j = raw.current?.selectionEnd || i
      return item.body.slice(i, j) || item.body.split('\n')[item.body.slice(0, i).split('\n').length - 1]
    }
    if (!editor) return ''
    const { from, to, $from } = editor.state.selection
    return editor.state.doc.textBetween(from, to, ' ') || $from.parent.textContent
  }
  const action = (text: string, icon: ReactNode, fn: () => unknown, active?: boolean) => (
    <button
      key={text}
      className={'icon ' + (active ? 'active' : '')}
      title={text}
      aria-label={text}
      aria-pressed={active}
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => fn()}
    >
      {icon}
    </button>
  )
  const tools = editor && (
    <>
      {action('撤销', <Undo2 />, () =>
        md ? (raw.current?.focus(), document.execCommand('undo')) : editor.chain().focus().undo().run(),
      )}
      {action('重做', <Redo2 />, () =>
        md ? (raw.current?.focus(), document.execCommand('redo')) : editor.chain().focus().redo().run(),
      )}
      <i />
      {action(
        '二级标题',
        <Heading2 />,
        () => (md ? insert('## ', '', '小节标题') : editor.chain().focus().toggleHeading({ level: 2 }).run()),
        !md && editor.isActive('heading', { level: 2 }),
      )}
      {action('三级标题', <Heading3 />, () =>
        md ? insert('### ', '', '标题') : editor.chain().focus().toggleHeading({ level: 3 }).run(),
      )}
      {action(
        '粗体',
        <Bold />,
        () => (md ? insert('**', '**', '粗体') : editor.chain().focus().toggleBold().run()),
        !md && editor.isActive('bold'),
      )}
      {action(
        '斜体',
        <Italic />,
        () => (md ? insert('*', '*', '斜体') : editor.chain().focus().toggleItalic().run()),
        !md && editor.isActive('italic'),
      )}
      <i />
      {action(
        '清单',
        <ListChecks />,
        () => (md ? insert('- [ ] ', '', '清单项') : editor.chain().focus().toggleTaskList().run()),
        !md && editor.isActive('taskList'),
      )}
      {action('无序列表', <List />, () =>
        md ? insert('- ') : editor.chain().focus().toggleBulletList().run(),
      )}
      {action('有序列表', <ListOrdered />, () =>
        md ? insert('1. ') : editor.chain().focus().toggleOrderedList().run(),
      )}
      {action('引用', <Quote />, () => (md ? insert('> ') : editor.chain().focus().toggleBlockquote().run()))}
      {action('代码块', <Code2 />, () =>
        md
          ? insert('\x60\x60\x60\n', '\n\x60\x60\x60', '代码')
          : editor.chain().focus().toggleCodeBlock().run(),
      )}
      {action('插入链接', <Link />, () => {
        L(editor.getAttributes('link').href || 'https://')
        K(
          md
            ? raw.current?.value.substring(raw.current.selectionStart, raw.current.selectionEnd) || ''
            : editor.state.doc.textBetween(editor.state.selection.from, editor.state.selection.to),
        )
        D('link')
      })}
      {action('插入图片', <ImagePlus />, () => photo())}
      {action('表格', <Table />, () =>
        md
          ? insert('\n| 项目 | 说明 |\n| --- | --- |\n|   |   |\n')
          : editor.chain().focus().insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run(),
      )}
    </>
  )
  const heading = /^(#{1,6})\s+(.+)/gm
  const outline = Array.from(item.body.matchAll(heading))
  const checks = rowsOf(item.body)
  const sel = getSelection()?.trim() || ''
  function planLine(line: number) {
    const row = checks.find((c) => c.line === line)
    if (!row || !row.raw) return
    if (row.raw.length > 5000) {
      notify('这条清单过长，请缩短至 5000 字以内')
      return
    }
    const attached = item.tasks.find((t) => !t.detached && t.line === row.line)
    D('')
    edit(item, attached || { ...task(plain(row.raw) || row.raw), ...row }, !attached)
  }
  function planSentence() {
    const lines = item.body.split('\n')
    const matches = lines.map((l, i) => (plain(l) === plain(sel) ? i : -1)).filter((i) => i !== -1)
    if (matches.length === 1 && checks.some((r) => r.line === matches[0])) return planLine(matches[0])
    const line =
      matches.length === 1 && !/^\s*(?:[>#|]|\d+\.)/.test(lines[matches[0]]) && !editor?.isActive('codeBlock')
        ? matches[0]
        : -1
    const text = plain(sel)
    if (text.length > 600) {
      alert('请选取 600 字以内的短句')
      return
    }
    const row = line >= 0 ? lines[line].trim().replace(/^[-*+]\s+/, '') : text
    if (!row) return
    if (row.length > 5000) {
      alert('请选取更短的段落')
      return
    }
    if (line >= 0) lines[line] = '- [ ] ' + row
    else lines.push('', '- [ ] ' + row)
    const n = line >= 0 ? line : lines.length - 1
    const next = reconcile(item, lines.join('\n'))
    if (!rowsOf(next.body).some((r) => r.line === n)) {
      alert('代码块内不创建任务，请选择普通段落')
      return
    }
    D('')
    edit(item, { ...task(text), raw: row, line: n }, true, next.body)
  }
  return (
    <div className={'writer ' + (splitActive ? 'side-by-side' : '')} ref={panel}>
      <header className="editor-head">
        <div className="row tight">
          <button className="icon" onClick={back} aria-label="返回">
            <ArrowLeft />
          </button>
          <span className="editor-name" title={visibleTitle(item)}>
            {visibleTitle(item)}
          </span>
          <SyncStatus login={login} />
          <button
            aria-pressed={zen}
            className="icon focus-switch"
            aria-label={zen ? '退出专注' : '专注写作'}
            title={zen ? '退出专注 (F8)' : '专注写作 (F8)'}
            onClick={() => Z(!zen)}
          >
            {zen ? <Minimize /> : <Maximize />}
          </button>
        </div>
        <div className="row tight">
          {md && canSplit && (
            <button
              className={'icon ' + (splitActive ? 'active' : '')}
              aria-label="分栏预览"
              title="分栏预览"
              aria-pressed={splitActive}
              onClick={() => {
                V(false)
                S(!splitActive)
              }}
            >
              <Columns2 />
            </button>
          )}
          <div className="switch" role="group" aria-label="编辑模式">
            <button aria-pressed={!md} onClick={() => switchMode(false)}>
              普通
            </button>
            <button
              aria-pressed={md && !preview}
              onClick={() => {
                S(false)
                switchMode(true)
              }}
            >
              Markdown
            </button>
            {md && (
              <button aria-pressed={preview} onClick={() => V(!preview)}>
                预览
              </button>
            )}
          </div>
          {action(
            '收藏',
            <Star fill={item.star ? 'currentColor' : 'none'} />,
            () => update({ ...item, star: !item.star }),
            item.star,
          )}
          <button
            className="icon desktop"
            title="创建协作副本"
            aria-label="创建协作副本"
            onClick={collaborate}
          >
            <Users />
          </button>
          <button
            className="primary share-button"
            aria-label="分享"
            onClick={() =>
              !state.account ? login() : !state.entries[item.id] ? notify('先写一点内容再分享') : D('share')
            }
          >
            <Share2 />
            <span>分享</span>
          </button>
          {action('更多操作', <Ellipsis />, () => D('more'))}
        </div>
      </header>
      {!preview && !zen && (
        <div className="toolbar">
          <div className="tool-scroll" role="group" aria-label="格式与插入">
            {tools}
          </div>
          <button
            className="soft plan-btn"
            aria-label="加入计划"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => D('tasks')}
          >
            <CalendarPlus />
            <span>加入计划</span>
          </button>
        </div>
      )}
      {!md && editor?.isActive('table') && (
        <div className="table-controls">
          <button onClick={() => editor.chain().focus().addRowAfter().run()}>加行</button>
          <button onClick={() => editor.chain().focus().addColumnAfter().run()}>加列</button>
          <button onClick={() => editor.chain().focus().deleteRow().run()}>删行</button>
          <button onClick={() => editor.chain().focus().deleteColumn().run()}>删列</button>
          <button onClick={() => editor.chain().focus().deleteTable().run()}>删表</button>
        </div>
      )}
      <div className="writing-area" style={{ '--font-body': font + 'px' } as React.CSSProperties}>
        <div className="row between doc-meta">
          <button onClick={() => D('organize')}>
            <FolderInput />
            {item.kind === 'memo' ? '收件箱' : state.entries[item.folder]?.item.title || '我的文档'}
          </button>
          <div className="row tight">
            {item.kind === 'memo' && (
              <button className="text-btn" onClick={() => update({ ...item, kind: 'doc' })}>
                整理为文档
              </button>
            )}
            <button className="outline-entry" onClick={() => D('outline')}>
              <Menu />
              目录
            </button>
          </div>
        </div>
        <DocumentTitle label="文档标题" value={item.title} change={(title) => update({ ...item, title })} />
        {!!item.tags.length && (
          <div className="row wrap">
            {item.tags.map((t) => (
              <button className="tag" key={t} onClick={() => D('organize')}>
                # {t}
              </button>
            ))}
          </div>
        )}
        <div className="writing-panes">
          {preview ? (
            <Preview {...item} />
          ) : md ? (
            <textarea
              ref={raw}
              aria-label="Markdown 源码"
              onScroll={splitActive ? scrollPreview : undefined}
              className="markdown"
              value={item.body}
              spellCheck={false}
              onSelect={(e) => setPos(e.currentTarget.selectionStart)}
              placeholder="在这里写 Markdown…"
              onChange={(e) => body(e.target.value, e.target.selectionStart)}
              onPaste={(e) => {
                if (e.clipboardData.files[0]) {
                  e.preventDefault()
                  void photo(e.clipboardData.files[0])
                }
              }}
            />
          ) : (
            <EditorContent className="prose" editor={editor} />
          )}
          {splitActive && (
            <div ref={rendered} className="live-preview">
              <small>实时预览</small>
              <Preview body={deferredBody} assets={item.assets} />
            </div>
          )}
        </div>
        <div className="editor-bottom">
          <small>
            {item.body.replace(/\s/g, '').length} 字 · 约{' '}
            {Math.max(1, Math.ceil(plain(item.body).length / 450))} 分钟阅读 · {relative(item.time)}
          </small>
          <button className="text-btn" onClick={() => D('tasks')}>
            <CalendarPlus />
            {item.tasks.length ? item.tasks.length + ' 项计划' : '加入计划'}
          </button>
        </div>
      </div>
      {dialog === 'more' && (
        <Modal title="文档操作" onClose={() => D('')}>
          <button
            className="list-action"
            onClick={() => {
              D('')
              collaborate()
            }}
          >
            <Users />
            创建协作副本
          </button>
          <button
            className="list-action"
            onClick={() => {
              Z(!zen)
              D('')
            }}
          >
            {zen ? <PanelTopOpen /> : <Maximize />}
            {zen ? '退出专注' : '专注写作'}
          </button>
          <div className="between row font-size-setting">
            <span>正文字号</span>
            <input
              type="range"
              aria-label="字号"
              min="14"
              max="24"
              value={font}
              onChange={(e) => {
                F(+e.target.value)
                localStorage.setItem('xy-font', e.target.value)
              }}
            />
            <span>{font}</span>
          </div>
          <button
            className="list-action"
            onClick={() => {
              update({ ...item, star: !item.star })
              D('')
            }}
          >
            <Star />
            {item.star ? '取消收藏' : '收藏'}
          </button>
          <button className="list-action" onClick={() => D('organize')}>
            <Tags />
            移动与标签
          </button>
          <button className="list-action" onClick={() => D('tasks')}>
            <AlarmClock />
            清单、计划与提醒
          </button>
          <button className="list-action" onClick={() => D('history')}>
            <HistoryIcon />
            历史版本
          </button>
          <button
            className="list-action"
            onClick={() => {
              exportDoc(item)
              D('')
            }}
          >
            <Download />
            导出 Markdown {Object.keys(item.assets).length ? '及附件' : ''}
          </button>
          <button
            className="list-action"
            onClick={() => {
              update({ ...item, archived: !item.archived })
              back()
            }}
          >
            <Archive />
            {item.archived ? '取消归档' : '归档'}
          </button>
          <button className="list-action danger" onClick={() => D('delete')}>
            <Trash2 />
            移入回收站
          </button>
        </Modal>
      )}
      {dialog === 'delete' && <DeleteDialog d={item} close={() => D('')} finish={back} />}
      {dialog === 'organize' && <Organize item={item} close={() => D('')} save={update} />}
      {dialog === 'share' && <ShareDialog item={item} close={() => D('')} />}
      {dialog === 'history' && <History item={item} close={() => D('')} />}
      {dialog === 'link' && (
        <Modal title="插入链接" onClose={() => D('')}>
          <div className="stack">
            <label>
              显示文字
              <input placeholder="链接名称" value={label} onChange={(e) => K(e.target.value)} />
            </label>
            <label>
              链接地址
              <input value={link} onChange={(e) => L(e.target.value)} placeholder="https://" />
            </label>
            <button
              className="primary"
              onClick={() => {
                if (!/^(https?:\/\/|mailto:).+/i.test(link)) {
                  alert('请输入完整网址或 mailto 链接')
                  return
                }
                D('')
                if (md) {
                  insert('[' + (label || link) + '](' + link + ')', '', '', true)
                } else
                  editor
                    ?.chain()
                    .focus()
                    .insertContent({
                      type: 'text',
                      text: label || link,
                      marks: [{ type: 'link', attrs: { href: link } }],
                    })
                    .run()
              }}
            >
              确定
            </button>
          </div>
        </Modal>
      )}
      {dialog === 'tasks' && (
        <Modal title="文档计划" onClose={() => D('')}>
          {sel && !checks.some((c) => plain(c.raw) === plain(sel)) && (
            <button className="list-action" onClick={planSentence}>
              <Plus />
              将当前段落加入清单 · {plain(sel).slice(0, 36)}
            </button>
          )}
          <button
            className="list-action"
            onClick={() => {
              D('')
              const t = item.tasks.find((t) => t.whole)
              edit(item, t || { ...task(visibleTitle(item)), whole: true }, !t)
            }}
          >
            <AlarmClock />
            提醒我查看整篇
          </button>
          {checks.length > 0 && <p className="hint">选择要排入日程的清单项</p>}
          {checks.map((r) => {
            const t = item.tasks.find((t) => !t.detached && t.line === r.line)
            return (
              <button className="list-action" key={r.line} disabled={!r.raw} onClick={() => planLine(r.line)}>
                {t ? <Check /> : <Plus />}
                <span className="grow">{plain(r.raw) || '空白项'}</span>
                <small>{t ? t.date || '已加入' : '加入计划'}</small>
              </button>
            )
          })}
          {!checks.length && !item.tasks.length && (
            <p className="hint">将光标放在正文的一段文字中，或先用工具栏插入清单，再为其中一项添加提醒。</p>
          )}
          {item.tasks
            .filter((t) => t.detached)
            .map((t) => (
              <button
                className="list-action"
                key={t.id}
                onClick={() => {
                  D('')
                  edit(item, t)
                }}
              >
                待关联 · {t.text}
              </button>
            ))}
        </Modal>
      )}
      {dialog === 'outline' && (
        <Modal title="目录" onClose={() => D('')}>
          {!outline.length && <p className="hint">使用二级或三级标题生成目录。</p>}
          {outline.map((match, i) => (
            <button
              className="list-action"
              key={match.index}
              style={{ paddingLeft: 10 * match[1].length }}
              onClick={() => {
                D('')
                requestAnimationFrame(() => {
                  if (raw.current) {
                    raw.current.focus()
                    raw.current.setSelectionRange(match.index!, match.index! + match[0].length)
                    raw.current.scrollTop = item.body.slice(0, match.index).split('\n').length * 27 - 70
                  } else
                    panel.current
                      ?.querySelectorAll('.prose :is(h1,h2,h3,h4,h5,h6)')
                      [i]?.scrollIntoView({ block: 'center' })
                })
              }}
            >
              {match[2]}
            </button>
          ))}
        </Modal>
      )}
    </div>
  )
}

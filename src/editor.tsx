import { Users, Maximize, Minimize, PanelTopOpen, Printer, X } from 'lucide-react'
import { useEffect, useState, useRef, type ReactNode } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { writingBlocks } from './typesetting'
import { Markdown } from '@tiptap/markdown'
import TaskList from '@tiptap/extension-task-list'
import { AnchoredTaskItem } from './planTaskItem'
import { attachChecklist } from './planLinks'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import {
  Star,
  ArrowLeft,
  PencilLine,
  FileText,
  Eye,
  CopyPlus,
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
  ensureAnchors,
  settlePlans,
} from './data'
import { ShareDialog, History } from './share'
import { DocumentTitle, Modal, Preview, errorMsg, SyncStatus, type EditTask } from './ui'
import { chooseFile, imageFile, addPicture } from './files'
import { writingMarks, headings, openBody, looksLikeMarkdown, richHtml } from './writing'
import { math } from './formula'
import { EditorTools, TableTools, FindReplace } from './writerTools'
import { ExportDialog } from './exportDialog'
import { useEditorViewport } from './editorViewport'
import './editorViewport.css'
import 'katex/dist/katex.min.css'
import { Callout } from './editor/calloutExtension'
import { SlashCommand } from './editor/slashCommand'
import { WikiLink } from './editor/wikiLinkExtension'
import { BacklinksPanel } from './editor/backlinksPanel'
import { MemoInboxActions } from './editor/memoInbox'
import { resolveWikiTarget } from './editor/wikiLink'
import './editor/notes.css'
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
          <input autoFocus value={name} maxLength={40} onChange={(e) => N(e.target.value)} placeholder="文件夹名称" />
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
              const found = folders.find((d) => d.title === name.trim()) || blank('folder', { title: name.trim() })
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
                    tasks: [
                      {
                        ...t,
                        line: undefined,
                        raw: undefined,
                        whole: false,
                        detached: false,
                      },
                    ],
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
  open?: (id: string) => void
  focus?: string
}
export function Writer({ item, collaborate, back, edit, login, open, focus }: Props) {
  const state = useWorkspace()
  const [dialog, D] = useState(''),
    [preview, V] = useState(false),
    [, setPos] = useState(0),
    [font, F] = useState(Number(localStorage.getItem('xy-font')) || 17)
  const [zen, Z] = useState(false),
    [outlineOn, O] = useState(() => matchMedia('(min-width:1100px)').matches)
  const latest = useRef(item)
  latest.current = item
  const ref = useRef(openBody(item.body))
  const rich = useRef<ReturnType<typeof useEditor>>(null)
  // Markdown remains the storage and export format. The writing surface is always
  // the ordinary document editor, including documents created by older builds.
  const panel = useRef<HTMLDivElement>(null)
  useEditorViewport(panel)
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (document.querySelector('dialog[open]')) return
      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'f' &&
        panel.current?.contains(document.activeElement) &&
        !preview
      ) {
        e.preventDefault()
        D('find')
        return
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault()
        window.print()
        return
      }
      if (e.key === 'F8') {
        e.preventDefault()
        Z((v) => !v)
      }
      if (e.key === 'Escape' && zen) Z(false)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [zen, preview])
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
    update({ ...settlePlans(reconcile(d, value)), position: n || 0, mode: 'rich' })
  }
  const editor = useEditor(
    {
      extensions: [
        ...writingBlocks,
        StarterKit.configure({
          paragraph: false,
          heading: false,
          link: { openOnClick: false, defaultProtocol: 'https' },
        }),
        ...writingMarks,
        math,
        TaskList,
        AnchoredTaskItem,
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
        Callout,
        WikiLink.configure({
          notes: () => Object.values(current().entries).map((entry) => entry.item),
          excludeId: () => latest.current.id,
          onOpen: (id) => open?.(id),
        }),
        SlashCommand,
        Markdown,
      ],
      content: openBody(item.body),
      contentType: 'markdown',
      editorProps: {
        attributes: { 'aria-label': '文档正文' },
        handlePaste(_view, e) {
          const file = e.clipboardData?.files[0]
          if (file?.type.startsWith('image/')) {
            void photo(file)
            return true
          }
          const html = e.clipboardData?.getData('text/html') || ''
          const text = e.clipboardData?.getData('text/plain') || ''
          if (!html && looksLikeMarkdown(text) && rich.current) {
            rich.current.chain().focus().insertContent(richHtml(text)).run()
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
  rich.current = editor
  useEffect(() => {
    if (!editor) return
    const next = openBody(item.body)
    if (next !== ref.current || (editor.isEmpty && next)) {
      editor.commands.setContent(next, {
        contentType: 'markdown',
        emitUpdate: false,
      })
      ref.current = next
    }
  }, [item.body, editor])
  useEffect(() => {
    if (!editor) return
    const prepared = openBody(item.body)
    const anchored = ensureAnchors({ ...latest.current, body: prepared, mode: 'rich' })
    if (item.mode === 'rich' && anchored.body === item.body && prepared === item.body) return
    const converted = {
      ...anchored,
      mode: 'rich' as const,
    }
    latest.current = converted
    ref.current = converted.body
    void put(converted)
  }, [editor, item.id])
  function locate(t: Task) {
    D('')
    V(false)
    requestAnimationFrame(() => {
      if (t.detached || t.line === undefined) {
        panel.current?.scrollIntoView()
        return
      }
      if (!editor) return
      const k = rowsOf(item.body).findIndex((r) => r.line === t.line)
      const row =
        editor.view.dom.querySelectorAll('li[data-checked]')[k] ||
        editor.view.dom.querySelectorAll('li:has(input[type=checkbox])')[k]
      if (row) {
        row.scrollIntoView({ block: 'center' })
        row.classList.add('flash')
        setTimeout(() => row.classList.remove('flash'), 2000)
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
    if (item.position && item.position > 2) {
      const target = Math.min(editor.state.doc.content.size - 1, item.position)
      if (target > 0)
        try {
          editor.commands.setTextSelection(target)
          const node = editor.view.domAtPos(target).node
          node.parentElement?.scrollIntoView({ block: 'nearest' })
        } catch {}
    }
  }, [editor, focus])
  async function photo(file?: File) {
    try {
      const img = await imageFile(file || (await chooseFile('image/*')))
      latest.current = {
        ...latest.current,
        assets: addPicture(latest.current.assets, img),
      }
      editor?.chain().focus().setImage({ src: img.src, alt: '图片' }).run()
    } catch (e) {
      errorMsg(e)
    }
  }
  function getSelection() {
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
  function share() {
    if (!state.account) login()
    else if (!state.entries[item.id]) notify('先写一点内容再分享')
    else D('share')
  }
  async function duplicate() {
    const d = latest.current
    const copy = blank(d.kind, {
      title: (visibleTitle(d) + ' · 副本').slice(0, 600),
      body: d.body,
      assets: d.assets,
      folder: d.folder,
      tags: d.tags,
      mode: 'rich',
    })
    await put(reconcile(copy, d.body))
    notify('已保存副本，原计划和提醒未复制')
  }
  const outline = headings(item.body)
  const checks = rowsOf(item.body)
  const sel = getSelection()?.trim() || ''
  function planLine(line: number) {
    const row = checks.find((c) => c.line === line)
    if (!row || !row.raw) return
    if (row.raw.length > 5000) {
      notify('这条清单过长，请缩短至 5000 字以内')
      return
    }
    const linked = attachChecklist(item, line)
    const attached = linked.attached
    if (linked.doc.body !== item.body) {
      latest.current = linked.doc
      void put(linked.doc)
    }
    D('')
    edit(
      linked.doc,
      attached || { ...task(plain(linked.row!.raw) || linked.row!.raw), ...linked.row },
      !attached,
      linked.doc.body !== item.body ? linked.doc.body : undefined,
    )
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
  function gotoHeading(_match: RegExpMatchArray, i: number) {
    requestAnimationFrame(() => {
      panel.current?.querySelectorAll('.prose :is(h1,h2,h3,h4,h5,h6)')[i]?.scrollIntoView({ block: 'center' })
    })
  }
  const folderName = item.kind === 'memo' ? '收件箱' : state.entries[item.folder]?.item.title || '我的文档'
  return (
    <div className="writer" ref={panel}>
      <header className="editor-head">
        <div className="row tight">
          <button className="icon" onClick={back} aria-label="返回">
            <ArrowLeft />
          </button>
          <button className="doc-place" title="移动文档" onClick={() => D('organize')}>
            <FolderInput />
            <span>{folderName}</span>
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
          <div className="switch" role="group" aria-label="编辑模式">
            <button aria-pressed={!preview} onClick={() => V(false)}>
              普通
            </button>
            <button aria-pressed={preview} onClick={() => V(true)}>
              {preview ? '返回编辑' : '预览'}
            </button>
          </div>
          {action(
            '收藏',
            <Star fill={item.star ? 'currentColor' : 'none'} />,
            () => update({ ...item, star: !item.star }),
            item.star,
          )}
          <button className="icon desktop" title="创建协作副本" aria-label="创建协作副本" onClick={collaborate}>
            <Users />
          </button>
          <button className="primary share-button" aria-label="分享" onClick={share}>
            <Share2 />
            <span>分享</span>
          </button>
          {action('更多操作', <Ellipsis />, () => D('more'))}
        </div>
      </header>
      {!preview && !zen && editor && (
        <div className="writer-controls">
          <EditorTools
            editor={editor}
            source={item.body}
            find={() => D('find')}
            photo={() => photo()}
            file={[
              {
                name: '重命名',
                icon: PencilLine,
                run: () => {
                  const title = panel.current?.querySelector<HTMLTextAreaElement>('[aria-label="文档标题"]')
                  title?.focus()
                  title?.select()
                },
              },
              {
                name: '保存副本',
                icon: CopyPlus,
                run: () => void duplicate().catch(errorMsg),
              },
              {
                name: '移动与标签',
                icon: FolderInput,
                run: () => D('organize'),
              },
              ...(item.kind === 'memo'
                ? [
                    {
                      name: '整理为文档',
                      icon: FileText,
                      run: () => update({ ...item, kind: 'doc' as const }),
                    },
                  ]
                : []),
              {
                name: item.star ? '取消收藏' : '收藏文档',
                icon: Star,
                run: () => update({ ...item, star: !item.star }),
                active: item.star,
              },
              { name: '历史版本', icon: HistoryIcon, run: () => D('history') },
              { name: '分享文档', icon: Share2, run: share },
              { name: '导出文档', icon: Download, run: () => D('export') },
              { name: '打印文档', icon: Printer, run: () => window.print() },
            ]}
            extras={[
              {
                name: '清单、计划与提醒',
                icon: CalendarPlus,
                run: () => D('tasks'),
              },
              { name: '创建协作副本', icon: Users, run: collaborate },
            ]}
            view={[
              {
                name: '普通编辑',
                icon: FileText,
                active: !preview,
                run: () => V(false),
              },
              {
                name: '文档预览',
                icon: Eye,
                active: preview,
                run: () => V(true),
              },
              {
                name: '文档目录',
                icon: Menu,
                active: outlineOn,
                run: () => O((open) => !open),
              },
              {
                name: '专注写作',
                icon: Maximize,
                shortcut: 'F8',
                run: () => Z(true),
              },
              {
                name: '打印文档',
                icon: Printer,
                shortcut: (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+') + 'P',
                run: () => window.print(),
              },
            ]}
          >
            <button
              className="soft plan-btn"
              aria-label="加入计划"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => D('tasks')}
            >
              <CalendarPlus />
              <span>加入计划</span>
            </button>
          </EditorTools>
        </div>
      )}
      {!preview && editor && <TableTools editor={editor} />}
      <div className="writer-body">
        <div className="writing-area" style={{ '--font-body': font + 'px' } as React.CSSProperties}>
          <DocumentTitle label="文档标题" value={item.title} change={(title) => update({ ...item, title })} />
          {!!item.tags.length && (
            <div className="row wrap doc-tags">
              {item.tags.map((t) => (
                <button className="tag" key={t} onClick={() => D('organize')}>
                  # {t}
                </button>
              ))}
            </div>
          )}
          {item.kind === 'memo' && open && <MemoInboxActions item={item} open={open} />}
          <div
            className="writing-panes"
            onClick={(event) => {
              const link = (event.target as HTMLElement | null)?.closest?.('a.wiki-link, a[data-note]')
              if (!link || !open) return
              const notes = Object.values(current().entries).map((entry) => entry.item)
              const found = resolveWikiTarget(
                {
                  id: link.getAttribute('data-note') || '',
                  title: link.textContent || '',
                  label: link.textContent || '',
                },
                notes,
              )
              if (!found) return
              event.preventDefault()
              open(found.id)
            }}
          >
            {preview ? <Preview {...item} /> : <EditorContent className="prose" editor={editor} />}
          </div>
          {open && (
            <BacklinksPanel
              note={item}
              notes={Object.values(state.entries).map((entry) => entry.item)}
              open={open}
            />
          )}
          <div className="editor-bottom">
            <small>
              {plain(item.body).replace(/\s/g, '').length} 字 · 约{' '}
              {Math.max(1, Math.ceil(plain(item.body).length / 450))} 分钟阅读 · {relative(item.time)}
            </small>
            <button className="text-btn" onClick={() => D('tasks')}>
              <CalendarPlus />
              {item.tasks.length ? item.tasks.length + ' 项计划' : '加入计划'}
            </button>
          </div>
        </div>
        {outlineOn && !zen && (
          <aside className="doc-outline" aria-label="目录">
            <div className="row between">
              <strong>目录</strong>
              <button className="icon" aria-label="关闭目录" onClick={() => O(false)}>
                <X />
              </button>
            </div>
            {!outline.length && <p className="hint">在工具栏选择一级至六级标题来生成目录。</p>}
            <div className="outline-list">
              {outline.map((match, i) => (
                <button
                  key={match.index}
                  style={{ paddingLeft: 8 + 12 * (match[1].length - 1) }}
                  onClick={() => gotoHeading(match, i)}
                >
                  {plain(match[2])}
                </button>
              ))}
            </div>
          </aside>
        )}
      </div>
      {dialog === 'export' && <ExportDialog item={item} close={() => D('')} />}
      {dialog === 'find' && editor && <FindReplace editor={editor} close={() => D('')} />}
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
          <button className="list-action" onClick={() => D('export')}>
            <Download />
            导出文档
          </button>
          <button
            className="list-action"
            onClick={() => {
              D('')
              window.print()
            }}
          >
            <Printer />
            打印文档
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
            const t = item.tasks.find(
              (t) => !t.detached && ((r.anchor && t.anchor === r.anchor) || t.line === r.line),
            )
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
    </div>
  )
}

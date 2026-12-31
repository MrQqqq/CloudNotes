import { useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  FileText,
  Eye,
  Users,
  ClipboardCheck,
  MessageCircle,
  History,
  Download,
  X,
  CloudCheck,
  RefreshCw,
  CloudOff,
  CopyPlus,
  Check,
  Printer,
} from 'lucide-react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { writingBlocks } from './typesetting'
import { Markdown } from '@tiptap/markdown'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import { blank, put, notify, plain } from './data'
import { DocumentTitle, Preview } from './ui'
import { exportDoc } from './files'
import { writingMarks, looksLikeMarkdown, richHtml, openBody } from './writing'
import { math } from './formula'
import { EditorTools, TableTools, FindReplace } from './writerTools'
import { Callout } from './editor/calloutExtension'
import { SlashCommand } from './editor/slashCommand'
import './editor/notes.css'
import { ExportDialog } from './exportDialog'
import { useRoom, roles, canWrite, type Location, type Section, type Session } from './teamClient'
import { Tasks, People, Talk, Versions } from './teamPanels'
import { useEditorViewport } from './editorViewport'
import './editorViewport.css'
import 'katex/dist/katex.min.css'

import type { Command } from './commandBar'
type TeamMenus = { file: Command[]; view: Command[]; extras: Command[] }
function RichBody({ s, discuss, menus }: { s: Session; discuss: (quote: string) => void; menus: TeamMenus }) {
  const [find, F] = useState(false)
  const latest = useRef(s)
  latest.current = s
  const text = openBody(s.doc!.body)
  const last = useRef(text)
  const rich = useRef<ReturnType<typeof useEditor>>(null)
  useEffect(() => {
    const raw = latest.current.doc?.body
    if (raw != null && text !== raw) latest.current.edit({ body: text })
  }, [text])
  const editor = useEditor({
    extensions: [
      ...writingBlocks,
      StarterKit.configure({
        paragraph: false,
        heading: false,
        link: { openOnClick: false, defaultProtocol: 'https' },
        undoRedo: false,
      }),
      ...writingMarks,
      math,
      TaskList,
      TaskItem,
      TableKit,
      Callout,
      SlashCommand,
      Markdown,
      Placeholder.configure({ placeholder: '一起写点什么…' }),
      Image.extend({
        renderHTML({ HTMLAttributes: a }) {
          const file = String(a.src || '').slice(7)
          return a.src?.startsWith('assets/') && Object.hasOwn(s.assets, file)
            ? ['img', { ...a, src: s.assets[file] }]
            : ['span', {}, '[外部图片]']
        },
      }),
    ],
    editorProps: {
      attributes: { 'aria-label': '协作正文' },
      handlePaste(_view, e) {
        const html = e.clipboardData?.getData('text/html') || ''
        const plainText = e.clipboardData?.getData('text/plain') || ''
        if (!html && looksLikeMarkdown(plainText) && rich.current) {
          rich.current.chain().focus().insertContent(richHtml(plainText)).run()
          return true
        }
        return false
      },
    },
    content: text,
    contentType: 'markdown',
    onUpdate({ editor: e }) {
      const value = e.getMarkdown()
      last.current = value
      latest.current.edit({ body: value })
    },
  })
  rich.current = editor
  useEffect(() => {
    if (!editor || last.current === text) return
    const { from, to } = editor.state.selection
    const previous = last.current
    last.current = text
    editor.commands.setContent(text, {
      contentType: 'markdown',
      emitUpdate: false,
    })
    let same = 0
    while (same < Math.min(text.length, previous.length) && previous[same] === text[same]) same++
    const adjust = (n: number) =>
      Math.max(1, Math.min(editor.state.doc.content.size - 1, n + (same < n - 1 ? text.length - previous.length : 0)))
    editor.commands.setTextSelection({ from: adjust(from), to: adjust(to) })
  }, [editor, text])
  if (!editor) return null
  return (
    <>
      {find && editor && <FindReplace editor={editor} close={() => F(false)} />}
      <EditorTools team editor={editor} source={text} find={() => F(true)} {...menus}>
        <button
          className="text-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const { from, to } = editor.state.selection
            discuss(editor.state.doc.textBetween(from, to, ' ').slice(0, 400))
          }}
        >
          <MessageCircle />
          评论
        </button>
      </EditorTools>
      <TableTools editor={editor} />
      <EditorContent editor={editor} className="prose team-rich" />
    </>
  )
}
const panels = [
  ['tasks', '任务', ClipboardCheck],
  ['talk', '讨论', MessageCircle],
  ['people', '成员', Users],
  ['versions', '历史', History],
] as const
export function TeamRoom({ where, account, exit }: { where: Location; account: string; exit: () => void }) {
  const s = useRoom(where.id, account)
  const roomRoot = useRef<HTMLDivElement>(null)
  useEditorViewport(roomRoot)
  const { doc, info, dirty } = s
  const [section, P] = useState<Section>(where.section || 'tasks')
  const [show, S] = useState(() => matchMedia('(min-width: 940px)').matches || !!where.task)
  const [preview, V] = useState(false)
  const [quote, Q] = useState('')
  const [copied, C] = useState(false)
  const [exporting, E] = useState(false)
  function open(panel: Section) {
    P(panel)
    S(true)
  }
  function discuss(text: string) {
    Q(text)
    open('talk')
  }
  function back() {
    if (!s.blocked && doc && show && matchMedia('(max-width:939px)').matches) {
      S(false)
      return
    }
    if (dirty) {
      if (s.blocked || s.error) {
        if (s.localError) {
          notify('本机写入失败，请下载副本')
          return
        }
        if (confirm('编辑尚未同步，将在本机保留草稿。请重新登录原账号并在协作空间打开本文档继续同步。返回？')) exit()
      } else {
        notify('正在保存协作修改，稍后再返回')
        s.refresh()
      }
      return
    }
    exit()
  }
  useEffect(() => {
    const onBack = (e: Event) => {
      if (!document.querySelector('dialog[open]')) {
        e.preventDefault()
        back()
      }
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && show && !document.querySelector('dialog[open]')) S(false)
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault()
        s.refresh()
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && !document.querySelector('dialog[open]')) {
        e.preventDefault()
        window.print()
      }
    }
    window.addEventListener('team-back', onBack)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('team-back', onBack)
      window.removeEventListener('keydown', onKey)
    }
  })
  const snapshot = () =>
    blank('doc', {
      title: doc!.title,
      body: openBody(doc!.body),
      assets: s.assets,
      mode: 'rich',
    })
  function download() {
    if (doc) exportDoc(snapshot())
  }
  const write = canWrite(info.role)
  const compose = {
    onCompositionStart: () => {
      s.composing.current = true
    },
    onCompositionEnd: () => {
      s.composing.current = false
      s.refresh()
    },
  }
  if (s.blocked || !doc || info.meta < 0)
    return (
      <div className="team-loading surface">
        <h2>{s.error || '正在打开协作文档…'}</h2>
        {dirty && (
          <>
            <p>仍有未同步修改，可以先将正文导出。</p>
            <button className="primary" onClick={download}>
              下载本机副本
            </button>
            {s.blocked && (
              <button
                className="text-btn danger"
                onClick={() => {
                  if (confirm('确定丢弃这份尚未同步的本机草稿？')) void s.discard().then(exit)
                }}
              >
                丢弃本机草稿
              </button>
            )}
          </>
        )}
        <button
          className="soft"
          onClick={() => {
            if (!dirty) exit()
            else back()
          }}
        >
          返回协作空间
        </button>
      </div>
    )
  const saveCopy = async () => {
    if (copied) return
    await put(snapshot())
    C(true)
    notify('已复制到个人文档库')
    setTimeout(() => C(false), 2500)
  }
  const menus: TeamMenus = {
    file: [
      {
        name: '重命名',
        icon: FileText,
        run: () => {
          s.title.current?.focus()
          s.title.current?.select()
        },
      },
      { name: '存为个人文档', icon: CopyPlus, run: saveCopy },
      { name: '历史版本', icon: History, run: () => open('versions') },
      { name: '成员与权限', icon: Users, run: () => open('people') },
      { name: '导出文档', icon: Download, run: () => E(true) },
      { name: '打印文档', icon: Printer, run: () => window.print() },
    ],
    extras: [
      { name: '团队任务', icon: ClipboardCheck, run: () => open('tasks') },
      { name: '讨论与评论', icon: MessageCircle, run: () => open('talk') },
    ],
    view: [
      {
        name: '普通编辑',
        icon: FileText,
        active: !preview,
        run: () => V(false),
      },
      { name: '预览', icon: Eye, active: preview, run: () => V(true) },
      {
        name: '打印文档',
        icon: Printer,
        shortcut: (/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+') + 'P',
        run: () => window.print(),
      },
    ],
  }
  const active = new Set(info.active.map((a) => a.uid))
  return (
    <div className="room" ref={roomRoot}>
      {exporting && <ExportDialog item={snapshot()} close={() => E(false)} />}
      <header className="room-head">
        <div className="row">
          <button className="icon" aria-label="返回协作空间" onClick={back}>
            <ArrowLeft />
          </button>
          <strong>协作文档</strong>
          <button className={'room-state ' + (s.error || s.localError ? 'warning' : '')} onClick={s.refresh}>
            {s.error ? <CloudOff /> : dirty ? <RefreshCw className="spin" /> : <CloudCheck />}
            {s.localError ? '本机写入失败' : s.error ? '等待重连' : dirty ? '同步中' : '已同步'}
          </button>
        </div>
        <div className="row tight">
          <button className="room-online" aria-label="查看在线成员" onClick={() => open('people')}>
            <i />
            {active.size} 人在线
          </button>
          <button className="icon" title="存为个人文档" aria-label="存为个人文档" onClick={saveCopy}>
            {copied ? <Check /> : <CopyPlus />}
          </button>
          <button className="icon" title="导出文档" aria-label="导出文档" onClick={() => E(true)}>
            <Download />
          </button>
          <button className="primary" onClick={() => open('people')}>
            <Users />
            {info.role === 'owner' ? '邀请' : '成员'}
          </button>
        </div>
      </header>
      {s.error && <div className="alert-band">{s.error} · 连接恢复后将继续合并修改</div>}
      <div className={'team-work ' + (show ? 'with-panel' : '')}>
        <main className="surface team-paper" {...compose}>
          <div className="between paper-meta">
            <span className="team-kicker">
              <Users />
              {roles[info.role]}
            </span>
            {write ? (
              <div className="switch" role="group" aria-label="协作编辑模式">
                <button aria-pressed={!preview} onClick={() => V(false)}>
                  普通
                </button>
                <button aria-pressed={preview} onClick={() => V(true)}>
                  预览
                </button>
              </div>
            ) : (
              info.role === 'commenter' && (
                <button
                  className="text-btn"
                  onClick={() => discuss(window.getSelection()?.toString().slice(0, 400) || '')}
                >
                  <MessageCircle />
                  引用评论
                </button>
              )
            )}
          </div>
          {write ? (
            <DocumentTitle label="协作文档标题" ref={s.title} value={doc.title} change={(title) => s.edit({ title })} />
          ) : (
            <h1>{doc.title || '未命名'}</h1>
          )}
          {!write || preview ? (
            <Preview body={openBody(doc.body)} assets={s.assets} />
          ) : (
            <RichBody s={s} discuss={discuss} menus={menus} />
          )}
          <div className="between team-foot">
            <small>
              {plain(doc.body).replace(/\s/g, '').length} 字 · 版本 {info.seq}
            </small>
            <small>协作空间</small>
          </div>
        </main>
        {show && <button className="team-shade" aria-label="收起协作面板" onClick={() => S(false)} />}
        <aside className={'team-side surface ' + (show ? 'expanded' : '')}>
          <nav aria-label="协作工具">
            {panels.map(([v, label, Icon]) => (
              <button key={v} aria-pressed={section === v && show} onClick={() => open(v)}>
                <Icon />
                <span>{label}</span>
                {v === 'talk' && info.comments.some((c) => !c.done && !c.parent) && <i />}
              </button>
            ))}
            {show && (
              <button aria-label="关闭面板" onClick={() => S(false)}>
                <X />
              </button>
            )}
          </nav>
          {show &&
            (section === 'tasks' ? (
              <Tasks s={s} selected={where.task} />
            ) : section === 'talk' ? (
              <Talk s={s} quote={quote} clear={() => Q('')} />
            ) : section === 'people' ? (
              <People s={s} exit={exit} />
            ) : (
              <Versions s={s} />
            ))}
        </aside>
      </div>
    </div>
  )
}

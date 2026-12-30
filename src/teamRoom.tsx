import { useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  FileText,
  FileCode2,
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
import { DocumentTitle, MarkdownField, Preview } from './ui'
import { exportDoc } from './files'
import { unsupported, writingMarks } from './writing'
import { math } from './formula'
import { EditorTools, TableTools, FindReplace } from './writerTools'
import { ExportDialog } from './exportDialog'
import { useRoom, roles, canWrite, type Location, type Section, type Session } from './teamClient'
import { Tasks, People, Talk, Versions } from './teamPanels'

import type { Command } from './commandBar'
type TeamMenus = { file: Command[]; view: Command[]; extras: Command[] }
function RichBody({ s, discuss, menus }: { s: Session; discuss: (quote: string) => void; menus: TeamMenus }) {
  const [find, F] = useState(false)
  const latest = useRef(s)
  latest.current = s
  const text = s.doc!.body
  const last = useRef(text)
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
    editorProps: { attributes: { 'aria-label': '协作正文' } },
    content: text,
    contentType: 'markdown',
    onUpdate({ editor: e }) {
      const value = e.getMarkdown()
      last.current = value
      latest.current.edit({ body: value })
    },
  })
  useEffect(() => {
    if (!editor || last.current === text) return
    const { from, to } = editor.state.selection
    const previous = last.current
    last.current = text
    editor.commands.setContent(text, { contentType: 'markdown', emitUpdate: false })
    let same = 0
    while (same < Math.min(text.length, previous.length) && previous[same] === text[same]) same++
    const adjust = (n: number) =>
      Math.max(
        1,
        Math.min(editor.state.doc.content.size - 1, n + (same < n - 1 ? text.length - previous.length : 0)),
      )
    editor.commands.setTextSelection({ from: adjust(from), to: adjust(to) })
  }, [editor, text])
  if (!editor) return null
  return (
    <>
      {find && <FindReplace editor={editor} source={text} close={() => F(false)} />}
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
  const { doc, info, dirty } = s
  const [section, P] = useState<Section>(where.section || 'tasks')
  const [show, S] = useState(() => matchMedia('(min-width: 940px)').matches || !!where.task)
  const [mode, M] = useState('普通')
  const [quote, Q] = useState('')
  const [copied, C] = useState(false)
  const [exporting, E] = useState(false),
    [searching, F] = useState(false)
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
        if (confirm('编辑尚未同步，将在本机保留草稿。请重新登录原账号并在协作空间打开本文档继续同步。返回？'))
          exit()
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
    }
    window.addEventListener('team-back', onBack)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('team-back', onBack)
      window.removeEventListener('keydown', onKey)
    }
  })
  const snapshot = () => blank('doc', { title: doc!.title, body: doc!.body, assets: s.assets, mode: 'md' })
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
  const view = !write ? '预览' : mode === '普通' && unsupported(doc.body) ? 'Markdown' : mode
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
    ],
    extras: [
      { name: '团队任务', icon: ClipboardCheck, run: () => open('tasks') },
      { name: '讨论与评论', icon: MessageCircle, run: () => open('talk') },
    ],
    view: [
      {
        name: '普通编辑',
        icon: FileText,
        active: view === '普通',
        run: () => {
          if (unsupported(doc.body)) notify('文中包含扩展语法，请使用 Markdown')
          else M('普通')
        },
      },
      { name: 'Markdown 源码', icon: FileCode2, active: view === 'Markdown', run: () => M('Markdown') },
      { name: '预览', icon: Eye, run: () => M('预览') },
    ],
  }
  const insert = (prefix: string, suffix = '', placeholder = '', replace = false) => {
    const field = s.body.current
    if (!field) return
    const start = field.selectionStart,
      end = field.selectionEnd
    const value = replace ? '' : field.value.slice(start, end) || placeholder
    const next = field.value.slice(0, start) + prefix + value + suffix + field.value.slice(end)
    s.edit({ body: next })
    requestAnimationFrame(() => {
      field.focus()
      field.setSelectionRange(start + prefix.length, start + prefix.length + value.length)
    })
  }
  const active = new Set(info.active.map((a) => a.uid))
  return (
    <div className="room">
      {exporting && <ExportDialog item={snapshot()} close={() => E(false)} />}
      {searching && view === 'Markdown' && (
        <FindReplace
          raw={s.body}
          source={doc.body}
          change={(body) => s.edit({ body })}
          close={() => F(false)}
        />
      )}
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
                {['普通', 'Markdown', '预览'].map((m) => (
                  <button
                    key={m}
                    aria-pressed={m === view}
                    onClick={() => {
                      if (m === '普通' && unsupported(doc.body)) {
                        notify('文中包含扩展语法，请使用 Markdown')
                        return
                      }
                      M(m)
                    }}
                  >
                    {m}
                  </button>
                ))}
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
            <DocumentTitle
              label="协作文档标题"
              ref={s.title}
              value={doc.title}
              change={(title) => s.edit({ title })}
            />
          ) : (
            <h1>{doc.title || '未命名'}</h1>
          )}
          {view === '预览' ? (
            <Preview body={doc.body} assets={s.assets} />
          ) : view === 'Markdown' ? (
            <>
              <EditorTools
                team
                editor={null}
                source={doc.body}
                raw={s.body}
                insert={insert}
                find={() => F(true)}
                {...menus}
              >
                <button
                  className="text-btn"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    const el = s.body.current!
                    discuss(el.value.slice(el.selectionStart, el.selectionEnd).slice(0, 400))
                  }}
                >
                  <MessageCircle />
                  引用评论
                </button>
              </EditorTools>
              <MarkdownField
                field={s.body}
                body={doc.body}
                assets={s.assets}
                className="markdown team-raw"
                label="协作 Markdown 源码"
                placeholder="输入 Markdown…"
                maxLength={1000000}
                onChange={(value) => s.edit({ body: value })}
              />
            </>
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

import { useState, useEffect, useRef } from 'react'
import {
  ArrowLeft,
  Users,
  ClipboardCheck,
  MessageCircle,
  History,
  Download,
  X,
  CloudCheck,
  RefreshCw,
  Bold,
  Italic,
  Heading2,
  ListChecks,
  List,
  Quote,
  CloudOff,
  CopyPlus,
  Check,
} from 'lucide-react'
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import TaskList from '@tiptap/extension-task-list'
import TaskItem from '@tiptap/extension-task-item'
import { TableKit } from '@tiptap/extension-table'
import Image from '@tiptap/extension-image'
import Placeholder from '@tiptap/extension-placeholder'
import { blank, put, notify } from './data'
import { Preview } from './ui'
import { exportDoc } from './files'
import { unsupported } from './editor'
import { useRoom, roles, canWrite, type Location, type Section, type Session } from './teamClient'
import { Tasks, People, Talk, Versions } from './teamPanels'

function RichBody({ s, discuss }: { s: Session; discuss: (quote: string) => void }) {
  const latest = useRef(s)
  latest.current = s
  const text = s.doc!.body
  const last = useRef(text)
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        link: { openOnClick: false, defaultProtocol: 'https' },
        underline: false,
        undoRedo: false,
      }),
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
  const tools = [
    [Heading2, '小标题', () => editor.chain().focus().toggleHeading({ level: 2 }).run()],
    [Bold, '粗体', () => editor.chain().focus().toggleBold().run()],
    [Italic, '斜体', () => editor.chain().focus().toggleItalic().run()],
    [List, '列表', () => editor.chain().focus().toggleBulletList().run()],
    [ListChecks, '清单', () => editor.chain().focus().toggleTaskList().run()],
    [Quote, '引用', () => editor.chain().focus().toggleBlockquote().run()],
  ] as const
  return (
    <>
      <div className="team-format">
        {tools.map(([Icon, label, click]) => (
          <button
            className="icon"
            key={label}
            title={label}
            aria-label={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={click}
          >
            <Icon />
          </button>
        ))}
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
      </div>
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
  const active = new Set(info.active.map((a) => a.uid))
  return (
    <div className="room">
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
          <button
            className="icon"
            title="存为个人文档"
            aria-label="存为个人文档"
            onClick={async () => {
              if (copied) return
              await put(snapshot())
              C(true)
              notify('已复制到个人文档库')
              setTimeout(() => C(false), 2500)
            }}
          >
            {copied ? <Check /> : <CopyPlus />}
          </button>
          <button className="icon" title="导出 Markdown" aria-label="导出 Markdown" onClick={download}>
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
              <div className="switch">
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
            <input
              className="room-title"
              aria-label="协作文档标题"
              ref={s.title}
              maxLength={600}
              value={doc.title}
              placeholder="添加标题"
              onChange={(e) => s.edit({ title: e.target.value })}
            />
          ) : (
            <h1>{doc.title || '未命名'}</h1>
          )}
          {view === '预览' ? (
            <Preview body={doc.body} assets={s.assets} />
          ) : view === 'Markdown' ? (
            <>
              <div className="team-format">
                <small>Markdown 源码</small>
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
              </div>
              <textarea
                ref={s.body}
                aria-label="协作 Markdown 源码"
                placeholder="输入 Markdown…"
                className="markdown team-raw"
                value={doc.body}
                maxLength={1000000}
                onChange={(e) => s.edit({ body: e.target.value })}
              />
            </>
          ) : (
            <RichBody s={s} discuss={discuss} />
          )}
          <div className="between team-foot">
            <small>
              {doc.body.replace(/\s/g, '').length} 字 · 版本 {info.seq}
            </small>
            <small>协作空间</small>
          </div>
        </main>
        {show && <button className="team-shade" aria-label="收起协作面板" onClick={() => S(false)} />}
        <aside className={'team-side surface ' + (show ? 'expanded' : '')}>
          <nav>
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

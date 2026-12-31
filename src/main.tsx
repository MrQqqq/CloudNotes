import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Sun,
  BookOpen,
  Users,
  NotebookText,
  CalendarCheck2,
  Search,
  Plus,
  Folder,
  FolderPlus,
  Star,
  Inbox,
  Trash2,
  ChevronRight,
  ChevronsUpDown,
  Files,
  Archive,
  PanelLeft,
  FilePlus2,
  PenLine,
  ListChecks,
  Palette,
  LayoutGrid,
  List,
  ArrowDownWideNarrow,
  Copy,
  Maximize2,
  Minimize2,
  ChevronDown,
  Bell,
  ImagePlus,
  SendHorizontal,
  Link,
  Cloud,
  StickyNote,
  Settings,
  Upload,
  X,
  Ellipsis,
  GitFork,
  Layers,
} from 'lucide-react'
import {
  type Item,
  useWorkspace,
  boot,
  blank,
  put,
  task,
  iso,
  current,
  visibleTitle,
  notify,
  plain,
  isDoc,
  cloneDoc,
  localDB,
  type Entry,
} from './data'
import { type EditTask, type ViewDoc, Modal, Empty, SyncStatus, DocRow, Toast, errorMsg } from './ui'
import { backup, chooseFile, imageFile, addPicture } from './files'
import { readImportedDoc } from './importDoc'
import { Auth, Settings as Account, Merge } from './account'
import { Reminders, TaskDialog, type TaskEditor, pairs } from './plans'
import {
  Writer,
  Planner,
  Books,
  TeamHub,
  TeamRoom,
  GlobalSearch,
  KnowledgeGraph,
  ReviewDeck,
  DeleteDialog,
  Organize,
  LazyPane,
} from './lazyViews'
import { captureMemo, parseTags } from './editor/memoFlow'
import './editor/notes.css'
import { QuickAlarm } from './DateControls'
import { taskInView, teamTaskInView, reminderTime } from './calendar'
import { PublicPage } from './share'
import './style.css'
import { native, platform } from './native'
import { Welcome, Templates, Gallery, Overview, useDesign, DesignPanel, Artwork } from './desk'
import './workspace.css'
import { Assigned, CreateRoom } from './teamHub'
import { useTeam, type Location as TeamLocation } from './teamClient'
import { TeamReminderBadge, TeamReminderHost, useTeamReminders } from './teamReminders'
import './collaboration.css'
import './planner.css'
import './surfaces.css'
import './writing.css'
import './commandBar.css'
import './styles/polish.css'

const modifier = platform === 'macOS' || platform === 'iPadOS' || platform === 'iOS' ? '⌘' : 'Ctrl'

function Capture({ open, add }: { open: ViewDoc; add: (draft: TaskEditor) => void }) {
  const [mode, modeTo] = useState<'memo' | 'task'>('memo')
  const [large, expand] = useState(false)
  const options = [
    ['memo', '随手记', PenLine],
    ['task', '待办', ListChecks],
  ] as const
  const isTask = mode === 'task'
  const s = useWorkspace()
  const [text, T] = useState(''),
    [time, A] = useState(''),
    [assets, I] = useState<Item['assets']>({}),
    [popup, P] = useState(''),
    [url, U] = useState(''),
    [loading, B] = useState(false),
    [tags, setTags] = useState(''),
    [folder, setFolder] = useState('')
  const folders = Object.values(s.entries)
    .map((entry) => entry.item)
    .filter((item) => item.kind === 'folder' && !item.deleted)
  const input = useRef<HTMLTextAreaElement>(null)
  const key = s.space + ':capture'
  const draft = useRef(false)
  useEffect(() => {
    let live = true
    localDB
      .then((db) => db.get('meta', key))
      .then((v) => {
        if (live && v && !draft.current) {
          if (['memo', 'task'].includes(v.mode)) modeTo(v.mode as 'memo' | 'task')
          T(v.text)
          I(v.assets)
          A(v.time)
          if (typeof v.tags === 'string') setTags(v.tags)
          if (typeof v.folder === 'string') setFolder(v.folder)
        }
      })
    return () => {
      live = false
    }
  }, [key])
  function saveDraft(t = text, images = assets, alarm = time, kind = mode, nextTags = tags, nextFolder = folder) {
    draft.current = true
    T(t)
    A(alarm)
    I(images)
    setTags(nextTags)
    setFolder(nextFolder)
    localDB
      .then((db) =>
        db.put('meta', { text: t, time: alarm, assets: images, mode: kind, tags: nextTags, folder: nextFolder }, key),
      )
      .catch(() => notify('本机空间不足，无法保存草稿'))
  }
  function draftTask() {
    return { ...task(text.trim(), time.slice(0, 10) || iso()), at: time ? new Date(time).getTime() : 0 }
  }
  function validTask() {
    if (text.trim().length > 600) {
      notify('待办内容请控制在 600 字以内')
      return false
    }
    if (Object.keys(assets).length) {
      notify('请切换到随手记保存图片')
      return false
    }
    return true
  }
  function details() {
    if (!validTask()) return
    add({
      item: blank('task'),
      t: draftTask(),
      fresh: true,
      onSaved: () => {
        saveDraft('', {}, '')
        expand(false)
      },
    })
  }
  async function submit(openAfter = false) {
    if (!text.trim() || loading) return
    if (isTask && !validTask()) return
    try {
      reminderTime(time)
    } catch {
      P('alarm')
      return
    }
    const values = parseTags(tags)
    if (values.length > 100 || values.some((v) => v.length > 80)) {
      notify('标签过多或名称太长')
      return
    }
    const d = isTask
      ? blank('task', { title: text.trim(), tasks: [draftTask()] })
      : captureMemo({ body: text, assets, tags: values, folder })
    if (!isTask && time)
      d.tasks = [{ ...task(visibleTitle(d), time.slice(0, 10)), at: new Date(time).getTime(), whole: true }]
    B(true)
    await put(d)
    if (!current().storageError) {
      saveDraft('', {}, '', mode, '', '')
      expand(false)
      notify(isTask ? '已加入计划' : '已存入收件箱')
      if (!isTask && openAfter) open(d.id)
    }
    B(false)
  }
  async function photo(file?: File) {
    try {
      const f = file || (await chooseFile('image/*'))
      B(true)
      const img = await imageFile(f)
      saveDraft(text + (text ? '\n' : '') + img.md + '\n', addPicture(assets, img))
    } catch (e) {
      errorMsg(e)
    } finally {
      B(false)
    }
  }
  return (
    <div className={'capture surface ' + (large ? 'large-capture' : '')}>
      <div className="between capture-tabs">
        <div className="row" role="group" aria-label="记录类型">
          {options.map(([value, label, Icon]) => (
            <button
              key={value}
              disabled={loading}
              aria-pressed={mode === value}
              onClick={() => {
                modeTo(value)
                saveDraft(text, assets, time, value)
                input.current?.focus()
              }}
            >
              <Icon />
              {label}
            </button>
          ))}
        </div>
        <div className="row tight">
          {text.length > 0 && (
            <small className={'draft-count' + (isTask && text.trim().length > 600 ? ' warning' : '')}>
              {isTask ? text.trim().length + ' / 600' : text.length + ' 字'}
            </small>
          )}
          <button
            className="icon"
            aria-expanded={large}
            aria-label={large ? '收起输入框' : '展开输入框'}
            onClick={() => {
              expand(!large)
              input.current?.focus()
            }}
          >
            {large ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
      <textarea
        ref={input}
        value={text}
        disabled={loading}
        placeholder={
          isTask
            ? '今天想完成什么？可用铃铛设置提醒…'
            : '记下此刻的想法，或粘贴一段灵感…'
        }
        aria-label="快速记录"
        maxLength={10000}
        onChange={(e) => saveDraft(e.target.value)}
        onKeyDown={(e) => {
          if (
            !e.nativeEvent.isComposing &&
            (e.ctrlKey || e.metaKey || (isTask && !e.shiftKey)) &&
            e.key === 'Enter'
          ) {
            e.preventDefault()
            void submit(!isTask && e.shiftKey)
          }
        }}
        onPaste={(e) => {
          const f = e.clipboardData.files[0]
          if (f) {
            e.preventDefault()
            if (!isTask) void photo(f)
            else notify('待办只支持文字，请用随手记添加图片')
          }
        }}
      />
      {!!Object.keys(assets).length && (
        <div className="row thumbs">
          {Object.entries(assets).map(([name, src]) => (
            <button
              key={name}
              aria-label="移除图片"
              onClick={() => {
                const newer = { ...assets }
                delete newer[name]
                saveDraft(
                  text
                    .split('\n')
                    .filter((l) => !l.includes('assets/' + name))
                    .join('\n'),
                  newer,
                )
              }}
            >
              <img src={src} alt="已添加图片" />
              <X />
            </button>
          ))}
        </div>
      )}
      {!isTask && (
        <div className="capture-assign">
          <label>
            标签
            <input
              value={tags}
              disabled={loading}
              placeholder="学习 读书会"
              aria-label="速记标签"
              onChange={(e) => saveDraft(text, assets, time, mode, e.target.value, folder)}
            />
          </label>
          <label>
            文件夹
            <select
              value={folder}
              disabled={loading}
              aria-label="速记文件夹"
              onChange={(e) => saveDraft(text, assets, time, mode, tags, e.target.value)}
            >
              <option value="">收件箱</option>
              {folders.map((item) => (
                <option value={item.id} key={item.id}>
                  {item.title}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      <div className="row between record-tools">
        <div className="row tight">
          {isTask ? (
            <button className="text-btn" onClick={details}>
              <CalendarCheck2 />
              详细计划
            </button>
          ) : (
            <>
              <button className="icon" aria-label="添加图片" title="添加图片" onClick={() => photo()}>
                <ImagePlus />
              </button>
              <button className="icon" aria-label="添加链接" title="添加链接" onClick={() => P('link')}>
                <Link />
              </button>
            </>
          )}
          <button
            className={time ? 'alarm-badge' : 'icon'}
            aria-label={time ? '修改提醒 ' + time.replace('T', ' ') : '设置提醒'}
            title={time ? time.replace('T', ' ') : '设置提醒'}
            onClick={() => P('alarm')}
          >
            <Bell />
            {time && <span>{time.slice(5).replace('T', ' ')}</span>}
          </button>
        </div>
        <div className="row">
          <small className="hot">{isTask ? 'Enter' : modifier + ' + Enter · ' + modifier + ' + Shift + Enter 打开'}</small>
          <button className="primary" disabled={loading || !text.trim()} onClick={() => void submit()}>
            {isTask ? '添加' : '记录'} <SendHorizontal />
          </button>
        </div>
      </div>
      {popup === 'link' && (
        <Modal title="添加链接" onClose={() => P('')}>
          <div className="stack">
            <input
              type="url"
              data-initial-focus
              aria-label="链接地址"
              placeholder="https://"
              value={url}
              onChange={(e) => U(e.target.value)}
            />
            <button
              className="primary"
              onClick={() => {
                if (!/^https?:\/\/\S+/.test(url)) {
                  alert('请输入完整网址')
                  return
                }
                saveDraft(text + ' ' + url + ' ')
                P('')
                U('')
                input.current?.focus()
              }}
            >
              插入
            </button>
          </div>
        </Modal>
      )}
      {popup === 'alarm' && (
        <QuickAlarm
          title={isTask ? '待办提醒' : '备忘提醒'}
          value={time}
          close={() => P('')}
          save={(v) => {
            saveDraft(text, assets, v)
            P('')
          }}
        />
      )}
    </div>
  )
}
const menus = [
  ['今天', Sun],
  ['文档', NotebookText],
  ['计划', CalendarCheck2],
  ['协作', Users],
  ['电子书', BookOpen],
] as const
const filters = [
  ['全部文档', Files],
  ['收件箱', Inbox],
  ['收藏', Star],
  ['已归档', Archive],
  ['回收站', Trash2],
] as const
function Workspace() {
  const s = useWorkspace()
  const design = useDesign(s.space)
  const team = useTeam(s.account?.id)
  const teamReminders = useTeamReminders(s.account?.id)
  const [room, route] = useState<TeamLocation | null>(null)
  function openRoom(where: TeamLocation) {
    nav('协作')
    route(where)
  }
  function closeRoom() {
    route(null)
    void team.refresh()
    window.scrollTo(0, 0)
  }
  const [layout, L] = useState(localStorage.getItem('cn-layout') || 'list')
  const [sort, sortBy] = useState(localStorage.getItem('cn-sort') || 'edited')
  const [type, showType] = useState('all')
  const [view, V] = useState('今天'),
    [filter, F] = useState('全部文档'),
    [query, Q] = useState(''),
    [dialog, D] = useState(''),
    [goal, setGoal] = useState<TaskEditor | null>(null),
    [folderName, N] = useState('')
  const [bookFocus, setBookFocus] = useState('')
  const [writer, W] = useState<{ draft: Item; focus?: string } | null>(null),
    [menu, M] = useState(''),
    [compact, collapse] = useState(() => localStorage.getItem('cn-sidebar') === 'collapsed')
  const [day, dateUpdate] = useState(iso())
  const [planDay, changePlanDay] = useState(iso())
  const [homeDay, changeHomeDay] = useState(iso())
  const [planView, changePlanView] = useState('月历')
  useEffect(() => {
    changePlanDay(day)
    changeHomeDay(day)
  }, [day])
  const [organization, O] = useState<Item | null>(null)
  const list = Object.values(s.entries).sort((a, b) => b.item.time - a.item.time)
  const all = list.map((e) => e.item),
    docs = list.filter((e) => isDoc(e.item)),
    folders = all.filter((d) => d.kind === 'folder' && !d.deleted)
  const recent = docs.filter((e) => !e.item.archived && !e.item.deleted)
  const tags = [...new Set(recent.flatMap((e) => e.item.tags))]
  const planCount =
    pairs(all).filter(({ t }) => !t.done && taskInView(t, '当天', day, day)).length +
    team.mine.filter((w) => w.status !== 'done' && teamTaskInView(w, '当天', day, day)).length
  const show = writer ? s.entries[writer.draft.id]?.item || writer.draft : undefined
  const menuDoc = menu ? s.entries[menu]?.item : null
  useEffect(() => {
    const timer = setInterval(() => dateUpdate(iso()), 30000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (room) return
      if ((e.metaKey || e.ctrlKey) && document.querySelector('dialog[open]')) {
        if (e.key === 's' || e.key === 'k') e.preventDefault()
        if (e.key === 's')
          document.querySelector<HTMLFormElement>('dialog.plan-dialog[open] form')?.requestSubmit()
        return
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'k') {
          e.preventDefault()
          D('search')
        }
        if (e.key === 's') {
          e.preventDefault()
          notify(s.storageError ? '本机写入失败，请导出' : '修改会自动保存')
        }
      }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [s.storageError, room])
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [view, show?.id])
  useEffect(() => {
    document.title = (room ? '协作文档' : show?.title || view) + ' · CloudNotes'
  }, [view, show?.title, room])
  function nav(name: string, f = '全部文档') {
    route(null)
    if (name === '协作') void team.refresh()
    V(name)
    F(f)
    showType('all')
    Q('')
    D('')
    W(null)
    M('')
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    if (!native) return
    window.cloudNotesBack = () => {
      const opened = Array.from(document.querySelectorAll<HTMLDialogElement>('dialog[open]')).at(-1)
      if (opened) opened.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (room) window.dispatchEvent(new Event('team-back'))
      else if (writer) W(null)
      else if (view !== '今天') nav('今天')
      else return false
      return true
    }
    return () => {
      delete window.cloudNotesBack
    }
  }, [writer, view, room])
  const open: ViewDoc = (id, focus) => {
    const found = current().entries[id]?.item
    if (!found) return
    if (found.deleted) {
      void put({ ...found, deleted: 0, tasks: found.tasks.map((t) => ({ ...t, at: 0 })) })
      notify('已恢复，提醒需重新设置')
      return
    }
    D('')
    W({ draft: found, focus })
    window.scrollTo(0, 0)
  }
  const edit: EditTask = (item, t, fresh = false, proposedBody) => setGoal({ item, t, fresh, proposedBody })
  const editPlan: EditTask = (item, t, fresh = false) =>
    setGoal({
      item,
      t,
      fresh,
      onSaved: (saved) => {
        const target = saved.date || saved.due
        if (view === '今天') {
          if (target) changeHomeDay(target)
          else {
            changePlanView('未安排')
            nav('计划')
          }
        } else if (view === '计划') {
          if (!target) changePlanView('未安排')
          else if (!taskInView(saved, planView, planDay, day)) {
            changePlanDay(target)
            if (!['月历', '当天', '本周', '四象限', '时间块', '习惯', '周复盘'].includes(planView))
              changePlanView('月历')
          }
        }
      },
    })
  function newDoc(data: Partial<Item> = {}) {
    const draft = blank('doc', { folder: folders.find((f) => f.id === filter)?.id || '', ...data })
    if (draft.body || draft.title) void put(draft)
    D('')
    W({ draft })
    window.scrollTo(0, 0)
  }
  async function importMd() {
    try {
      const f = await chooseFile('.md,.markdown,.txt,.zip')
      const imported = await readImportedDoc(f)
      newDoc({ title: imported.title, body: imported.body, assets: imported.assets, mode: 'rich' })
    } catch (e) {
      errorMsg(e)
    }
  }
  function login() {
    D('login')
  }
  const activeFolder = folders.find((d) => d.id === filter)
  const nameOfFilter = activeFolder?.title || filter
  const visible =
    view !== '文档' || writer
      ? []
      : docs.filter((e) => {
          const i = e.item
          if (filter === '回收站' ? !i.deleted : !!i.deleted) return false
          if (type !== 'all' && (i.kind === 'memo' ? 'memo' : 'doc') !== type) return false
          if (filter === '已归档' ? !i.archived : filter !== '回收站' && i.archived) return false
          if (
            (filter === '收藏' && !i.star) ||
            (filter === '收件箱' && i.kind !== 'memo') ||
            (filter.startsWith('#') && !i.tags.includes(filter.slice(1)))
          )
            return false
          if (activeFolder && i.folder !== filter) return false
          if (!query.trim()) return true
          return (i.title + '\n' + plain(i.body) + ' ' + i.tags.join(' '))
            .toLowerCase()
            .includes(query.trim().toLowerCase())
        })
  if (sort === 'name')
    visible.sort((a, b) => visibleTitle(a.item).localeCompare(visibleTitle(b.item), 'zh-CN'))
  if (sort === 'created') visible.sort((a, b) => b.item.created - a.item.created)
  if (sort === 'star') visible.sort((a, b) => Number(b.item.star) - Number(a.item.star))
  const tasksInBin =
    filter === '回收站' && type === 'all'
      ? all.filter(
          (d) => d.kind === 'task' && d.deleted && d.title.toLowerCase().includes(query.trim().toLowerCase()),
        )
      : []
  const row = (e: Entry) => (
    <div key={e.item.id} className="entry">
      <DocRow entry={e} query={query} open={open} />
      {!e.item.deleted && (
        <button
          className="icon row-star"
          aria-label={e.item.star ? '取消收藏' : '收藏文档'}
          aria-pressed={e.item.star}
          onClick={() => void put({ ...e.item, star: !e.item.star })}
        >
          <Star fill={e.item.star ? 'currentColor' : 'none'} />
        </button>
      )}
      {e.item.deleted ? (
        <button className="soft" onClick={() => open(e.item.id)}>
          恢复
        </button>
      ) : (
        <button className="icon" aria-label={visibleTitle(e.item) + ' 的操作'} onClick={() => M(e.item.id)}>
          <Ellipsis />
        </button>
      )}
    </div>
  )
  const moreTemplates = () => D('gallery')
  const today = (
    <div className="home">
      <Welcome
        day={day}
        design={design}
        customize={() => D('design')}
        count={planCount}
        agenda={() => {
          changePlanDay(day)
          changePlanView('月历')
          nav('计划')
        }}
      />
      <div className="knowledge-shortcuts">
        <button className="surface knowledge-shortcut" onClick={() => nav('图谱')}>
          <GitFork />
          <span>
            <b>关系图谱</b>
            <small>查看笔记、划线和计划之间的关联</small>
          </span>
        </button>
        <button className="surface knowledge-shortcut" onClick={() => nav('复习')}>
          <Layers />
          <span>
            <b>今日复习</b>
            <small>按间隔重复回顾今天到期的卡片</small>
          </span>
        </button>
      </div>
      <div className="home-grid">
        <div className="main-block">
          <Capture open={open} add={setGoal} />
          {recent.length === 0 && <Templates add={newDoc} more={moreTemplates} />}
          <section className="recent">
            <div className="section-title">
              <h2>{recent.length ? '继续写' : '最近编辑'}</h2>
              <div className="row tight">
                <button className="text-btn phone" onClick={() => nav('文档', '收件箱')}>
                  收件箱
                </button>
                <button className="text-btn" onClick={() => nav('文档', '全部文档')}>
                  全部文档
                  <ChevronRight />
                </button>
              </div>
            </div>
            <div className="sheet-list surface">
              {recent.length ? (
                recent.slice(0, 4).map(row)
              ) : (
                <div className="recent-start">
                  <Artwork n={5} />
                  <div className="grow">
                    <b>开始第一篇文档</b>
                    <small>最近编辑的内容会显示在这里</small>
                  </div>
                  <button className="soft" onClick={importMd}>
                    <Upload />
                    导入
                  </button>
                  <button className="soft" onClick={() => newDoc()}>
                    <Plus />
                    新建
                  </button>
                </div>
              )}
            </div>
          </section>
          {recent.length > 0 && <Templates add={newDoc} more={moreTemplates} />}
        </div>
        <div className="day-block">
          <LazyPane>
            <Planner
              key={day}
              {...{ items: all, open, edit: editPlan }}
              small
              date={homeDay}
              changeDate={changeHomeDay}
            />
          </LazyPane>
          <Assigned team={team} open={openRoom} compact />
          <Overview
            items={all}
            day={day}
            view={() => {
              changePlanView('本周')
              changePlanDay(day)
              nav('计划')
            }}
          />
        </div>
      </div>
    </div>
  )
  const navButtons = (phone = false) =>
    menus.map(([name, Icon]) => {
      const active =
        (view === name && !writer && (phone || name !== '文档' || filter === '全部文档')) ||
        (name === '文档' && writer)

      return (
        <button
          className={active ? 'nav-active' : ''}
          aria-current={active ? 'page' : undefined}
          title={!phone && compact ? name : undefined}
          aria-label={!phone && compact ? name : undefined}
          key={name}
          onClick={() => {
            if (view === '今天' && name === '计划' && homeDay !== day) {
              changePlanDay(homeDay)
              changePlanView('月历')
            }
            nav(name)
          }}
        >
          <Icon />
          <span>{name}</span>
          {name === '协作' && !!team.invitations.length && (
            <em className="invitation-count">{team.invitations.length}</em>
          )}
          {name === '协作' && <TeamReminderBadge count={teamReminders.unread} />}
          {name === '计划' && planCount > 0 && !phone && <em>{planCount}</em>}
        </button>
      )
    })
  const newFolder = () => {
    N('')
    D('folder')
  }
  if (!s.ready)
    return (
      <div className="splash" role="status">
        <img src="/logo.svg" width="64" height="64" alt="" />
        <strong>CloudNotes</strong>
        <small>正在打开工作空间…</small>
      </div>
    )
  if (room && s.account)
    return (
      <LazyPane>
        <TeamRoom key={room.id} where={room} account={s.account.id} exit={closeRoom} />
      </LazyPane>
    )
  return (
    <div className={'app ' + (compact ? 'collapsed ' : '') + (writer ? 'in-editor' : '')}>
      <aside className="side" id="sidebar">
        <button className="brand" aria-label="CloudNotes" title="CloudNotes" onClick={() => nav('今天')}>
          <img src="/logo.svg" alt="" />
          <span>
            Cloud<span className="brand-tail">Notes</span>
          </span>
        </button>
        <button className="side-search" onClick={() => D('search')}>
          <Search />
          搜索<kbd>{modifier} K</kbd>
        </button>
        <div className="side-scroll">
          <nav aria-label="主导航">
            {navButtons()}
            <button onClick={moreTemplates} title="模板中心" aria-label="模板中心">
              <LayoutGrid />
              <span>模板中心</span>
            </button>
            <button
              onClick={() => nav('图谱')}
              title="关系图谱"
              aria-label="关系图谱"
              aria-current={!writer && view === '图谱' ? 'page' : undefined}
            >
              <GitFork />
              <span>关系图谱</span>
            </button>
            <button
              onClick={() => nav('复习')}
              title="今日复习"
              aria-label="今日复习"
              aria-current={!writer && view === '复习' ? 'page' : undefined}
            >
              <Layers />
              <span>今日复习</span>
            </button>
          </nav>
          <div className="side-line" />
          <div className="side-quick">
            {filters.slice(1, 4).map(([name, Icon]) => (
              <button
                key={name}
                onClick={() => nav('文档', name)}
                aria-current={!writer && filter === name && view === '文档' ? 'page' : undefined}
              >
                <Icon />
                {name}
                {name === '收件箱' && <em>{recent.filter((e) => e.item.kind === 'memo').length}</em>}
              </button>
            ))}
          </div>
          <div className="side-title">
            <span>文件夹</span>
            <button onClick={newFolder} aria-label="新建文件夹">
              <Plus />
            </button>
          </div>
          <div className="side-folders">
            {folders.map((d) => (
              <button
                key={d.id}
                onClick={() => nav('文档', d.id)}
                aria-current={!writer && filter === d.id && view === '文档' ? 'page' : undefined}
              >
                <Folder />
                <span>{d.title}</span>
              </button>
            ))}
            {!folders.length && (
              <button onClick={newFolder} className="new-folder">
                <FolderPlus />
                新建文件夹
              </button>
            )}
          </div>
          {tags.length > 0 && (
            <>
              <div className="side-title">常用标签</div>
              <div className="rail-tags">
                {tags.slice(0, 6).map((tag) => (
                  <button
                    className="tag"
                    aria-pressed={!writer && view === '文档' && filter === '#' + tag}
                    key={tag}
                    onClick={() => nav('文档', '#' + tag)}
                  >
                    # {tag}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
        <div className="bottom-side">
          <button
            aria-current={!writer && view === '文档' && filter === '回收站' ? 'page' : undefined}
            onClick={() => nav('文档', '回收站')}
          >
            <Trash2 />
            回收站
          </button>
          <button
            className="profile"
            title={s.account?.email || '登录 / 注册'}
            aria-label={s.account?.email || '登录 / 注册'}
            onClick={() => D(s.account ? 'settings' : 'login')}
          >
            <div className="avatar">{s.account ? s.account.email.charAt(0).toUpperCase() : <Cloud />}</div>
            <div className="grow">
              <b>{s.account?.email || '登录 / 注册'}</b>
              <small>{s.account ? '个人空间' : '登录后跨设备同步'}</small>
            </div>
            <ChevronsUpDown />
          </button>
        </div>
      </aside>
      <div className="workspace">
        {s.storageError && (
          <button className="alert-band" onClick={backup}>
            {s.error} · 导出备份
          </button>
        )}
        {s.expired && (
          <button className="alert-band" onClick={login}>
            账号已退出，请重新登录后同步
          </button>
        )}
        {show && !show.deleted ? (
          <LazyPane>
            <Writer
              key={show.id}
              item={show}
              focus={writer?.focus}
              collaborate={() => D(s.account ? 'team-copy' : 'login')}
              back={() => W(null)}
              edit={edit}
              login={login}
              open={open}
            />
          </LazyPane>
        ) : (
          <>
            <header className="topbar">
              <div className="row">
                <button
                  className="icon desktop"
                  aria-label="切换侧栏"
                  aria-expanded={!compact}
                  aria-controls="sidebar"
                  title={compact ? '展开侧栏' : '收起侧栏'}
                  onClick={() => {
                    localStorage.setItem('cn-sidebar', compact ? 'expanded' : 'collapsed')
                    collapse(!compact)
                  }}
                >
                  <PanelLeft />
                </button>
                <button className="brand phone" onClick={() => nav('今天')}>
                  <img src="/logo.svg" alt="" />
                  CloudNotes
                </button>
                <span className="crumb desktop">
                  {view === '协作' ? '团队空间' : '个人空间'} <ChevronRight />{' '}
                  <strong>{view === '文档' && filter !== '全部文档' ? nameOfFilter : view}</strong>
                </span>
              </div>
              <div className="row tight">
                <SyncStatus login={login} open={open} />
                <span className="divider desktop" />
                <button
                  className="icon desktop"
                  title="个性化"
                  aria-label="个性化"
                  onClick={() => D('design')}
                >
                  <Palette />
                </button>
                <button
                  className={compact ? 'icon' : 'icon phone'}
                  onClick={() => D('search')}
                  aria-label="搜索"
                  title={'搜索 · ' + modifier + ' K'}
                >
                  <Search />
                </button>
                <button className="icon" aria-label="账户与设置" onClick={() => D('settings')}>
                  <Settings />
                </button>
                {(view === '今天' || view === '文档') && (
                  <button className="primary new-top" onClick={() => D('new')} aria-label="新建文档">
                    <Plus />
                    <span>新建文档</span>
                    <ChevronDown className="desktop" />
                  </button>
                )}
              </div>
            </header>
            <main className="workspace-inner">
              {view === '电子书' ? (
                <LazyPane>
                  <Books space={s.space} login={login} focusId={bookFocus} />
                </LazyPane>
              ) : view === '图谱' ? (
                <LazyPane>
                  <KnowledgeGraph
                    space={s.space}
                    items={all}
                    open={open}
                    edit={edit}
                    openBook={(id) => {
                      setBookFocus(id)
                      nav('电子书')
                    }}
                  />
                </LazyPane>
              ) : view === '复习' ? (
                <LazyPane>
                  <ReviewDeck
                    space={s.space}
                    openBook={(id) => {
                      setBookFocus(id)
                      nav('电子书')
                    }}
                  />
                </LazyPane>
              ) : view === '今天' ? (
                today
              ) : view === '协作' ? (
                <LazyPane>
                  <TeamHub
                    team={team}
                    account={s.account?.id}
                    login={login}
                    create={() => D('team-new')}
                    open={openRoom}
                  />
                </LazyPane>
              ) : view === '计划' ? (
                <LazyPane>
                  <Planner
                    team={team}
                    openRoom={openRoom}
                    key={day}
                    {...{ items: all, open, edit: editPlan }}
                    date={planDay}
                    changeDate={changePlanDay}
                    filter={planView}
                    changeFilter={changePlanView}
                  />
                </LazyPane>
              ) : (
                <div className="library">
                  <div className="page-title row between">
                    <h1>
                      <NotebookText />
                      文档库
                    </h1>
                    <div className="row">
                      <button className="soft" onClick={importMd}>
                        <Upload />
                        导入
                      </button>
                      <button className="soft" aria-label="新建文件夹" onClick={newFolder}>
                        <FolderPlus />
                      </button>
                    </div>
                  </div>
                  <div className="library-tools">
                    <div className="search-input">
                      <Search />
                      <input
                        aria-label="搜索文档库"
                        placeholder="搜索标题、正文或标签"
                        value={query}
                        onChange={(e) => Q(e.target.value)}
                      />
                      {query && (
                        <button
                          className="icon"
                          aria-label="清除搜索"
                          onClick={(e) => {
                            e.currentTarget.parentElement?.querySelector('input')?.focus()
                            Q('')
                          }}
                        >
                          <X />
                        </button>
                      )}
                    </div>
                    <label className="sort-control">
                      <ArrowDownWideNarrow />
                      <select
                        aria-label="排序方式"
                        value={sort}
                        onChange={(e) => {
                          sortBy(e.target.value)
                          localStorage.setItem('cn-sort', e.target.value)
                        }}
                      >
                        <option value="edited">最近编辑</option>
                        <option value="created">最近创建</option>
                        <option value="name">标题顺序</option>
                        <option value="star">收藏优先</option>
                      </select>
                    </label>
                    <div className="switch view-modes">
                      {(
                        [
                          ['list', List, '列表视图'],
                          ['grid', LayoutGrid, '卡片视图'],
                        ] as const
                      ).map(([value, Icon, label]) => (
                        <button
                          key={value}
                          title={label}
                          aria-label={label}
                          aria-pressed={layout === value}
                          onClick={() => {
                            L(value)
                            localStorage.setItem('cn-layout', value)
                          }}
                        >
                          <Icon />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="tabs">
                    {filters.map(([name, Icon]) => (
                      <button
                        key={name}
                        aria-pressed={filter === name}
                        onClick={() => {
                          F(name)
                          showType('all')
                        }}
                      >
                        <Icon />
                        {name}
                      </button>
                    ))}
                  </div>
                  {(!!folders.length || !!tags.length) && (
                    <div className="row wrap extra-filters">
                      {folders.map((f) => (
                        <button
                          className="chip"
                          key={f.id}
                          aria-pressed={filter === f.id}
                          onClick={() => F(filter === f.id ? '全部文档' : f.id)}
                        >
                          <Folder />
                          {f.title}
                        </button>
                      ))}
                      {tags.map((t) => (
                        <button
                          key={t}
                          className="chip"
                          aria-pressed={filter === '#' + t}
                          onClick={() => F(filter === '#' + t ? '全部文档' : '#' + t)}
                        >
                          # {t}
                        </button>
                      ))}
                    </div>
                  )}
                  <div className="section-title">
                    <h3>
                      {nameOfFilter}{' '}
                      <span className="result-count">{visible.length + tasksInBin.length}</span>
                    </h3>
                    <div className="row tight">
                      {filter !== '收件箱' && (
                        <select
                          className="kind-filter"
                          aria-label="文档类型"
                          value={type}
                          onChange={(e) => showType(e.target.value)}
                        >
                          <option value="all">全部类型</option>
                          <option value="doc">普通文档</option>
                          <option value="memo">备忘录</option>
                        </select>
                      )}
                      {folders.some((f) => f.id === filter) && (
                        <button
                          className="text-btn"
                          onClick={() => {
                            N(nameOfFilter)
                            D('rename')
                          }}
                        >
                          管理文件夹
                        </button>
                      )}
                    </div>
                  </div>
                  {filter === '回收站' && (
                    <p className="hint">保留 30 天。恢复时不会自动重新开启提醒或分享链接。</p>
                  )}
                  {visible.length > 0 && (
                    <div
                      className={
                        'shelf ' +
                        (layout === 'grid' && filter !== '回收站' ? 'card-grid' : 'sheet-list surface')
                      }
                    >
                      {visible.map(row)}
                    </div>
                  )}
                  {tasksInBin.map((t) => (
                    <button key={t.id} className="list-action" onClick={() => open(t.id)}>
                      <span className="grow">{t.title}</span>恢复任务
                    </button>
                  ))}
                  {!visible.length && !tasksInBin.length && (
                    <div className="surface empty-library">
                      <Empty
                        title={
                          query ? '没有匹配的文档' : filter === '回收站' ? '回收站为空' : '这里还没有文档'
                        }
                        hint={
                          query
                            ? '换一个标题、标签或关键词再试。'
                            : filter === '回收站'
                              ? '移入回收站的内容会在这里保留 30 天。'
                              : '新建一篇文档，或从模板开始整理。'
                        }
                      >
                        {!query && filter !== '回收站' && filter !== '已归档' && (
                          <div className="row">
                            <button
                              className="primary"
                              onClick={() =>
                                newDoc({
                                  kind: filter === '收件箱' || type === 'memo' ? 'memo' : 'doc',
                                  mode: 'rich',
                                })
                              }
                            >
                              <Plus />
                              新建
                            </button>
                            <button className="soft" onClick={moreTemplates}>
                              <LayoutGrid />
                              从模板开始
                            </button>
                          </div>
                        )}
                      </Empty>
                    </div>
                  )}
                </div>
              )}
            </main>
            <nav className="mobile-nav" aria-label="主导航">
              {navButtons(true)}
            </nav>
          </>
        )}
      </div>
      {(dialog === 'team-copy' || dialog === 'team-new') && (
        <CreateRoom source={dialog === 'team-copy' ? show : undefined} close={() => D('')} open={openRoom} />
      )}
      {dialog === 'design' && <DesignPanel design={design} close={() => D('')} />}
      {dialog === 'gallery' && <Gallery add={newDoc} close={() => D('')} />}
      {dialog === 'login' && <Auth close={() => D('')} />}
      {dialog === 'settings' && <Account close={() => D('')} login={login} design={() => D('design')} />}
      {s.offer && <Merge />}
      {dialog === 'new' && (
        <Modal title="新建文档" onClose={() => D('')} className="new-document">
          <div className="format-grid">
            <button onClick={() => newDoc()}>
              <FilePlus2 />
              <b>普通文档</b>
              <small>排版、图片和表格</small>
            </button>
            <button onClick={() => newDoc({ kind: 'memo', folder: '' })}>
              <StickyNote />
              <b>备忘录</b>
              <small>快速记入收件箱</small>
            </button>
            <button onClick={() => D(s.account ? 'team-new' : 'login')}>
              <Users />
              <b>协作文档</b>
              <small>与成员共同编辑</small>
            </button>
          </div>
          <button className="list-action" onClick={moreTemplates}>
            <LayoutGrid />
            从模板创建
            <ChevronRight />
          </button>
          <button className="list-action" onClick={importMd}>
            <Upload />
            导入 Markdown、文本或带图片的 ZIP
          </button>
        </Modal>
      )}
      {dialog === 'search' && (
        <LazyPane>
          <GlobalSearch
            entries={docs}
            items={all}
            rooms={team.rooms}
            space={s.space}
            open={open}
            edit={edit}
            openRoom={(id) => openRoom({ id })}
            openBook={(id) => {
              setBookFocus(id)
              nav('电子书')
            }}
            close={() => D('')}
          />
        </LazyPane>
      )}
      {(dialog === 'folder' || dialog === 'rename') && (
        <Modal title={dialog === 'folder' ? '新建文件夹' : '管理文件夹'} onClose={() => D('')}>
          <div className="stack">
            <input
              data-initial-focus
              aria-label="文件夹名称"
              placeholder="输入文件夹名称"
              value={folderName}
              maxLength={40}
              onChange={(e) => N(e.target.value)}
            />
            <button
              disabled={!folderName.trim()}
              className="primary"
              onClick={() => {
                const name = folderName.trim()
                if (folders.some((f) => f.title === name && (dialog === 'folder' || f.id !== filter))) {
                  alert('文件夹名称重复')
                  return
                }
                const folder =
                  dialog === 'folder'
                    ? blank('folder', { title: name })
                    : { ...s.entries[filter].item, title: name }
                void put(folder)
                nav('文档', folder.id)
              }}
            >
              保存
            </button>
            {dialog === 'rename' && (
              <button
                className="danger text-btn"
                onClick={() => {
                  if (confirm('删除此文件夹？所有文档仍会保留。')) {
                    for (const x of all.filter((t) => t.folder === filter)) void put({ ...x, folder: '' })
                    void put({ ...s.entries[filter].item, deleted: Date.now() })
                    nav('文档')
                  }
                }}
              >
                删除文件夹
              </button>
            )}
          </div>
        </Modal>
      )}
      {menuDoc && (
        <Modal title="文档操作" onClose={() => M('')}>
          <h3>{visibleTitle(menuDoc)}</h3>
          <button
            className="list-action"
            onClick={() => {
              M('')
              open(menuDoc.id)
              D(s.account ? 'team-copy' : 'login')
            }}
          >
            <Users />
            创建协作副本
          </button>
          <button
            className="list-action"
            onClick={() => {
              const copy = cloneDoc(menuDoc)
              copy.title = (visibleTitle(menuDoc) + ' · 副本').slice(0, 600)
              copy.archived = false
              copy.star = false
              copy.tasks = []
              void put(copy)
              M('')
              open(copy.id)
              notify('已创建副本，未复制计划和分享')
            }}
          >
            <Copy />
            创建副本
          </button>
          <button
            className="list-action"
            onClick={() => {
              void put({ ...menuDoc, star: !menuDoc.star })
              M('')
            }}
          >
            <Star />
            {menuDoc.star ? '取消收藏' : '收藏'}
          </button>
          <button
            className="list-action"
            onClick={() => {
              O(menuDoc)
              M('')
              D('organize')
            }}
          >
            <Folder />
            移动与标签
          </button>
          <button
            className="list-action"
            onClick={() => {
              void put({ ...menuDoc, archived: !menuDoc.archived })
              M('')
            }}
          >
            <Archive />
            {menuDoc.archived ? '取消归档' : '归档'}
          </button>
          <button
            className="list-action danger"
            onClick={() => {
              O(menuDoc)
              M('')
              D('delete')
            }}
          >
            <Trash2 />
            移到回收站
          </button>
        </Modal>
      )}
      {dialog === 'organize' && organization && (
        <LazyPane>
          <Organize item={organization} save={(x) => void put(x)} close={() => D('')} />
        </LazyPane>
      )}
      {dialog === 'delete' && organization && (
        <LazyPane>
          <DeleteDialog d={organization} close={() => D('')} finish={() => D('')} />
        </LazyPane>
      )}
      {goal && <TaskDialog initial={goal} close={() => setGoal(null)} />}
      <Reminders open={open} edit={edit} />
      <TeamReminderHost account={s.account?.id} open={openRoom} />
    </div>
  )
}
function App() {
  const { space } = useWorkspace()
  return (
    <>
      <Workspace key={space} />
      <Toast />
    </>
  )
}
// Keep the same root and sync timer when Vite hot-reloads this entry module.
const existingRoot = import.meta.hot?.data.root as ReturnType<typeof createRoot> | undefined
const root = existingRoot ?? createRoot(document.getElementById('root')!)
if (import.meta.hot) import.meta.hot.data.root = root
const match = location.pathname.match(/^\/s\/([\w-]+)$/)
if (match) root.render(<PublicPage token={match[1]} />)
else {
  root.render(<App />)
  if (!existingRoot)
    boot().catch((e) =>
      root.render(
        <main className="published">
          <h1>暂时无法使用本机存储</h1>
          <p>
            {native ? '请检查设备存储空间并重新打开应用。' : '请在允许网站保存数据的普通浏览器窗口中打开。'}
            {e.message}
          </p>
          <button onClick={() => location.reload()}>重试</button>
        </main>,
      ),
    )
}
if (!native && 'serviceWorker' in navigator && import.meta.env.PROD)
  navigator.serviceWorker.register('/sw.js').catch(() => notify('离线启动不可用，请检查连接'))

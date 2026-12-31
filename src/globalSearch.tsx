import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { BookOpen, CheckCircle2, ChevronRight, ListChecks, Search, Users } from 'lucide-react'
import { type Entry, type Item } from './data'
import { type EditTask, type ViewDoc, Modal, Empty, DocRow } from './ui'
import { pairs } from './plans'
import { shelf, type Book } from './bookShelf'
import type { TeamDoc } from './teamClient'
import {
  bookHaystack,
  inScope,
  matchesQuery,
  noteHaystack,
  roomHaystack,
  searchScopes,
  type SearchScope,
} from './searchIndex'
import './globalSearch.css'

type Hit =
  | { kind: '笔记'; id: string; entry: Entry }
  | { kind: '计划'; id: string; item: Item; task: Item['tasks'][number] }
  | { kind: '协作文档'; id: string; room: TeamDoc }
  | { kind: '电子书'; id: string; book: Book }

export function GlobalSearch({
  entries,
  items,
  rooms,
  space,
  open,
  edit,
  openRoom,
  openBook,
  close,
}: {
  entries: Entry[]
  items: Item[]
  rooms: TeamDoc[]
  space: string
  open: ViewDoc
  edit: EditTask
  openRoom: (id: string) => void
  openBook: (id: string) => void
  close: () => void
}) {
  const [query, Q] = useState('')
  const [scope, setScope] = useState<SearchScope>('全部')
  const [books, setBooks] = useState<Book[]>([])
  const [active, setActive] = useState(0)
  const [taskLimit, limitTasks] = useState(6)
  const [docLimit, limitDocs] = useState(50)
  useEffect(() => {
    let live = true
    void shelf(space).then((list) => {
      if (live) setBooks(list)
    })
    return () => {
      live = false
    }
  }, [space])
  const needle = query.trim()
  const notes = useMemo(
    () =>
      entries.filter((e) => !e.item.deleted && matchesQuery(noteHaystack(e.item), needle)),
    [entries, needle],
  )
  const tasks = useMemo(
    () => (needle ? pairs(items).filter(({ t }) => matchesQuery(t.text, needle)) : []),
    [items, needle],
  )
  const team = useMemo(
    () => rooms.filter((room) => !room.pending && matchesQuery(roomHaystack(room), needle)),
    [rooms, needle],
  )
  const novels = useMemo(
    () => books.filter((book) => matchesQuery(bookHaystack(book), needle)),
    [books, needle],
  )
  const hits = useMemo(() => {
    const list: Hit[] = []
    if (inScope(scope, '笔记')) {
      for (const { item, t } of tasks.slice(0, taskLimit))
        list.push({ kind: '计划', id: item.id + t.id, item, task: t })
      for (const entry of notes.slice(0, docLimit)) list.push({ kind: '笔记', id: entry.item.id, entry })
    }
    if (inScope(scope, '协作文档'))
      for (const room of team) list.push({ kind: '协作文档', id: room.id, room })
    if (inScope(scope, '电子书'))
      for (const book of novels) list.push({ kind: '电子书', id: book.id, book })
    return list
  }, [scope, tasks, taskLimit, notes, docLimit, team, novels])
  useEffect(() => {
    setActive(0)
  }, [needle, scope])
  function jump(hit: Hit) {
    close()
    if (hit.kind === '笔记') open(hit.entry.item.id)
    else if (hit.kind === '计划') edit(hit.item, hit.task)
    else if (hit.kind === '协作文档') openRoom(hit.room.id)
    else openBook(hit.book.id)
  }
  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((n) => Math.min(hits.length - 1, n + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((n) => Math.max(0, n - 1))
    } else if (e.key === 'Enter' && hits[active]) {
      e.preventDefault()
      jump(hits[active])
    }
  }
  const empty =
    !hits.length &&
    !(inScope(scope, '笔记') && needle && (tasks.length || notes.length))
  return (
    <Modal title="搜索" onClose={close} wide className="global-search">
      <div className="search-input">
        <Search />
        <input
          data-initial-focus
          aria-label="搜索笔记、协作文档和电子书"
          placeholder="搜索笔记、协作文档或电子书…"
          value={query}
          onChange={(e) => {
            Q(e.target.value)
            limitTasks(6)
            limitDocs(50)
          }}
          onKeyDown={onKey}
        />
      </div>
      <div className="search-scopes" role="tablist" aria-label="搜索分类">
        {searchScopes.map((label) => (
          <button
            key={label}
            role="tab"
            aria-selected={scope === label}
            className={scope === label ? 'active' : ''}
            onClick={() => setScope(label)}
          >
            {label}
          </button>
        ))}
      </div>
      {inScope(scope, '笔记') && needle && tasks.length > 0 && (
        <>
          <p className="hint">计划 · {tasks.length}</p>
          {tasks.slice(0, taskLimit).map(({ item, t }, i) => (
            <button
              className={'list-action' + (hits[active]?.id === item.id + t.id ? ' search-active' : '')}
              key={item.id + t.id}
              onClick={() => jump({ kind: '计划', id: item.id + t.id, item, task: t })}
            >
              {t.done ? <CheckCircle2 /> : <ListChecks />}
              <span className="grow">{t.text}</span>
              <small>{t.date || t.due || '未安排'}</small>
            </button>
          ))}
          {tasks.length > taskLimit && (
            <button className="text-btn" onClick={() => limitTasks(taskLimit + 10)}>
              更多计划
              <ChevronRight />
            </button>
          )}
        </>
      )}
      {inScope(scope, '笔记') && (
        <>
          <p className="hint">{needle ? notes.length + ' 篇笔记' : '最近编辑'}</p>
          {notes.slice(0, docLimit).map((entry) => (
            <div
              key={entry.item.id}
              className={hits[active]?.kind === '笔记' && hits[active].id === entry.item.id ? 'search-active' : ''}
            >
              <DocRow entry={entry} open={open} query={query} />
            </div>
          ))}
          {notes.length > docLimit && (
            <button className="text-btn" onClick={() => limitDocs(docLimit + 50)}>
              更多文档
              <ChevronRight />
            </button>
          )}
        </>
      )}
      {inScope(scope, '协作文档') && (
        <>
          <p className="hint">{needle ? team.length + ' 篇协作文档' : '协作文档'}</p>
          {team.map((room) => (
            <button
              className={'list-action' + (hits[active]?.id === room.id ? ' search-active' : '')}
              key={room.id}
              onClick={() => jump({ kind: '协作文档', id: room.id, room })}
            >
              <Users />
              <span className="grow">{room.title || '未命名协作文档'}</span>
              <small>
                {room.owner} · 协作文档
              </small>
            </button>
          ))}
        </>
      )}
      {inScope(scope, '电子书') && (
        <>
          <p className="hint">{needle ? novels.length + ' 本电子书' : '本机书架'}</p>
          {novels.map((book) => (
            <button
              className={'list-action' + (hits[active]?.id === book.id ? ' search-active' : '')}
              key={book.id}
              onClick={() => jump({ kind: '电子书', id: book.id, book })}
            >
              <BookOpen />
              <span className="grow">{book.title}</span>
              <small>
                {book.author || book.kind} · 电子书
              </small>
            </button>
          ))}
        </>
      )}
      {empty && (
        <Empty
          title={needle ? '没有找到相关内容' : '还没有可搜索的内容'}
          hint={
            needle
              ? '试试其他标题、标签、书名或关键词'
              : '输入关键词可以同时查找笔记、协作文档和电子书'
          }
        />
      )}
      <p className="hint search-help">
        使用上下方向键选择结果，按回车打开。笔记保存在个人空间，协作文档按成员权限显示，电子书在本机书架检索。
      </p>
    </Modal>
  )
}

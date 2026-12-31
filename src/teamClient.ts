import { useState, useEffect, useRef, useCallback } from 'react'
import { api, call, current, uid, localDB, NetworkError, notify, iso, type Item } from './data'
import { TeamBuffer, type Content, type Draft, type Update } from './teamSync'
import { serviceOrigin } from './native'

export const roles = { owner: '创建者', editor: '可编辑', commenter: '可评论', viewer: '只读' }
export type Role = keyof typeof roles
export const steps = { todo: '待开始', doing: '进行中', done: '已完成' }
export type Work = {
  room: string
  id: string
  version: number
  assignee: string | null
  text: string
  due: string
  status: keyof typeof steps
}
export type Member = { uid: string; email: string; role: Role; pending: number }
export type TeamDoc = {
  id: string
  title: string
  stamp: number
  owner: string
  role: Role
  pending: number
  archived: number
  people: number
  handoffTo?: string | null
  handoffEmail?: string | null
  handoffExpires?: number | null
}
export type Discussion = {
  id: string
  text: string
  quote: string
  author: string
  email: string
  stamp: number
  parent: string | null
  done: number
}
export type Section = 'tasks' | 'talk' | 'people' | 'versions'
export type Location = { id: string; section?: Section; task?: string }
type Library = { rooms: TeamDoc[]; tasks: Work[] }
export const canWrite = (role: Role) => role === 'owner' || role === 'editor'
export const late = (t: Work) => !!t.due && t.due < iso() && t.status !== 'done'
export const orderWork = (a: Work, b: Work) =>
  Number(a.status === 'done') - Number(b.status === 'done') ||
  (a.due || '9999').localeCompare(b.due || '9999')
export function useTeam(account?: string) {
  const [library, set] = useState<Library>({ rooms: [], tasks: [] })
  const [error, fail] = useState('')
  const [ready, loaded] = useState(false)
  const ticket = useRef(0)
  const refresh = useCallback(async () => {
    if (!account || account !== current().space) return
    const id = ++ticket.current
    try {
      const data = await call<Library>('team', undefined, account)
      if (id !== ticket.current) return
      set(data)
      fail('')
    } catch (e) {
      if (id === ticket.current) {
        if ((e as NetworkError).status === 401) set({ rooms: [], tasks: [] })
        fail((e as Error).message)
      }
    } finally {
      if (id === ticket.current) loaded(true)
    }
  }, [account])
  useEffect(() => {
    if (!account) return
    void refresh()
    const check = () => {
      if (!document.hidden) void refresh()
    }
    const timer = setInterval(check, 6000)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    return () => {
      ticket.current++
      clearInterval(timer)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
    }
  }, [refresh, account])
  return {
    ...library,
    ready,
    error,
    refresh,
    invitations: library.rooms.filter((r) => r.pending),
    mine: library.tasks.filter((t) => t.assignee === account).sort(orderWork),
  }
}
export type Team = ReturnType<typeof useTeam>
export type OpenRoom = (where: Location) => void
export async function manage(room: string, action: string, values: object = {}) {
  return api('team', { ...values, room, action })
}
type Live = {
  role: Role
  meta: number
  seq: number
  members: Member[]
  active: { uid: string; device: string }[]
  tasks: Work[]
  comments: Discussion[]
  handoff?: { to: string; email: string; expires: number } | null
}
type Reply = Live & { updates: Update[]; doc?: Content & { assets: Item['assets'] } }
const tab = sessionStorage.getItem('cn-active-tab') || uid()
sessionStorage.setItem('cn-active-tab', tab)
export function draftPrefix(account: string) {
  return account + ':team:' + encodeURIComponent(serviceOrigin) + ':'
}
export async function roomDrafts(account: string) {
  const prefix = draftPrefix(account)
  const db = await localDB
  const keys = (await db.getAllKeys('meta', IDBKeyRange.bound(prefix, prefix + '~'))) as string[]
  const rows = await Promise.all(
    keys.map(async (key) => {
      const [id, client] = key.slice(prefix.length).split(':')
      const draft = (await db.get('meta', key)) as Draft | undefined
      return { key, id, draft, own: client === tab }
    }),
  )
  return rows.filter((r) => r.draft)
}
export function useRoom(room: string, account: string) {
  const [info, render] = useState<Live>({
    role: 'viewer',
    meta: -1,
    seq: 0,
    members: [],
    active: [],
    tasks: [],
    comments: [],
    handoff: null,
  })
  const [error, setError] = useState(''),
    [blocked, block] = useState(false),
    [localError, localFail] = useState(false)
  const [doc, display] = useState<Content | null>(null),
    [dirty, mark] = useState(false)
  const assets = useRef<Item['assets']>({})
  const buffer = useRef<TeamBuffer | null>(null)
  const composing = useRef(false)
  const title = useRef<HTMLTextAreaElement>(null),
    body = useRef<HTMLTextAreaElement>(null)
  const poke = useRef<(ms?: number) => void>(() => {})
  const key = draftPrefix(account) + room + ':' + tab
  const saved = useRef(Promise.resolve())
  const persist = useCallback(() => {
    const b = buffer.current!
    const copy = b.queue.length ? b.draft() : null
    mark(!!copy)
    saved.current = saved.current
      .then(async () => {
        const db = await localDB
        if (copy) await db.put('meta', copy, key)
        else await db.delete('meta', key)
        localFail(false)
      })
      .catch(() => localFail(true))
  }, [key])
  function edit(values: Partial<Content>) {
    const b = buffer.current
    if (!b || !canWrite(info.role) || blocked) return
    const next = { title: values.title ?? b.title, body: values.body ?? b.body }
    if (next.title.length > 600 || next.body.length > 1000000) {
      notify('超出协作文档长度限制')
      return
    }
    b.change(next, uid())
    display(next)
    persist()
    poke.current(180)
  }
  useEffect(() => {
    let disposed = false,
      running = false,
      again = false,
      stop = false
    let timer = 0,
      meta = -1,
      initial = true,
      due = Infinity
    function schedule(ms = 0) {
      if (disposed || stop) return
      if (running) {
        again = true
        return
      }
      // Continuous typing must not postpone the first pending upload.
      const deadline = Date.now() + ms
      if (deadline >= due) return
      due = deadline
      clearTimeout(timer)
      timer = window.setTimeout(refresh, ms)
    }
    poke.current = schedule
    async function refresh() {
      due = Infinity
      if (disposed || running || stop || current().space !== account) return
      if (current().expired) {
        stop = true
        block(true)
        setError('登录已到期，请重新登录')
        return
      }
      if (composing.current) {
        schedule(250)
        return
      }
      running = true
      again = false
      let delay = document.hidden ? 5500 : 1000
      try {
        const old = buffer.current
        if (initial && !old) {
          const pending = (await (await localDB).get('meta', key)) as Draft | undefined
          if (disposed) return
          if (pending) {
            buffer.current = new TeamBuffer(pending)
            mark(true)
            display({ title: pending.title, body: pending.body })
          }
        }
        const data = await call<Reply>(
          'team/live',
          { room, tab, after: initial ? -1 : old!.seq, meta, change: initial ? undefined : old!.next() },
          account,
        )
        if (disposed || composing.current) return
        if (initial) {
          const pending = buffer.current?.queue.length
          const source = data.doc!
          assets.current = source.assets
          if (!pending) buffer.current = new TeamBuffer({ ...source, seq: data.seq, pending: [] })
          initial = false
          mark(!!pending)
          if (pending) again = true
        } else {
          const b = old!
          const hadPending = b.queue.length > 0
          const changes = b.receive(data.updates, account)
          if (hadPending) persist()
          if (b.queue.length || b.seq < data.seq) again = true
          for (const field of ['title', 'body'] as const) {
            const control = field === 'title' ? title.current : body.current
            if (control && document.activeElement === control && changes.length) {
              let start = control.selectionStart || 0,
                end = control.selectionEnd || 0
              for (const change of changes) {
                start = change[field].mapPos(start, 1)
                end = change[field].mapPos(end, 1)
              }
              control.value = b[field]
              control.setSelectionRange(start, end)
            }
          }
        }
        const b = buffer.current!
        meta = data.meta
        display((prev) =>
          prev && prev.body === b.body && prev.title === b.title ? prev : { body: b.body, title: b.title },
        )
        render((prev) => ({
          role: data.role,
          seq: b.seq,
          meta,
          members: data.members,
          active: data.active,
          tasks: data.tasks ?? prev.tasks,
          comments: data.comments ?? prev.comments,
          handoff: data.handoff === undefined ? prev.handoff : data.handoff,
        }))
        setError('')
      } catch (e) {
        if (disposed) return
        const err = e as NetworkError
        if ([400, 401, 403, 409, 413].includes(err.status)) {
          if (err.status === 409 && !buffer.current?.queue.length) {
            initial = true
            again = true
            return
          }
          stop = true
          block(true)
        }
        setError(err.message)
        delay = 3000
        again = false
      } finally {
        running = false
        if (!disposed && !stop) schedule(again ? 0 : delay)
      }
    }
    const wake = () => schedule()
    const unload = (e: BeforeUnloadEvent) => {
      if (buffer.current?.queue.length) e.preventDefault()
    }
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('beforeunload', unload)
    schedule()
    return () => {
      disposed = true
      clearTimeout(timer)
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('beforeunload', unload)
    }
  }, [room, account, key, persist])
  async function command(action: string, values: object = {}) {
    const result = await manage(room, action, values)
    poke.current()
    return result
  }
  async function discard() {
    await saved.current
    await (await localDB).delete('meta', key)
    buffer.current = null
    mark(false)
  }
  return {
    room,
    account,
    info,
    doc,
    dirty,
    error,
    blocked,
    localError,
    assets: assets.current,
    composing,
    title,
    body,
    edit,
    command,
    discard,
    refresh: () => poke.current(),
  }
}
export type Session = ReturnType<typeof useRoom>

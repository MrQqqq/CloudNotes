import { useSyncExternalStore } from 'react'
import { iso } from './calendar.ts'
export { iso, monday, shift } from './calendar.ts'
import { openDB } from 'idb'
import { native, platform, serviceOrigin, mobileRequest } from './native.ts'
import type { z } from 'zod'
import { schema, taskSchema, rowsOf, visibleTitle, stripAnchors } from '../shared/model.mjs'
import { ensureAnchors, findLinkedRow, writeChecklistLine, type CheckRow } from './planLinks.ts'
import { advanceRecurring } from './planRecurrence.ts'
export { visibleTitle, rowsOf, schema, stripAnchors }
export { ensureAnchors } from './planLinks.ts'
export type Item = z.infer<typeof schema>
export type Task = z.infer<typeof taskSchema>
export type Account = { id: string; email: string; sid: string }
export type Entry = {
  item: Item
  seq: number
  op: string
  device: string
  sending?: { op: string; item: Item; base: number }
}
export type Share = { id: string; token: string; stamp: number; expires: number; seq: number; hidden: number }
export type Version = { seq: number; stamp: number; device: string }
export const mobile = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)
export const device = () =>
  native
    ? platform + ' · CloudNotes'
    : mobile()
      ? /iPhone/.test(navigator.userAgent)
        ? 'iPhone'
        : '手机端'
      : /Win/.test(navigator.userAgent)
        ? 'Windows 电脑'
        : /Mac/.test(navigator.userAgent)
          ? 'Mac'
          : '网页版'
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('')

export const when = (t: number) =>
  new Date(t).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const relative = (t: number) =>
  Date.now() - t < 60000
    ? '刚刚'
    : Date.now() - t < 3600000
      ? Math.floor((Date.now() - t) / 60000) + ' 分钟前'
      : when(t)
export const blank = (kind: Item['kind'] = 'doc', data: Partial<Item> = {}): Item => ({
  id: uid(),
  kind,
  title: '',
  body: '',
  created: Date.now(),
  time: Date.now(),
  folder: '',
  tags: [],
  star: false,
  deleted: 0,
  archived: false,
  mode: 'rich',
  tasks: [],
  assets: {},
  ...data,
})
export const task = (text = '', date = iso()): Task => ({
  text,
  id: uid(),
  done: false,
  at: 0,
  due: '',
  date,
})
export const isDoc = (v: Item) => v.kind === 'memo' || v.kind === 'doc'
export const plain = (s: string) =>
  stripAnchors(s)
    .replace(/<\/?(?:u|mark|sup|sub|span)>|<span data-(?:ink|font|layout)="[a-z0-9-]+">/gi, '')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' [图片] ')
    .replace(/\[\[(?:[^\]|\n]+\|)?([^\]\n]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(^|\n)\s{0,3}(?:#{1,6}\s+|>\s?|[-+*]\s+(?:\[[xX ]\]\s+)?)/g, ' ')
    .replace(/[\x60*_~]/g, '')
    .trim()
export function reconcile(doc: Item, body: string) {
  const rows = rowsOf(body) as CheckRow[],
    before = rowsOf(doc.body) as CheckRow[]
  const tasks = doc.tasks.map((t) => {
    if (t.whole || t.line === undefined) return t
    const row = findLinkedRow(t, rows, before, doc.tasks)
    if (!row || !row.raw || row.raw.length > 5000) return { ...t, detached: true }
    return {
      ...t,
      ...row,
      anchor: t.anchor || row.anchor,
      text: plain(row.raw) || row.raw,
      at: t.done && !row.done && t.at < Date.now() ? 0 : t.at,
      detached: false,
    }
  })
  return ensureAnchors({ ...doc, body, tasks })
}
export function withTask(d: Item, t: Task): Item {
  const source = ensureAnchors(d)
  const was = source.tasks.find((x) => x.id === t.id)
  if (was?.done && !t.done && t.at < Date.now()) t = { ...t, at: 0 }
  if (was?.anchor && !t.anchor) t = { ...t, anchor: was.anchor }
  let body = source.body
  if (t.line !== undefined && !t.detached) {
    const rows = rowsOf(body) as CheckRow[]
    const row =
      (t.anchor && rows.find((r) => r.anchor === t.anchor)) ||
      rows.find((r) => r.line === t.line && r.raw === t.raw)
    if (row) {
      const lines = body.split('\n')
      if (was ? was.text !== t.text : t.text !== (plain(row.raw) || row.raw)) t = { ...t, raw: t.text }
      const anchor = t.anchor || row.anchor
      if (anchor) t = { ...t, anchor, line: row.line }
      lines[row.line] = writeChecklistLine(lines[row.line], t.done, t.raw || row.raw, anchor)
      body = lines.join('\n')
    } else t = { ...t, detached: true }
  }
  return {
    ...source,
    body,
    title: source.kind === 'task' ? t.text.slice(0, 600) : source.title,
    tasks: was ? source.tasks.map((x) => (x.id === t.id ? t : x)) : [...source.tasks, t],
  }
}
export function settlePlans(doc: Item, today?: string) {
  let next = ensureAnchors(doc)
  for (const task of [...next.tasks]) {
    const current = next.tasks.find((t) => t.id === task.id)
    if (current?.repeat && current.done) next = withTask(next, advanceRecurring(current, today))
  }
  return next
}
export function cloneDoc(item: Item): Item {
  return {
    ...item,
    id: uid(),
    created: Date.now(),
    tasks: item.tasks.map((t) => ({ ...t, id: uid(), at: 0 })),
  }
}
export class NetworkError extends Error {
  status: number
  constructor(msg: string, status = 0) {
    super(msg)
    this.status = status
  }
}
export async function call<T = any>(path: string, body?: unknown, account?: string): Promise<T> {
  try {
    if (native) {
      const { status, data } = await mobileRequest(path, body, account)
      if (status < 200 || status >= 300) throw new NetworkError(data?.error || '暂未连接到同步服务', status)
      return data as T
    }
    const res = await fetch('/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'x-cloudnotes': '1',
        'x-xuye': '1',
        'x-account': account || '',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(path === 'me' ? 4500 : 20000),
    })
    const data = await res.json()
    if (!res.ok) throw new NetworkError(data.error || '请求失败', res.status)
    return data
  } catch (e) {
    if (e instanceof NetworkError) throw e
    throw new NetworkError('暂未连接到同步服务')
  }
}
// Keep the v1 browser and Android database names intact across upgrades.
const rememberedKey = native ? 'remembered:' + serviceOrigin : 'remembered'
const dbName = !native ? 'xuye-v1' : platform === 'Android' ? 'cloudnotes-android-v1' : 'cloudnotes-apple-v1'
export const localDB = openDB(dbName, 1, {
  upgrade(db) {
    db.createObjectStore('items')
    db.createObjectStore('localVersions')
    db.createObjectStore('meta')
  },
})
const historyAt = new Map<string, number>()
export async function localEntries(space: string) {
  return (await localDB).getAll('items', IDBKeyRange.bound(space + ':', space + ':~')) as Promise<Entry[]>
}
export const localKey = (id: string, space = state.space) => space + ':' + id
async function clearLocal(space: string) {
  const db = await localDB
  const tx = db.transaction(['items', 'localVersions', 'meta'], 'readwrite')
  for (const type of ['items', 'localVersions', 'meta'])
    await tx.objectStore(type).delete(IDBKeyRange.bound(space + ':', space + ':~'))
  await tx.done
}
let state = {
  ready: false,
  space: 'guest',
  account: null as Account | null,
  entries: {} as Record<string, Entry>,
  verify: false,
  invite: false,
  desktop: false,
  apk: false,
  temporaryLan: false,
  vapid: '',
  last: 0,
  busy: false,
  offline: false,
  expired: false,
  error: '',
  saving: 0,
  storageError: false,
  offer: false,
}
const listeners = new Set<() => void>()
const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('xuye') : null
const publish = (s: Partial<typeof state>) => {
  state = { ...state, ...s }
  listeners.forEach((f) => f())
}
export const useWorkspace = () =>
  useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => {
        listeners.delete(cb)
      }
    },
    () => state,
  )
export const current = () => state
export const api = <T = any>(path: string, body?: unknown) => call<T>(path, body, state.account?.id)
export const notify = (message: string) =>
  window.dispatchEvent(new CustomEvent('message-xy', { detail: message }))
export const pending = () => Object.values(state.entries).filter((e) => !!e.op)
async function cacheEntry(entry: Entry, space: string) {
  const k = localKey(entry.item.id, space)
  const db = await localDB
  await db.put('items', entry, k)
  channel?.postMessage({ space, id: entry.item.id })
}
async function change(entry: Entry) {
  const id = entry.item.id,
    space = state.space
  publish({ entries: { ...state.entries, [id]: entry }, saving: state.saving + 1 })
  try {
    await cacheEntry(entry, space)
  } catch {
    publish({ storageError: true, error: '本机写入失败，请立即导出备份' })
  } finally {
    publish({ saving: Math.max(0, state.saving - 1) })
  }
}
let debounce = 0
export function put(doc: Item, checkpoint = false) {
  const previous = state.entries[doc.id],
    k = localKey(doc.id)
  const item = { ...doc, time: Date.now() }
  if (previous && (!historyAt.has(k) || Date.now() - historyAt.get(k)! > 60000 || checkpoint)) {
    historyAt.set(k, Date.now())
    const v = previous.item
    void localDB
      .then(async (db) => {
        const tx = db.transaction('localVersions', 'readwrite')
        const list = (await tx.store.get(k)) || []
        await tx.store.put(
          [v, ...list].filter((x: Item) => Date.now() - x.time < 30 * 86400000).slice(0, 15),
          k,
        )
        await tx.done
      })
      .catch(() => notify('历史空间不足，请导出备份'))
  }
  const op = state.account ? uid() : ''
  const promise = change({ item, op, device: device(), seq: previous?.seq || 0, sending: previous?.sending })
  clearTimeout(debounce)
  if (op) debounce = window.setTimeout(() => void sync(), 850)
  return promise
}
export async function versions(id: string): Promise<Item[]> {
  return ((await (await localDB).get('localVersions', localKey(id))) || []).filter(
    (v: Item) => Date.now() - v.time < 30 * 86400000,
  )
}
let syncing: Promise<void> | null = null
let after = 0
type Wire = { id: string; seq: number; item: Item | null; device: string }
async function accept(row: Wire) {
  const local = state.entries[row.id]
  if (local && row.seq <= local.seq) return
  if (local?.op) return
  if (!row.item) {
    const entries = { ...state.entries }
    delete entries[row.id]
    publish({ entries })
    await (await localDB).delete('items', localKey(row.id))
    await (await localDB).delete('localVersions', localKey(row.id))
  } else await change({ item: row.item, seq: row.seq, op: '', device: row.device })
}
async function upload(id: string, account: string) {
  let latest = state.entries[id]
  if (!latest?.op) return
  const sending = latest.sending || { op: latest.op, base: latest.seq, item: latest.item }
  if (!latest.sending) await change({ ...latest, sending })
  let res
  try {
    res = await call('save', sending, account)
  } catch (e) {
    // A rejected, oversized revision must not block a corrected edit forever.
    if (
      e instanceof NetworkError &&
      [400, 413].includes(e.status) &&
      state.space === account &&
      state.entries[id]?.sending?.op === sending.op
    ) {
      await change({ ...state.entries[id], sending: undefined })
    }
    throw e
  }
  if (state.space !== account) return
  latest = state.entries[id]
  if (!latest) return
  if (res.conflict) {
    const remote: Wire | null = res.current
    const copy = cloneDoc(latest.item)
    copy.title = ('[冲突副本] ' + visibleTitle(copy)).slice(0, 600)
    copy.deleted = 0
    copy.archived = false
    if (!isDoc(copy)) {
      copy.kind = 'doc'
      copy.body = copy.body || copy.tasks.map((t) => '- [ ] ' + t.text).join('\n')
    }
    const copied = put(copy)
    if (remote?.item) await change({ item: remote.item, seq: remote.seq, device: remote.device, op: '' })
    else {
      const entries = { ...state.entries }
      delete entries[id]
      publish({ entries })
      await (await localDB).delete('items', localKey(id))
    }
    await copied
    notify('两端有不同修改，本机版本已另存为冲突副本，提醒需重新设置')
  } else {
    const clean = latest.op === sending.op
    await change({
      ...latest,
      seq: res.seq,
      op: clean ? '' : latest.op,
      sending: undefined,
      item: clean && res.time ? { ...latest.item, time: res.time } : latest.item,
    })
  }
}
async function doSync() {
  const account = state.account?.id
  if (!state.ready || !account || state.expired) return
  if (navigator.onLine === false) {
    publish({ offline: true })
    return
  }
  publish({ busy: true })
  try {
    let failed = ''
    for (const rec of pending()) {
      try {
        await upload(rec.item.id, account)
        if (state.entries[rec.item.id]?.op) await upload(rec.item.id, account)
      } catch (e) {
        if (!(e instanceof NetworkError) || ![400, 413].includes(e.status)) throw e
        failed = '《' + visibleTitle(rec.item) + '》' + e.message
      }
    }
    while (account === state.space) {
      const page = await api<{ items: Wire[]; more: boolean }>('pull?after=' + after)
      for (const row of page.items) {
        await accept(row)
        after = row.seq
      }
      if (!page.more) break
    }
    publish({ last: Date.now(), offline: false, error: state.storageError ? state.error : failed })
  } catch (e) {
    const err = e as NetworkError
    publish({ expired: err.status === 401, offline: !err.status, error: err.message })
  } finally {
    publish({ busy: false })
  }
}
export function sync() {
  if (!syncing)
    syncing = doSync().finally(() => {
      syncing = null
    })
  return syncing
}
export async function flush() {
  clearTimeout(debounce)
  await sync()
  if (pending().length) await sync()
  if (state.expired || state.error || pending().length || state.storageError)
    throw new Error(state.error || '还有修改未同步，请联网后重试')
}
async function switchTo(account: Account | null, offer = false) {
  await syncing
  const space = account?.id || 'guest'
  const db = await localDB
  if (account) await db.put('meta', account, rememberedKey)
  else await db.delete('meta', rememberedKey)
  const list = await localEntries(space)
  after = 0
  const entries: Record<string, Entry> = {}
  for (const e of list) {
    if (!account && e.item.deleted && e.item.deleted < Date.now() - 30 * 86400000) {
      await db.delete('items', localKey(e.item.id, space))
      await db.delete('localVersions', localKey(e.item.id, space))
      continue
    }
    entries[e.item.id] = e
  }
  publish({
    ready: true,
    space,
    account,
    entries,
    last: 0,
    offer: !!account && offer && (await localEntries('guest')).length > 0,
    expired: false,
    offline: false,
    storageError: false,
    error: '',
  })
  void sync()
}
export async function signIn(body: object) {
  await syncing
  const u = await call<Account>('auth', { ...body, device: device() })
  await switchTo(u, true)
  channel?.postMessage({ account: true })
}
export async function importGuest() {
  if (!state.account) throw Error('请先登录')
  const db = await localDB
  const active = await localEntries('guest')
  for (const rec of active) {
    if (!state.entries[rec.item.id]) await put(rec.item)
  }
  await flush()
  for (const entry of active) {
    const sent = state.entries[entry.item.id]?.item
    const original = entry.item
    const fresh = await db.get('items', localKey(original.id, 'guest'))
    const same = (v: Item) =>
      JSON.stringify({ ...v, time: 0, deleted: !!v.deleted }) ===
      JSON.stringify({ ...original, time: 0, deleted: !!original.deleted })
    if (fresh && same(fresh.item) && sent && same(sent)) {
      await db.delete('items', localKey(entry.item.id, 'guest'))
      await db.delete('localVersions', localKey(entry.item.id, 'guest'))
    }
  }
  publish({ offer: false })
}
export function decline() {
  publish({ offer: false })
}
export async function signOut(erase?: string) {
  const prev = state.space
  const teamKey = prev + ':team:'
  if (await (await localDB).count('meta', IDBKeyRange.bound(teamKey, teamKey + '~'))) {
    throw Error('协作空间有未同步的草稿，请先同步或导出并移除草稿')
  }
  if (!state.expired) {
    await flush()
    if (erase) await api('account', { action: 'erase', password: erase })
    else await api('logout', {})
  }
  const clear = !pending().length && !state.storageError
  if (clear) await clearLocal(prev)
  await switchTo(null)
  channel?.postMessage({ account: true })
}
export async function boot() {
  const db = await localDB
  const saved = await db.get('meta', rememberedKey)
  try {
    const info = await call('me')
    if (saved && !info.account && (await localEntries(saved.id)).some((e) => e.op))
      notify('上次账号还有本机修改，请重新登录原账号继续同步')
    publish({
      verify: info.verify,
      invite: info.invite,
      desktop: info.desktop,
      apk: !!info.apk,
      temporaryLan: info.temporaryLan,
      vapid: info.vapid,
    })
    await switchTo(info.account)
    void import('./webClip.ts').then((mod) => mod.pullLocalClips()).catch(() => {})
  } catch (e) {
    if (!(e instanceof NetworkError)) throw e
    await switchTo(saved || null)
    publish({ offline: true })
    if (saved) notify('已打开离线副本，联网后将自动同步')
  }
  if (channel)
    channel.onmessage = async ({ data }) => {
      if (data.account) {
        // Other tabs must also leave the signed-out space. Changes are persisted before reload.
        if (state.storageError) {
          publish({ expired: true, error: '账号已切换，请先导出本机更改' })
          return
        }
        if (state.saving) await db.transaction('items', 'readonly').done
        location.reload()
        return
      }
      if (data.space !== state.space || state.entries[data.id]?.op) return
      const fresh = await db.get('items', localKey(data.id))
      if (
        fresh &&
        (fresh.seq > (state.entries[data.id]?.seq || 0) ||
          fresh.item.time >= (state.entries[data.id]?.item.time || 0))
      )
        publish({ entries: { ...state.entries, [data.id]: fresh } })
    }
  setInterval(() => void sync(), 4500)
  window.addEventListener('online', () => {
    publish({ offline: false })
    void sync()
  })
  window.addEventListener('offline', () => publish({ offline: true }))
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' || pending().length) void sync()
  })
  window.addEventListener('beforeunload', (e) => {
    if (state.saving || state.storageError) e.preventDefault()
  })
}

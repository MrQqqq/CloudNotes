import { openDB } from 'idb'
import { iso } from './calendar.ts'

export type FocusPrefs = {
  focus: number
  shortBreak: number
  longBreak: number
  rounds: number
}

export type FocusSession = {
  id: string
  taskId?: string
  taskText?: string
  started: number
  ended: number
  minutes: number
  kind: 'focus' | 'short' | 'long'
  day: string
}

export const defaultFocusPrefs: FocusPrefs = {
  focus: 25,
  shortBreak: 5,
  longBreak: 15,
  rounds: 4,
}

let focusDB: ReturnType<typeof openDB> | undefined
const dbPromise = () =>
  (focusDB ||= openDB('cloudnotes-focus-v1', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains('sessions')) db.createObjectStore('sessions', { keyPath: 'id' })
      if (!db.objectStoreNames.contains('prefs')) db.createObjectStore('prefs')
    },
  }))
export async function closeFocusDB() {
  const db = await focusDB
  db?.close()
  focusDB = undefined
}

const clamp = (value: number, min: number, max: number, fallback: number) => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}

export function normalizePrefs(input: Partial<FocusPrefs> = {}): FocusPrefs {
  return {
    focus: clamp(input.focus ?? defaultFocusPrefs.focus, 1, 180, 25),
    shortBreak: clamp(input.shortBreak ?? defaultFocusPrefs.shortBreak, 1, 60, 5),
    longBreak: clamp(input.longBreak ?? defaultFocusPrefs.longBreak, 1, 90, 15),
    rounds: clamp(input.rounds ?? defaultFocusPrefs.rounds, 2, 8, 4),
  }
}

export async function loadFocusPrefs() {
  const saved = (await (await dbPromise()).get('prefs', 'focus')) as FocusPrefs | undefined
  return normalizePrefs(saved)
}

export async function saveFocusPrefs(prefs: Partial<FocusPrefs>) {
  const next = normalizePrefs(prefs)
  await (await dbPromise()).put('prefs', next, 'focus')
  return next
}

export async function logFocusSession(session: Omit<FocusSession, 'id' | 'day'> & { id?: string; day?: string }) {
  const row: FocusSession = {
    ...session,
    id: session.id || Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join(''),
    day: session.day || iso(new Date(session.ended)),
  }
  await (await dbPromise()).put('sessions', row)
  return row
}

export async function listFocusSessions() {
  return ((await (await dbPromise()).getAll('sessions')) as FocusSession[]).sort((a, b) => b.ended - a.ended)
}

export async function todayFocusStats(day = iso()) {
  const sessions = (await listFocusSessions()).filter((s) => s.day === day && s.kind === 'focus')
  return {
    count: sessions.length,
    minutes: sessions.reduce((n, s) => n + s.minutes, 0),
    sessions,
  }
}

import { iso } from './calendar.ts'
import { rruleOf, repeatFromRrule, type RepeatRule } from './planRecurrence.ts'
import type { Item, Task } from './data.ts'

export type CalendarEvent = {
  uid: string
  text: string
  date: string
  due: string
  at: number
  done: boolean
  priority?: number
  repeat?: RepeatRule
  description: string
}

const fold = (line: string) => {
  const bytes = new TextEncoder().encode(line)
  if (bytes.length <= 74) return line
  const parts: string[] = []
  let current = ''
  for (const ch of line) {
    const next = current + ch
    if (new TextEncoder().encode(next).length > 74) {
      parts.push(current)
      current = ' ' + ch
    } else current = next
  }
  if (current) parts.push(current)
  return parts.join('\r\n')
}

const escapeText = (value: string) =>
  value.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;')

const unescapeText = (value: string) =>
  value.replace(/\\n/gi, '\n').replace(/\\,/g, ',').replace(/\\;/g, ';').replace(/\\\\/g, '\\')

const stamp = (time = Date.now()) => {
  const d = new Date(time)
  return (
    d.getUTCFullYear() +
    String(d.getUTCMonth() + 1).padStart(2, '0') +
    String(d.getUTCDate()).padStart(2, '0') +
    'T' +
    String(d.getUTCHours()).padStart(2, '0') +
    String(d.getUTCMinutes()).padStart(2, '0') +
    String(d.getUTCSeconds()).padStart(2, '0') +
    'Z'
  )
}

const compactDay = (day: string) => day.replace(/-/g, '')
const dashedDay = (value: string) => value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6, 8)

function parseIcsDate(value: string, params: string) {
  const raw = value.trim()
  if (/^\d{8}$/.test(raw) || params.includes('VALUE=DATE'))
    return { day: dashedDay(raw.slice(0, 8)), at: 0, allDay: true }
  const m = raw.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/)
  if (!m) return { day: '', at: 0, allDay: true }
  if (m[7]) {
    const at = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
    return { day: iso(new Date(at)), at, allDay: false }
  }
  const local = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
  return { day: iso(local), at: local.getTime(), allDay: false }
}

function unfold(source: string) {
  return source.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

function icsPriority(priority?: number) {
  if (priority === 1) return 1
  if (priority === 2) return 5
  if (priority === 3) return 6
  if (priority === 4) return 9
  return 0
}

function fromIcsPriority(value: number) {
  if (!value) return
  if (value <= 2) return 1
  if (value <= 5) return 2
  if (value <= 7) return 3
  return 4
}

export function exportPlansIcs(items: Item[], now = Date.now()) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//CloudNotes//计划//CN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ]
  for (const item of items) {
    if (item.deleted) continue
    for (const task of item.tasks) {
      if (!task.date && !task.due) continue
      const start = task.date || task.due
      const end = task.due || task.date
      lines.push('BEGIN:VEVENT')
      lines.push('UID:' + task.id + '@cloudnotes')
      lines.push('DTSTAMP:' + stamp(now))
      if (task.at) {
        const local = new Date(task.at)
        const localStamp =
          local.getFullYear() +
          String(local.getMonth() + 1).padStart(2, '0') +
          String(local.getDate()).padStart(2, '0') +
          'T' +
          String(local.getHours()).padStart(2, '0') +
          String(local.getMinutes()).padStart(2, '0') +
          '00'
        lines.push('DTSTART:' + localStamp)
      } else {
        lines.push('DTSTART;VALUE=DATE:' + compactDay(start))
        const next = new Date(end + 'T12:00:00')
        next.setDate(next.getDate() + 1)
        lines.push('DTEND;VALUE=DATE:' + compactDay(iso(next)))
      }
      if (task.due) lines.push('DUE;VALUE=DATE:' + compactDay(task.due))
      lines.push('SUMMARY:' + escapeText(task.text))
      if (item.kind !== 'task') lines.push('DESCRIPTION:' + escapeText('来源 · ' + (item.title || '文档计划')))
      if (task.priority) lines.push('PRIORITY:' + icsPriority(task.priority))
      const rule = rruleOf(task.repeat)
      if (rule) lines.push('RRULE:' + rule)
      if (task.done) lines.push('STATUS:COMPLETED')
      lines.push('END:VEVENT')
    }
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}

export function importPlansIcs(source: string): CalendarEvent[] {
  const events: CalendarEvent[] = []
  let current: Record<string, { params: string; value: string }> | null = null
  for (const line of unfold(source)) {
    if (line === 'BEGIN:VEVENT') {
      current = {}
      continue
    }
    if (line === 'END:VEVENT') {
      if (current) {
        const summary = unescapeText(current.SUMMARY?.value || '').trim()
        if (summary) {
          const start = current.DTSTART ? parseIcsDate(current.DTSTART.value, current.DTSTART.params) : null
          const dueRaw = current.DUE || current.DTEND
          const due = dueRaw ? parseIcsDate(dueRaw.value, dueRaw.params) : null
          let dueDay = due?.day || ''
          if (due && !current.DUE && current.DTEND && due.allDay && dueDay) {
            const prev = new Date(dueDay + 'T12:00:00')
            prev.setDate(prev.getDate() - 1)
            dueDay = iso(prev)
          }
          const date = start?.day || dueDay
          events.push({
            uid: current.UID?.value || '',
            text: summary.slice(0, 600),
            date,
            due: dueDay && dueDay !== date ? dueDay : '',
            at: start && !start.allDay ? start.at : 0,
            done: (current.STATUS?.value || '').toUpperCase() === 'COMPLETED',
            priority: fromIcsPriority(Number(current.PRIORITY?.value) || 0),
            repeat: current.RRULE ? repeatFromRrule(current.RRULE.value) : undefined,
            description: unescapeText(current.DESCRIPTION?.value || ''),
          })
        }
      }
      current = null
      continue
    }
    if (!current) continue
    const cut = line.indexOf(':')
    if (cut < 0) continue
    const left = line.slice(0, cut)
    const value = line.slice(cut + 1)
    const [name, ...params] = left.split(';')
    current[name.toUpperCase()] = { params: params.join(';').toUpperCase(), value }
  }
  return events
}

export function eventsToTasks(events: CalendarEvent[], makeId: () => string): { title: string; task: Task }[] {
  return events.map((event) => ({
    title: event.text,
    task: {
      id: makeId(),
      text: event.text,
      date: event.date,
      due: event.due,
      at: event.at > Date.now() ? event.at : 0,
      done: event.done,
      ...(event.priority ? { priority: event.priority } : {}),
      ...(event.repeat ? { repeat: event.repeat } : {}),
    },
  }))
}

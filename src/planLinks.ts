import { joinAnchor, rowsOf, splitAnchor } from '../shared/model.mjs'
import type { Item, Task } from './data.ts'

export type CheckRow = {
  line: number
  raw: string
  done: boolean
  anchor?: string
}

export function newAnchor() {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => n.toString(16).padStart(2, '0')).join('')
}

export function findLinkedRow(task: Task, rows: CheckRow[], before: CheckRow[], tasks: Task[]) {
  if (task.whole || task.line === undefined) return
  if (task.anchor) {
    const hits = rows.filter((r) => r.anchor === task.anchor)
    if (hits.length === 1) return hits[0]
    if (hits.length > 1) return hits.find((r) => r.line === task.line) || hits[0]
  }
  const candidates = rows.filter((r) => r.raw === task.raw)
  if (candidates.length === 1) return candidates[0]
  if (candidates.length > 1 && before.filter((r) => r.raw === task.raw).length === candidates.length)
    return candidates.find((r) => r.line === task.line)
  if (!candidates.length && !task.detached && rows.length === before.length)
    return rows.find((r) => r.line === task.line && !tasks.some((k) => k.id !== task.id && k.raw === r.raw))
}

export function writeChecklistLine(line: string, done: boolean, raw: string, anchor?: string) {
  return line.replace(/^(\s*[-+*]\s+\[)[ xX](\]\s+).*$/, (_, a, b) => a + (done ? 'x' : ' ') + b + joinAnchor(raw, anchor))
}

export function stampLine(body: string, line: number, anchor: string) {
  const lines = body.split('\n')
  const current = lines[line]
  if (current === undefined) return body
  const m = current.match(/^(\s*[-+*]\s+\[)([ xX])(\]\s+)(.*)$/)
  if (!m) return body
  const parsed = splitAnchor(m[4])
  lines[line] = m[1] + m[2] + m[3] + joinAnchor(parsed.raw, parsed.anchor || anchor)
  return lines.join('\n')
}

export function ensureAnchors(doc: Item): Item {
  let body = doc.body
  const tasks = doc.tasks.map((task) => {
    if (task.whole || task.detached || task.line === undefined) return task
    const rows = rowsOf(body) as CheckRow[]
    const row =
      (task.anchor && rows.find((r) => r.anchor === task.anchor)) ||
      rows.find((r) => r.line === task.line && r.raw === task.raw) ||
      rows.find((r) => r.raw === task.raw && rows.filter((x) => x.raw === task.raw).length === 1)
    if (!row) return task
    const anchor = task.anchor || row.anchor || newAnchor()
    if (row.anchor !== anchor) body = stampLine(body, row.line, anchor)
    return { ...task, anchor, line: row.line, raw: row.raw }
  })
  return { ...doc, body, tasks }
}

export function attachChecklist(doc: Item, line: number) {
  const rows = rowsOf(doc.body) as CheckRow[]
  const row = rows.find((r) => r.line === line)
  if (!row) return { doc, row }
  const attached = doc.tasks.find(
    (t) => !t.detached && ((row.anchor && t.anchor === row.anchor) || t.line === row.line),
  )
  const anchor = attached?.anchor || row.anchor || newAnchor()
  const body = row.anchor === anchor ? doc.body : stampLine(doc.body, line, anchor)
  return {
    doc: { ...doc, body },
    row: { ...row, anchor },
    attached: attached ? { ...attached, anchor, line: row.line, raw: row.raw } : undefined,
  }
}

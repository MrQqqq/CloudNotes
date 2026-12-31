import { z } from 'zod'
export const key = z.string().regex(/^[\w-]{1,90}$/)
const day = z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/)
export const repeatSchema = z.object({
  kind: z.enum(['daily', 'weekdays', 'weekly', 'monthly', 'interval']),
  n: z.number().int().min(1).max(365).optional(),
  unit: z.enum(['day', 'week']).optional(),
})
export const taskSchema = z.object({
  id: key,
  text: z.string().min(1).max(5000),
  date: day,
  due: day,
  at: z.number().int().nonnegative(),
  done: z.boolean(),
  line: z.number().int().optional(),
  raw: z.string().optional(),
  whole: z.boolean().optional(),
  detached: z.boolean().optional(),
  goal: day.optional(),
  priority: z.number().int().min(1).max(4).optional(),
  repeat: repeatSchema.optional(),
  lastDone: day.optional(),
  doneCount: z.number().int().nonnegative().optional(),
  anchor: key.optional(),
  start: z.number().int().min(0).max(1439).optional(),
  end: z.number().int().min(1).max(1440).optional(),
})
export const schema = z.object({
  id: key,
  kind: z.enum(['memo', 'doc', 'task', 'week', 'folder']),
  title: z.string().max(600),
  body: z.string().max(1000000),
  created: z.number().nonnegative(),
  time: z.number().nonnegative(),
  deleted: z.number().nonnegative(),
  folder: z.string().max(90),
  tags: z.array(z.string().max(80)).max(100),
  star: z.boolean(),
  archived: z.boolean(),
  mode: z.enum(['rich', 'md']),
  tasks: z.array(taskSchema).max(1500),
  week: day.optional(),
  assets: z.record(
    z.string().regex(/^[a-zA-Z0-9_-]+\.(webp|png|jpeg)$/),
    z
      .string()
      .refine((v) => v.length < 3200000 && /^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(v)),
  ),
  position: z.number().nonnegative().optional(),
})
const ANCHOR_TAIL =
  /(?:\s*<!--\s*cn:([\w-]{1,90})\s*-->|\s*&lt;!--\s*cn:([\w-]{1,90})\s*--&gt;)\s*$/i
export function splitAnchor(raw) {
  const text = String(raw || '')
  const m = text.match(ANCHOR_TAIL)
  if (!m) return { raw: text.trim(), anchor: '' }
  return { raw: text.slice(0, m.index).trim(), anchor: m[1] || m[2] || '' }
}
export function joinAnchor(raw, anchor) {
  const clean = splitAnchor(raw).raw
  return anchor ? clean + ' <!--cn:' + anchor + '-->' : clean
}
export function stripAnchors(source) {
  return String(source || '')
    .replace(/\s*<!--\s*cn:[\w-]{1,90}\s*-->/gi, '')
    .replace(/\s*&lt;!--\s*cn:[\w-]{1,90}\s*--&gt;/gi, '')
}
export function visibleTitle(item) {
  return (
    item.title.trim() ||
    stripAnchors(item.body)
      .replace(/<\/?(?:u|mark|sup|sub|span)>|<span data-(?:ink|font|layout)="[a-z0-9-]+">/gi, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .trim()
      .split('\n')[0]
      .replace(/^[#>\s*-]+/, '')
      .slice(0, 56) ||
    (Object.keys(item.assets).length ? '图片备忘' : '未命名文档')
  )
}
// Keep line numbers in source order. Fenced code is never a list of tasks.
export function rowsOf(md) {
  const rows = []
  let fence = ''
  md.split('\n').forEach((line, n) => {
    const marker = line.match(/^\s{0,3}(\x60{3,}|~{3,})/)?.[1]
    if (fence) {
      if (marker?.startsWith(fence) && line.trim() === marker) fence = ''
      return
    }
    if (marker) {
      fence = marker
      return
    }
    const m = line.match(/^(\s*[-+*]\s+\[)([ xX])(\]\s+)(.*)$/)
    if (m) {
      const parsed = splitAnchor(m[4])
      rows.push({
        line: n,
        raw: parsed.raw,
        done: m[2] !== ' ',
        ...(parsed.anchor ? { anchor: parsed.anchor } : {}),
      })
    }
  })
  return rows
}
export function makeSnapshot(item, hide) {
  const remove = new Set(hide ? rowsOf(item.body).map((r) => r.line) : [])
  const body = item.body
    .split('\n')
    .filter((_, i) => !remove.has(i))
    .join('\n')
  const assets = Object.fromEntries(
    Object.entries(item.assets).filter(([file]) => body.includes('assets/' + file)),
  )
  const title = item.title.trim() || visibleTitle({ ...item, body, assets })
  return { title, body, assets }
}

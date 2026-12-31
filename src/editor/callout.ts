export const calloutKinds = ['info', 'tip', 'warning', 'danger'] as const
export type CalloutKind = (typeof calloutKinds)[number]

export const calloutLabels: Record<CalloutKind, string> = {
  info: '提示',
  tip: '技巧',
  warning: '注意',
  danger: '重要',
}

const aliases: Record<string, CalloutKind> = {
  note: 'info',
  info: 'info',
  提示: 'info',
  tip: 'tip',
  技巧: 'tip',
  warning: 'warning',
  注意: 'warning',
  important: 'danger',
  caution: 'danger',
  danger: 'danger',
  重要: 'danger',
}

const markers: Record<CalloutKind, string> = {
  info: 'NOTE',
  tip: 'TIP',
  warning: 'WARNING',
  danger: 'IMPORTANT',
}

export function readCalloutKind(value?: string | null): CalloutKind {
  const key = String(value || '')
    .trim()
    .toLowerCase()
  return aliases[key] || aliases[String(value || '').trim()] || 'info'
}

export function calloutMarker(kind: CalloutKind) {
  return markers[kind] || markers.info
}

export function parseCalloutHeader(line: string) {
  const match = /^\s{0,3}>\s*\[!([^\]]+)\]\s*(.*)$/.exec(line)
  if (!match) return
  const kind = aliases[match[1].trim().toLowerCase()] || aliases[match[1].trim()]
  if (!kind) return
  return { kind, title: match[2].trim() }
}

export function serializeCallout(kind: CalloutKind, inner: string) {
  const lines = inner.replace(/\s+$/, '').split('\n')
  const quoted = (lines.length ? lines : ['']).map((line) => (line ? '> ' + line : '>')).join('\n')
  return '> [!' + calloutMarker(kind) + ']\n' + quoted
}

export function matchCalloutBlock(source: string) {
  const header = parseCalloutHeader(source.split('\n')[0] || '')
  if (!header) return
  const lines = source.split('\n')
  let end = 1
  while (end < lines.length && /^\s{0,3}>/.test(lines[end])) end++
  const body = lines
    .slice(1, end)
    .map((line) => line.replace(/^\s{0,3}>\s?/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '')
  const raw = lines.slice(0, end).join('\n')
  return { ...header, body, raw }
}

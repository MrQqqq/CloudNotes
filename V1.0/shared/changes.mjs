import { ChangeSet, Text } from '@codemirror/state'

// One change set per field. The server orders accepted edits, clients rebase pending typing.
export function delta(before, after) {
  let start = 0,
    end = before.length,
    stop = after.length
  while (start < end && start < stop && before[start] === after[start]) start++
  if (start > 0 && /[\uD800-\uDBFF]/.test(before[start - 1])) start--
  while (end > start && stop > start && before[end - 1] === after[stop - 1]) {
    end--
    stop--
  }
  if (end < before.length && /[\uDC00-\uDFFF]/.test(before[end])) {
    end++
    stop++
  }
  return ChangeSet.of({ from: start, to: end, insert: after.slice(start, stop) }, before.length)
}
export function applyChange(text, changes) {
  return changes.apply(Text.of(text.split('\n'))).toString()
}
export function decodeChange(value, length, max) {
  if (!Array.isArray(value) || value.length > 16000) throw Error('无效的修改')
  let size = 0
  for (const part of value) {
    const span = Array.isArray(part) ? part[0] : part
    if (!Number.isSafeInteger(span) || span < 0 || span > length) throw Error('修改范围无效')
    if (Array.isArray(part)) {
      if (
        part.length === 0 ||
        part.length > max + 2 ||
        part.slice(1).some((line) => typeof line !== 'string' || /[\r\n]/.test(line))
      )
        throw Error('无效的文本片段')
      if (!span && (part.length === 1 || (part.length === 2 && part[1] === ''))) throw Error('无效的空操作')
    } else if (!span) throw Error('无效的空范围')
    size += span
  }
  if (size !== length) throw Error('原文长度不匹配')
  const changes = ChangeSet.fromJSON(value)
  if (changes.newLength > max) throw Error('修改后超过文档长度限制')
  return changes
}

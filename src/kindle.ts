import { decodeBook, parseTxt } from '../shared/textBook.mjs'
import { parseMarkup, kindleLinks } from './bookMarkup.ts'
import type { Novel } from './bookFormat.ts'

type RecordAt = (index: number) => Uint8Array
const maxText = 200 * 1024 * 1024
function check(ok: unknown): asserts ok {
  if (!ok) throw Error('Kindle 电子书结构不完整，请检查文件是否损坏')
}
function u16(b: Uint8Array, i: number) {
  check(i >= 0 && i + 2 <= b.length)
  return b[i] * 256 + b[i + 1]
}
function u32(b: Uint8Array, i: number) {
  return u16(b, i) * 65536 + u16(b, i + 2)
}
const ascii = (b: Uint8Array, i: number, n = 4) => String.fromCharCode(...b.subarray(i, i + n))
function records(bytes: Uint8Array): RecordAt {
  const n = u16(bytes, 76)
  check(n > 1 && bytes.length >= 78 + n * 8)
  const offsets: number[] = []
  let last = 78 + n * 8
  for (let i = 0; i < n; i++) {
    const start = u32(bytes, 78 + i * 8)
    check(start >= last && start <= bytes.length)
    offsets.push(start)
    last = start
  }
  offsets.push(bytes.length)
  return (i) => {
    check(i >= 0 && i < n)
    return bytes.subarray(offsets[i], offsets[i + 1])
  }
}

// Index entries and the extra bytes for a split UTF-8 character are not part of the text.
function trimRecord(bytes: Uint8Array, flags: number) {
  let end = bytes.length
  for (let bits = flags >>> 1; bits; bits >>>= 1) {
    if (!(bits & 1)) continue
    let size = 0,
      shift = 0
    while (true) {
      check(shift < 28 && end > shift / 7)
      const c = bytes[end - 1 - shift / 7]
      size += (c & 127) * 2 ** shift
      if (c & 128) break
      shift += 7
    }
    check(size >= 1 + shift / 7 && size <= end)
    end -= size
  }
  if (flags & 1) end -= (bytes[end - 1] & 3) + 1
  check(end >= 0)
  return bytes.subarray(0, end)
}

function palmDoc(data: Uint8Array) {
  const out = new Uint8Array(Math.min(65536, data.length * 5))
  let p = 0
  for (let i = 0; i < data.length;) {
    const token = data[i++]
    if (token > 0 && token <= 8) {
      check(i + token <= data.length && p + token <= out.length)
      out.set(data.subarray(i, i + token), p)
      p += token
      i += token
    } else if (token < 128) {
      check(p < out.length)
      out[p++] = token
    } else if (token < 192) {
      check(i < data.length)
      const pair = (token & 63) * 256 + data[i++]
      const back = pair >>> 3,
        n = 3 + (pair & 7)
      check(back > 0 && back <= p && p + n <= out.length)
      for (let j = 0; j < n; j++, p++) out[p] = out[p - back]
    } else {
      check(p + 2 <= out.length)
      out[p++] = 32
      out[p++] = token ^ 128
    }
  }
  return out.subarray(0, p)
}

// HUFF records map bit prefixes to CDIC phrase indices. Limit dictionary expansion
// independently of the book size and reject recursive phrase references.
function huffman(record: RecordAt, start: number, count: number) {
  const h = record(start)
  check(count > 1 && count <= 4096 && ascii(h, 0) === 'HUFF')
  const fast = u32(h, 8),
    ranges = u32(h, 12)
  const table = Array.from({ length: 256 }, (_, i) => u32(h, fast + i * 4))
  const phrases: { data: Uint8Array; ready: boolean; busy?: boolean }[] = []
  for (let i = 1; i < count; i++) {
    const d = record(start + i)
    check(ascii(d, 0) === 'CDIC')
    const base = u32(d, 4),
      total = u32(d, 8),
      bits = u32(d, 12)
    check(total <= 1000000 && bits <= 16)
    const n = Math.min(total - phrases.length, 2 ** bits)
    for (let j = 0; j < n; j++) {
      const p = base + u16(d, base + 2 * j),
        size = u16(d, p)
      const end = p + 2 + (size & 32767)
      check(end <= d.length)
      phrases.push({ data: d.subarray(p + 2, end), ready: !!(size & 32768) })
    }
  }
  let budget = maxText
  function unpack(src: Uint8Array, depth = 0): Uint8Array {
    check(depth <= 32)
    const chunks: Uint8Array[] = []
    let len = 0
    for (let bit = 0; bit < src.length * 8;) {
      const p = bit >>> 3,
        shift = bit & 7
      const prefix =
        ((((src[p] << 24) | (src[p + 1] << 16) | (src[p + 2] << 8) | src[p + 3]) << shift) |
          (src[p + 4] >>> (8 - shift))) >>>
        0
      const entry = table[prefix >>> 24]
      let n = entry & 31,
        top = entry >>> 8
      check(n > 0)
      if (!(entry & 128)) {
        while (prefix >>> (32 - n) < u32(h, ranges + 8 * (n - 1))) check(++n <= 32)
        top = u32(h, ranges + 8 * (n - 1) + 4)
      }
      bit += n
      if (bit > src.length * 8) break
      const phrase = phrases[top - (prefix >>> (32 - n))]
      check(phrase && !phrase.busy)
      if (!phrase.ready) {
        phrase.busy = true
        phrase.data = unpack(phrase.data, depth + 1)
        phrase.ready = true
        phrase.busy = false
      }
      len += phrase.data.length
      check(len <= 65536 && chunks.length < 65536)
      chunks.push(phrase.data)
    }
    if (depth) check((budget -= len) >= 0)
    const result = new Uint8Array(len)
    let pos = 0
    for (const chunk of chunks) {
      result.set(chunk, pos)
      pos += chunk.length
    }
    return result
  }
  return unpack
}

function metadata(header: Uint8Array, length: number, decode: (s: Uint8Array) => string) {
  const clean = (b: Uint8Array) => decode(b).replace(/\0/g, '').trim()
  let title = ''
  const authors: string[] = []
  if (length >= 76) {
    const start = u32(header, 84),
      size = u32(header, 88)
    if (start + size <= header.length && size <= 4096) title = clean(header.subarray(start, start + size))
  }
  const base = 16 + length
  if (ascii(header, base) === 'EXTH') {
    const count = u32(header, base + 8)
    let pos = base + 12
    for (let i = 0; i < count && pos + 8 <= header.length; i++) {
      const id = u32(header, pos),
        size = u32(header, pos + 4)
      if (size < 8 || pos + size > header.length) break
      if ((id === 100 || id === 503) && size <= 4104) {
        const value = clean(header.subarray(pos + 8, pos + size))
        if (id === 503 && value) title = value
        if (id === 100 && value && authors.length < 10) authors.push(value)
      }
      pos += size
    }
  }
  return { title, author: authors.join('、') }
}

// Skeletons, fragments and the native chapter directory share INDX/TAGX records.
function indexRows(record: RecordAt, index: number, nav = false) {
  const head = record(index),
    tag = u32(head, 4)
  check(ascii(head, 0) === 'INDX' && ascii(head, tag) === 'TAGX')
  const end = tag + u32(head, tag + 4),
    ctrl = u32(head, tag + 8)
  check(end <= head.length && end - tag <= 512 && ctrl <= 32)
  const rows: { key: number; count: number; offset: number; length: number; label: number }[] = []
  for (let i = 0; i < u32(head, 24); i++) {
    const block = record(index + 1 + i)
    const idxt = u32(block, 20)
    check(ascii(block, 0) === 'INDX' && ascii(block, idxt) === 'IDXT')
    for (let j = 0; j < u32(block, 24); j++) {
      check(rows.length < 100000)
      const off = u16(block, idxt + 4 + 2 * j)
      const control = off + 1 + block[off]
      const key = Number(ascii(block, off + 1, block[off]))
      let pos = control + ctrl,
        byte = control
      function next() {
        let x = 0
        for (let k = 0; k < 5; k++) {
          check(pos < idxt)
          const b = block[pos++]
          x = x * 128 + (b & 127)
          if (b & 128) return x
        }
        throw Error('无效的 AZW3 索引')
      }
      const tags = []
      for (let p = tag + 12; p < end; p += 4) {
        const mask = head[p + 2]
        if (head[p + 3] & 1) {
          byte++
          continue
        }
        const v = block[byte] & mask
        if (!v) continue
        const bytes = v === mask && mask & (mask - 1) ? next() : 0
        const n = (v / (mask & -mask)) * head[p + 1]
        tags.push({ id: head[p], n, bytes })
      }
      let count = nav ? -1 : 0,
        label = -1,
        offset = -1,
        length = -1
      for (const t of tags) {
        const until = pos + t.bytes
        for (let k = 0; t.bytes ? pos < until : k < t.n; k++) {
          check(k < 1024)
          const value = next()
          if (t.id === 1 && k === 0) count = value
          if (t.id === 3 && k === 0) label = value
          if (t.id === 6 && k === 0) offset = value
          if (t.id === 6 && k === 1) length = value
        }
      }
      check(nav || (offset >= 0 && length >= 0))
      rows.push({ key, count, offset, length, label })
    }
  }
  return rows
}
// The NCX tag-1 position is an offset in the uncompressed text flow, not
// a JS string index. KF8 additionally supplies a fragment number and offset.
function navigation(
  record: RecordAt,
  header: Uint8Array,
  length: number,
  content: Uint8Array,
  fragments: { start: number; size: number }[],
) {
  const targets = new Map<number, string>()
  if (length < 232) return targets
  const index = u32(header, 244)
  if (!index || index === 0xffffffff) return targets
  try {
    const head = record(index)
    const blocks = u32(head, 24),
      strings = u32(head, 52)
    if (!blocks || !strings) return targets
    const decoder = new TextDecoder(u32(head, 28) === 1252 ? 'windows-1252' : 'utf-8')
    for (const row of indexRows(record, index, true)) {
      if (row.label < 0 || row.label >>> 16 >= strings) continue
      const data = record(index + blocks + 1 + (row.label >>> 16))
      let at = row.label & 65535,
        size = 0
      for (let i = 0; i < 5; i++) {
        if (at >= data.length) break
        const byte = data[at++]
        size = size * 128 + (byte & 127)
        if (byte & 128) break
      }
      if (!size || size > 4096 || at + size > data.length) continue
      const label = decoder
        .decode(data.subarray(at, at + size))
        .replace(/\0/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 150)
      const frag = fragments[row.offset]
      const pos = frag && row.length >= 0 && row.length < frag.size ? frag.start + row.length : row.count
      if (label && pos >= 0 && pos < content.length && !targets.has(pos)) targets.set(pos, label)
    }
  } catch {
    // Optional navigation may be broken even when the actual text is intact.
    targets.clear()
  }
  return targets
}

function decodeSections(
  content: Uint8Array,
  decode: (b: Uint8Array) => string,
  targets: Map<number, string>,
) {
  const positions: { at: number; title: string }[] = []
  const chunks: string[] = []
  let start = 0,
    total = 0
  function append(end: number) {
    if (end <= start) return
    const piece = decode(content.subarray(start, end)).replace(/\0/g, '')
    chunks.push(piece)
    total += piece.length
    start = end
  }
  for (const [pos, title] of [...targets].sort(([a], [b]) => a - b)) {
    if (pos < 0 || pos >= content.length || !Number.isSafeInteger(pos)) continue
    append(pos)
    positions.push({ at: total, title })
  }
  append(content.length)
  return { markup: chunks.join(''), positions }
}

function kf8(
  data: Uint8Array,
  header: Uint8Array,
  record: RecordAt,
  positions: { start: number; size: number }[],
) {
  const flow = u32(header, 192)
  if (flow && flow !== 0xffffffff) {
    const fdst = record(flow)
    if (ascii(fdst, 0) === 'FDST') data = data.subarray(0, u32(fdst, 16))
  }
  const frag = u32(header, 248),
    skel = u32(header, 252)
  if (!frag || !skel || frag === 0xffffffff || skel === 0xffffffff) return data
  const fragments = indexRows(record, frag),
    skeletons = indexRows(record, skel)
  const output = new Uint8Array(data.length)
  let cursor = 0,
    k = 0
  for (const s of skeletons) {
    check(s.offset + s.length <= data.length && k + s.count <= fragments.length)
    let pos = 0
    const start = cursor
    for (let i = 0; i < s.count; i++) {
      const f = fragments[k++]
      const target = f.key - s.offset - (cursor - start - pos)
      const source = s.offset + s.length + f.offset
      check(target >= pos && target <= s.length && source + f.length <= data.length)
      output.set(data.subarray(s.offset + pos, s.offset + target), cursor)
      cursor += target - pos
      positions.push({ start: cursor, size: f.length })
      output.set(data.subarray(source, source + f.length), cursor)
      cursor += f.length
      pos = target
    }
    output.set(data.subarray(s.offset + pos, s.offset + s.length), cursor)
    cursor += s.length - pos
  }
  check(cursor > 0)
  return output.subarray(0, cursor)
}

export async function parseKindle(bytes: Uint8Array, name: string, kind: Novel['kind']): Promise<Novel> {
  const record = records(bytes),
    header = record(0)
  const palm = ascii(bytes, 60, 8) === 'TEXtREAd'
  check(palm || (ascii(bytes, 60, 8) === 'BOOKMOBI' && ascii(header, 16) === 'MOBI'))
  if (!palm && u16(header, 12) !== 0) throw Error('这本 Kindle 电子书已加密，无法导入。请选择无 DRM 的版本')
  const type = u16(header, 0),
    size = u32(header, 4),
    count = u16(header, 8)
  check(count > 0 && count < u16(bytes, 76) && size > 0)
  if (size > maxText) throw Error('Kindle 正文超过 200 MB，请分册导入')
  const length = palm ? 0 : u32(header, 20)
  check(palm || (length >= 24 && length + 16 <= header.length))
  const flags = length >= 228 ? u16(header, 242) : 0
  const expand =
    type === 1
      ? (s: Uint8Array) => s
      : type === 2
        ? palmDoc
        : type === 17480 && length >= 104
          ? huffman(record, u32(header, 112), u32(header, 116))
          : null
  if (!expand) throw Error('暂不支持这本 Kindle 电子书的压缩方式')
  const text = new Uint8Array(size)
  let pos = 0
  for (let i = 1; i <= count; i++) {
    if (i % 128 === 0) await new Promise((done) => setTimeout(done, 0))
    const chunk = expand(trimRecord(record(i), flags))
    check(pos + chunk.length <= size + 65536 && (i === count || pos + chunk.length <= size))
    text.set(chunk.subarray(0, size - pos), pos)
    pos += chunk.length
  }
  check(pos >= size)
  if (palm) return { ...parseTxt(text, name), kind: 'PalmDOC' }
  const charset = u32(header, 28)
  const decode = (b: Uint8Array) =>
    charset === 1252
      ? new TextDecoder('windows-1252').decode(b)
      : charset === 950
        ? new TextDecoder('big5').decode(b)
        : decodeBook(b)
  const fragments: { start: number; size: number }[] = []
  const content = u32(header, 36) >= 8 && length >= 240 ? kf8(text, header, record, fragments) : text
  const meta = metadata(header, length, decode)
  const targets = navigation(record, header, length, content, fragments)
  if (!targets.size) {
    for (const link of kindleLinks(decode(content))) {
      const frag = fragments[link.fid]
      const pos = link.fid < 0 ? link.offset : frag && link.offset < frag.size ? frag.start + link.offset : -1
      if (pos >= 0 && pos < content.length && !targets.has(pos)) targets.set(pos, link.title)
    }
  }
  const { markup, positions } = decodeSections(content, decode, targets)
  if (!/<[a-z][\w:-]*[\s/>]/i.test(markup)) {
    const plain = parseTxt(new TextEncoder().encode(markup), name)
    return { ...plain, kind, title: (meta.title || name).slice(0, 240), author: meta.author.slice(0, 160) }
  }
  return parseMarkup(markup, name, kind, meta, positions)
}

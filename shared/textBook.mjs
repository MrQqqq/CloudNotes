export function decodeBook(bytes) {
  if (bytes[0] === 255 && bytes[1] === 254) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 254 && bytes[1] === 255) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}

export const heading =
  /^(?:第[零〇一二三四五六七八九十百千万两壹贰叁肆伍陆柒捌玖拾佰仟\d０-９]+[章节回卷部篇集幕话]|(?:楔子|前言|序章?|序言|尾声|后记|番外|引子|终章|作者的话)(?:$|[\s：:·（(一二三四五六七八九十0-9])|(?:chapter|part|book)\s+(?:\d+|[ivxlcdm]+)\b)/i
// A short sentence such as “第一回见他时，我还小。” is prose, not a new chapter.
export function isHeading(row) {
  return row.length <= 90 && heading.test(row) && !/[。；，,！!？?」”]$/.test(row)
}

export function addChapter(chapters, title, text) {
  let rest = text.trim(),
    part = 0
  if (!rest) return
  while (rest.length) {
    if (chapters.length >= 10000) throw Error('章节太多，请分册导入')
    let end = Math.min(30000, rest.length)
    if (end < rest.length) {
      const breakAt = Math.max(rest.lastIndexOf('\n', end), rest.lastIndexOf('。', end))
      if (breakAt > 18000) end = breakAt + 1
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--
    }
    chapters.push({
      title: title.slice(0, 150) + (part ? ' · ' + (part + 1) : ''),
      text: rest.slice(0, end).trim(),
    })
    rest = rest.slice(end).trimStart()
    part++
  }
}
/** @returns {{title:string,author:string,kind:'TXT',chapters:{title:string,text:string}[]}} */
export function parseTxt(bytes, name) {
  const text = decodeBook(bytes).replace(/\r\n?/g, '\n')
  if (!text.trim() || text.includes('\0')) throw Error('请导入有正文的 TXT 文本')
  const chapters = []
  splitHeadings(chapters, text, '正文')
  return { title: name, author: '', kind: 'TXT', chapters }
}

const pause = () => new Promise((ok) => setTimeout(ok, 0))

/** @returns {Promise<{title:string,author:string,kind:'TXT',chapters:{title:string,text:string}[]}>} */
export async function parseTxtAsync(bytes, name) {
  if (bytes.length < 256 * 1024) return parseTxt(bytes, name)
  await pause()
  const text = decodeBook(bytes).replace(/\r\n?/g, '\n')
  if (!text.trim() || text.includes('\0')) throw Error('请导入有正文的 TXT 文本')
  const chapters = []
  await splitHeadingsAsync(chapters, text, '正文')
  return { title: name, author: '', kind: 'TXT', chapters }
}

export async function splitHeadingsAsync(chapters, text, initialTitle) {
  const rows = text
    .split('\n')
    .map((row) => row.trim())
    .filter(Boolean)
  if (!rows.length) return
  const contents = /^(?:目\s*[录錄]|(?:table of )?contents)\s*[:：]?$/i
  const first = rows.findIndex(isHeading)
  let start = 0
  if (first >= 0) {
    let end = first + 1
    while (end < rows.length && isHeading(rows[end])) end++
    const marker = first > 0 && contents.test(rows[first - 1])
    const repeat = rows.indexOf(rows[first], first + 1)
    if (end - first >= 2 && (marker || repeat !== -1 || end - first >= 3)) {
      const stop = repeat !== -1 && repeat <= end ? repeat : end === rows.length ? end : end - 1
      const preface = rows.slice(0, marker ? first - 1 : first).join('\n')
      if (preface) addChapter(chapters, initialTitle === '正文' ? '卷首' : initialTitle, preface)
      addChapter(chapters, '目录', rows.slice(first, stop).join('\n'))
      start = stop
    }
  }
  let section = initialTitle,
    lines = [],
    pending = false
  for (let i = start; i < rows.length; i++) {
    if (i && i % 800 === 0) await pause()
    const row = rows[i]
    if (isHeading(row)) {
      if (lines.length) addChapter(chapters, section === '正文' ? '卷首' : section, lines.join('\n'))
      section = pending ? (section + ' · ' + row).slice(0, 150) : row
      lines = []
      pending = true
    } else {
      lines.push(row)
      pending = false
    }
  }
  if (lines.length) addChapter(chapters, section, lines.join('\n'))
  else if (pending) addChapter(chapters, section, section)
}

export function splitHeadings(chapters, text, initialTitle) {
  const rows = text
    .split('\n')
    .map((row) => row.trim())
    .filter(Boolean)
  if (!rows.length) return
  // In a text export a printed contents list often sits immediately before the
  // first real heading. Never concatenate that list into the first chapter.
  const contents = /^(?:目\s*[录錄]|(?:table of )?contents)\s*[:：]?$/i
  const first = rows.findIndex(isHeading)
  let start = 0
  if (first >= 0) {
    let end = first + 1
    while (end < rows.length && isHeading(rows[end])) end++
    const marker = first > 0 && contents.test(rows[first - 1])
    const repeat = rows.indexOf(rows[first], first + 1)
    if (end - first >= 2 && (marker || repeat !== -1 || end - first >= 3)) {
      const stop = repeat !== -1 && repeat <= end ? repeat : end === rows.length ? end : end - 1
      const preface = rows.slice(0, marker ? first - 1 : first).join('\n')
      if (preface) addChapter(chapters, initialTitle === '正文' ? '卷首' : initialTitle, preface)
      addChapter(chapters, '目录', rows.slice(first, stop).join('\n'))
      start = stop
    }
  }
  let section = initialTitle,
    lines = [],
    pending = false
  for (let i = start; i < rows.length; i++) {
    const row = rows[i]
    if (isHeading(row)) {
      if (lines.length) addChapter(chapters, section === '正文' ? '卷首' : section, lines.join('\n'))
      section = pending ? (section + ' · ' + row).slice(0, 150) : row
      lines = []
      pending = true
    } else {
      lines.push(row)
      pending = false
    }
  }
  if (lines.length) addChapter(chapters, section, lines.join('\n'))
  else if (pending) addChapter(chapters, section, section)
}

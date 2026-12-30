import { parseTxt } from '../shared/textBook.mjs'
import { fail } from './db.mjs'

// A small searchable starter catalogue. No book files are fetched until requested.
const picks = [
  [7337, '道德經', '老子', '道德经 Laozi'],
  [23839, '論語', '孔子', '论语 Confucius'],
  [23962, '西遊記', '吴承恩', '西游记 吳承恩 Wu'],
  [24264, '紅樓夢', '曹雪芹', '红楼梦 Cao'],
  [23864, '孫子兵法', '孙武', '孙子兵法 孫武 Sunzi'],
  [23950, '三國志演義', '罗贯中', '三国演义 三国志演义 三國演義 羅貫中 Luo'],
  [23863, '水滸傳', '施耐庵', '水浒传 Shi'],
  [27166, '吶喊', '鲁迅', '呐喊 魯迅 Lu Xun'],
  [25271, '朝花夕拾', '鲁迅', '魯迅 Lu Xun'],
  [25288, '山海經', '佚名', '山海经'],
  [51828, '聊齋志異', '蒲松龄', '聊斋志异 蒲松齡'],
  [24032, '儒林外史', '吴敬梓', '吳敬梓'],
  [24226, '史記', '司马迁', '史记 司馬遷 Sima Qian'],
  [24141, '警世通言', '冯梦龙', '馮夢龍'],
  [27582, '喻世明言', '冯梦龙', '馮夢龍'],
  [25124, '老殘遊記', '刘鹗', '老残游记 劉鶚'],
  [25501, '易經', '佚名', '易经 周易'],
  [24183, '宋史', '脱脱等', '脫脫'],
  [1342, 'Pride and Prejudice', 'Jane Austen', '傲慢与偏见 奥斯汀'],
  [11, "Alice's Adventures in Wonderland", 'Lewis Carroll', '爱丽丝梦游仙境'],
  [1661, 'The Adventures of Sherlock Holmes', 'Arthur Conan Doyle', '福尔摩斯 柯南道尔'],
  [84, 'Frankenstein', 'Mary Shelley', '弗兰肯斯坦'],
  [2701, 'Moby Dick', 'Herman Melville', '白鲸'],
  [1513, 'Romeo and Juliet', 'William Shakespeare', '罗密欧与朱丽叶 莎士比亚'],
  [1260, 'Jane Eyre', 'Charlotte Brontë', '简爱 勃朗特'],
  [2554, 'Crime and Punishment', 'Fyodor Dostoyevsky', '罪与罚 陀思妥耶夫斯基'],
  [2680, 'Meditations', 'Marcus Aurelius', '沉思录'],
  [1184, 'The Count of Monte Cristo', 'Alexandre Dumas', '基督山伯爵 大仲马'],
].map(([id, title, author, alias], index) => ({ id, title, author, alias, lang: index < 18 ? 'zh' : 'en' }))

async function fetchBytes(url, max, timeout, request) {
  const res = await request(url, { redirect: 'error', signal: AbortSignal.timeout(timeout) })
  if (!res.ok || !res.body) fail(502, '公开书源暂时不可用，请稍后重试')
  const parts = []
  let bytes = 0
  for await (const chunk of res.body) {
    bytes += chunk.length
    if (bytes > max) fail(413, '书源返回的内容过大，请改用文件导入')
    parts.push(chunk)
  }
  return Buffer.concat(parts)
}

export function catalog(request = fetch) {
  const known = new Map(picks.map((b) => [b.id, b]))
  const cache = new Map()
  function featured(term = '') {
    const query = term.trim().toLocaleLowerCase()
    return picks.filter((b) => [b.title, b.author, b.alias].join(' ').toLocaleLowerCase().includes(query))
  }
  async function search(term, page) {
    const key = JSON.stringify([term, page])
    const seen = cache.get(key)
    if (seen && seen.until > Date.now()) return seen.results
    const params = new URLSearchParams({ search: term })
    if (page > 1) params.set('page', String(page))
    let data
    try {
      data = JSON.parse(
        (
          await fetchBytes('https://gutendex.com/books/?' + params, 2 * 1024 * 1024, 9000, request)
        ).toString(),
      )
      if (!Array.isArray(data.results)) throw Error()
    } catch {
      fail(502, '在线检索暂不可用，仍可搜索精选书目或导入本机文件')
    }
    const books = []
    for (const row of data.results.slice(0, 32)) {
      if (
        !row ||
        row.copyright !== false ||
        row.media_type !== 'Text' ||
        !Number.isSafeInteger(row.id) ||
        row.id < 1 ||
        row.id > 9999999 ||
        typeof row.title !== 'string' ||
        !Object.keys(row.formats ?? {}).some((x) => x.startsWith('text/plain'))
      )
        continue
      const book = known.get(row.id) || {
        id: row.id,
        title: row.title.trim().slice(0, 240),
        author: (Array.isArray(row.authors) ? row.authors : [])
          .map((a) => a?.name)
          .filter((x) => typeof x === 'string')
          .join(' · ')
          .slice(0, 160),
        lang: String(row.languages?.[0] ?? '').slice(0, 6),
      }
      if (!book.title) continue
      known.set(row.id, book)
      books.push(book)
    }
    const results = { books, more: !!data.next && page < 50 }
    if (cache.size >= 80) cache.delete(cache.keys().next().value)
    cache.set(key, { results, until: Date.now() + 15 * 60 * 1000 })
    while (known.size > 4000) known.delete([...known.keys()][picks.length])
    return results
  }
  async function download(id) {
    const b = known.get(id)
    if (!b) fail(404, '书目已更新，请重新搜索这本书')
    // Fetch from the fixed public mirror. Never follow a client-supplied URL.
    try {
      const bytes = await fetchBytes(
        'https://gutenberg.pglaf.org/cache/epub/' + id + '/pg' + id + '.txt',
        16 * 1024 * 1024,
        75000,
        request,
      )
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      const start = text.slice(0, 24000)
      if (
        !/\*{3}\s*START OF (THE|THIS) PROJECT GUTENBERG/i.test(start) ||
        !/\*{3}\s*END OF (THE|THIS) PROJECT GUTENBERG/i.test(text) ||
        !new RegExp('#' + id + '\\b').test(start)
      )
        fail(502, '书源没有提供完整的 TXT 版本，请使用原站文件导入')
      const novel = parseTxt(bytes, b.title)
      novel.author = b.author
      return novel
    } catch (e) {
      if (e.status) throw e
      fail(502, '下载未完成，请重试或在原站获取文件后导入')
    }
  }
  return { featured, search, download }
}

import { blank, current, put } from './data.ts'

type LocalClip = {
  id: string
  title: string
  url: string
  text?: string
  excerpt?: string
  destination?: 'inbox' | 'notes' | 'reading'
}

export function clipNote(clip: LocalClip) {
  const quote = (clip.text || clip.excerpt || '').trim()
  const destination = clip.destination || 'inbox'
  return blank(destination === 'notes' ? 'doc' : 'memo', {
    title: clip.title.slice(0, 600),
    body: ['来源：[' + clip.title + '](' + clip.url + ')', '', quote || clip.url].join('\n'),
    tags: destination === 'reading' ? ['待读'] : ['剪藏'],
  })
}

export async function pullLocalClips() {
  if (!current().ready) return 0
  try {
    const res = await fetch('/api/clips', { cache: 'no-store' })
    if (!res.ok) return 0
    const data = (await res.json()) as { items?: LocalClip[] }
    const items = data.items || []
    if (!items.length) return 0
    for (const clip of items) await put(clipNote(clip), true)
    await fetch('/api/clips/ack', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-cloudnotes': '1', 'x-xuye': '1' },
      body: JSON.stringify({ ids: items.map((clip) => clip.id) }),
    })
    return items.length
  } catch {
    return 0
  }
}

import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { z } from 'zod'
import { fail } from './db.mjs'

const derive = async (p, s) => promisify(scrypt)(p, s, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
async function matches(password, hash) {
  const [salt, key] = String(hash || '').split('.')
  if (!salt || !key) return false
  return timingSafeEqual(await derive(password, salt), Buffer.from(key, 'hex'))
}

const clipSchema = z.object({
  title: z.string().trim().min(1).max(600),
  url: z.string().trim().url().max(2000),
  text: z.string().max(20000).optional().default(''),
  excerpt: z.string().max(4000).optional().default(''),
  destination: z.enum(['inbox', 'notes', 'reading']).default('inbox'),
})

export function clipBody(clip) {
  const quote = (clip.text || clip.excerpt || '').trim()
  const lines = ['来源：[' + clip.title + '](' + clip.url + ')', '']
  if (quote) lines.push(quote)
  else lines.push(clip.url)
  return lines.join('\n')
}

export function clipItem(clip, now = Date.now()) {
  const destination = clip.destination || 'inbox'
  return {
    id: randomUUID(),
    kind: destination === 'notes' ? 'doc' : 'memo',
    title: clip.title.slice(0, 600),
    body: clipBody(clip),
    created: now,
    time: now,
    deleted: 0,
    folder: '',
    tags: destination === 'reading' ? ['待读'] : ['剪藏'],
    star: false,
    archived: false,
    mode: 'rich',
    tasks: [],
    assets: {},
  }
}

export function isLoopback(req) {
  const ip = String(req.ip || req.socket?.remoteAddress || '')
  return ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1'
}

export function isExtensionOrigin(origin) {
  return /^(chrome-extension|moz-extension):\/\/[a-z0-9-]+$/i.test(origin || '')
}

export function registerClip(app, store, { extract, limit, findSession }) {
  const { get, run, all } = store
  run(
    'CREATE TABLE IF NOT EXISTS clips (id TEXT PRIMARY KEY, body TEXT NOT NULL, stamp INTEGER NOT NULL)',
  )
  run(
    'CREATE TABLE IF NOT EXISTS clip_tokens (token TEXT PRIMARY KEY, uid TEXT NOT NULL, expires INTEGER NOT NULL)',
  )

  function cors(req, res) {
    const origin = req.get('origin')
    if (!isExtensionOrigin(origin)) return
    res.set('Access-Control-Allow-Origin', origin)
    res.set('Access-Control-Allow-Credentials', 'true')
    res.set('Access-Control-Allow-Headers', 'content-type,x-cloudnotes,x-xuye,x-account,x-clip-token')
    res.set('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    res.set('Vary', 'Origin')
  }

  app.options(['/api/clip', '/api/clip/token', '/api/clips', '/api/clips/ack', '/api/me', '/api/health'], (req, res) => {
    cors(req, res)
    res.status(204).end()
  })

  app.post('/api/clip/token', limit(20, 10), async (req, res) => {
    cors(req, res)
    const email = extract(z.string().trim().toLowerCase().email().max(254), req.body.email)
    const password = extract(z.string().min(8).max(128), req.body.password)
    const user = get('SELECT * FROM users WHERE email=?', email)
    if (!user || !(await matches(password, user.secret))) fail(401, '邮箱或密码不正确')
    const token = randomBytes(24).toString('base64url')
    run('INSERT INTO clip_tokens VALUES(?,?,?)', token, user.id, Date.now() + 30 * 86400000)
    res.json({ ok: true, id: user.id, email: user.email, token })
  })

  app.post('/api/clip', limit(60, 10), (req, res) => {
    cors(req, res)
    const clip = extract(clipSchema, req.body)
    const session = findSession(req)
    const clipToken = req.get('x-clip-token')
    const tokenRow = clipToken
      ? get('SELECT * FROM clip_tokens WHERE token=? AND expires>?', clipToken, Date.now())
      : null
    const uid = session && req.get('x-account') === session.uid ? session.uid : tokenRow?.uid
    if (uid) {
      const item = clipItem(clip)
      const saved = store.save(
        { uid, device: session?.device || '网页剪藏' },
        { op: randomUUID(), base: 0, item },
      )
      return res.json({ ok: true, id: item.id, seq: saved.seq, destination: clip.destination, local: false })
    }
    if (!isLoopback(req)) fail(401, '请先登录 CloudNotes，或在本机服务上剪藏')
    const id = randomUUID()
    run('INSERT INTO clips VALUES(?,?,?)', id, JSON.stringify({ ...clip, id }), Date.now())
    res.json({ ok: true, id, destination: clip.destination, local: true })
  })

  app.get('/api/clips', (req, res) => {
    cors(req, res)
    if (!isLoopback(req)) fail(403, '本机剪藏队列只在这台电脑上开放')
    res.json({
      items: all('SELECT id,body,stamp FROM clips ORDER BY stamp').map((row) => ({
        ...JSON.parse(row.body),
        id: row.id,
        stamp: row.stamp,
      })),
    })
  })

  app.post('/api/clips/ack', (req, res) => {
    cors(req, res)
    if (!isLoopback(req)) fail(403, '本机剪藏队列只在这台电脑上开放')
    const ids = extract(z.array(z.string().min(1).max(90)).max(100), req.body.ids || [])
    for (const id of ids) run('DELETE FROM clips WHERE id=?', id)
    res.json({ ok: true, left: get('SELECT COUNT(*) AS n FROM clips')?.n || 0 })
  })
}

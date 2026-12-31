import { registerLibrary } from './library.mjs'
import { preserveOwnedRooms, registerTeam } from './team.mjs'
import { registerTeamReminders } from './teamReminders.mjs'
import { isExtensionOrigin, registerClip } from './clip.mjs'
import { spawn } from 'node:child_process'
import express from 'express'
import { desktopConnection } from './lan.mjs'
import { rateLimit } from 'express-rate-limit'
import cookieParser from 'cookie-parser'
import { randomBytes, randomInt, randomUUID, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:https'
import mailer from 'nodemailer'
import * as webpush from 'web-push'
import { z } from 'zod'
import { key, schema, makeSnapshot } from '../shared/model.mjs'
import { openStore, day, fail } from './db.mjs'
const root = fileURLToPath(new URL('../', import.meta.url))
const salt = () => randomBytes(24).toString('base64url')
const digest = (v) => createHash('sha256').update(v).digest('hex')
const derive = async (p, s) => promisify(scrypt)(p, s, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 })
async function encode(p) {
  const s = salt()
  return s + '.' + (await derive(p, s)).toString('hex')
}
async function matches(p, hash) {
  const [s, k] = hash.split('.')
  return timingSafeEqual(await derive(p, s), Buffer.from(k, 'hex'))
}
const emailSchema = z.string().trim().toLowerCase().email().max(254)
const passSchema = z.string().min(8).max(128)
const short = z.string().min(1).max(100)
const now = () => Date.now()
const userInfo = (u) => ({ id: u.uid, email: u.email, sid: u.id })
const extract = (rule, value) => {
  const parsed = rule.safeParse(value)
  if (!parsed.success) fail(400, '请检查输入的格式和长度')
  return parsed.data
}
const limit = (n, minutes) =>
  rateLimit({ limit: n, windowMs: minutes * 60000, message: { error: '操作频繁，请稍后再试' } })
export function createApp({ catalogRequest, home = process.env.XY_DATA || resolve(root, 'data'), env = process.env } = {}) {
  const app = express()
  const store = openStore(home)
  const { get, run, all, transaction, save, wire } = store
  const secure = !!env.TLS_CERT || env.PUBLIC_URL?.startsWith('https:') || false
  const cookie = { secure, httpOnly: true, sameSite: 'lax', path: '/' }
  const desktop =
    env.DESKTOP === '1' &&
    !secure &&
    !env.PUBLIC_URL &&
    env.PROXY !== '1' &&
    (!env.HOST || env.HOST === '127.0.0.1')
  const lan = desktop
    ? desktopConnection(
        app,
        Number(env.PORT || 4178),
        (sid) => !!get('SELECT id FROM sessions WHERE id=? AND expires>?', sid, now()),
      )
    : null
  const smtp = env.SMTP_HOST
    ? mailer.createTransport({
        host: env.SMTP_HOST,
        port: +(env.SMTP_PORT || 465),
        secure: +(env.SMTP_PORT || 465) === 465,
        requireTLS: true,
        auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      })
    : null
  const invite = env.INVITE_CODE || ''
  const vapid =
    JSON.parse(get("SELECT value FROM config WHERE name='vapid'")?.value || 'null') ||
    webpush.generateVAPIDKeys()
  run("INSERT OR IGNORE INTO config VALUES('vapid',?)", JSON.stringify(vapid))
  app.disable('x-powered-by')
  if (env.PROXY === '1') app.set('trust proxy', 1)
  app.use((req, res, next) => {
    res
      .set('X-Content-Type-Options', 'nosniff')
      .set('Referrer-Policy', 'no-referrer')
      .set('X-Frame-Options', 'SAMEORIGIN')
    res.set(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; frame-ancestors 'self'; base-uri 'none'; object-src 'none'; form-action 'self'",
    )
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store')
    if (req.path.startsWith('/s/')) res.set('X-Robots-Tag', 'noindex, nofollow')
    if (req.method === 'OPTIONS' && isExtensionOrigin(req.get('origin')) && req.path.startsWith('/api/clip')) {
      next()
      return
    }
    if (!['GET', 'HEAD'].includes(req.method)) {
      if (req.get('x-cloudnotes') !== '1' && req.get('x-xuye') !== '1') fail(403, '请从 CloudNotes 应用操作')
      const origin = req.get('origin')
      if (
        origin &&
        origin !== env.PUBLIC_URL &&
        origin !== req.protocol + '://' + req.get('host') &&
        !(env.DEV === '1' && /^http:\/\/(127\.0\.0\.1|localhost):5173$/.test(origin)) &&
        !(isExtensionOrigin(origin) && req.path.startsWith('/api/clip'))
      )
        fail(403, '请求地址与服务不匹配')
    }
    next()
  })
  app.use('/api', cookieParser(), express.json({ limit: '10mb' }))
  const findSession = (req) => {
    if (!req.cookies.xy_session) return
    return get(
      'SELECT s.*,u.email FROM sessions s JOIN users u ON s.uid=u.id WHERE s.token=? AND s.expires>?',
      digest(req.cookies.xy_session),
      now(),
    )
  }
  function signed(req, res, next) {
    const s = findSession(req)
    if (!s || req.get('x-account') !== s.uid) fail(401, '登录已到期或账号已切换，请重新登录')
    if (now() - s.last > 60000) run('UPDATE sessions SET last=? WHERE id=?', now(), s.id)
    req.s = s
    next()
  }
  app.get('/api/health', (req, res) => res.json({ app: 'cloudnotes', version: '2.5.0' }))
  const apk = resolve(root, 'downloads', 'CloudNotes.apk')
  app.get('/downloads/CloudNotes.apk', (req, res) => {
    if (!existsSync(apk)) return res.status(404).end()
    res.type('application/vnd.android.package-archive').set('Cache-Control', 'no-cache')
    res.download('CloudNotes.apk', 'CloudNotes.apk', { root: resolve(root, 'downloads') })
  })
  app.get('/api/me', (req, res) => {
    const s = findSession(req)
    res.json({
      account: s ? userInfo(s) : null,
      apk: existsSync(apk),
      verify: !!smtp,
      invite: !!invite,
      vapid: vapid.publicKey,
      desktop: !!lan?.local(req),
      temporaryLan: !!req.temporaryLan,
    })
  })
  function confirmCode(email, code) {
    if (!smtp) fail(400, '当前服务器未开通邮件验证')
    const rec = get('SELECT * FROM codes WHERE email=?', email)
    if (!rec || rec.expires < now() || rec.tries >= 5) fail(400, '请重新获取验证码')
    run('UPDATE codes SET tries=tries+1 WHERE email=?', email)
    if (digest(String(code)) !== rec.code) fail(400, '验证码不正确')
    run('DELETE FROM codes WHERE email=?', email)
  }
  app.post('/api/code', limit(5, 10), async (req, res) => {
    if (!smtp) fail(400, '邮件未配置')
    const email = extract(emailSchema, req.body.email)
    if (get('SELECT * FROM codes WHERE email=? AND expires>?', email, now() + 240000))
      fail(429, '请在一分钟后重试')
    const code = String(randomInt(100000, 1000000))
    run('INSERT OR REPLACE INTO codes VALUES(?,?,?,0)', email, digest(code), now() + 300000)
    try {
      await smtp.sendMail({
        from: env.SMTP_FROM || env.SMTP_USER,
        to: email,
        subject: 'CloudNotes 验证码',
        text: '你的验证码是 ' + code + '，5 分钟内有效。请勿转发。',
      })
    } catch {
      run('DELETE FROM codes WHERE email=?', email)
      fail(503, '邮件发送失败，请检查邮件服务')
    }
    res.json({ ok: true })
  })
  app.post('/api/auth', limit(30, 10), async (req, res) => {
    const { mode, email, password, device, code, access } = extract(
      z.object({
        mode: z.enum(['register', 'login', 'reset']),
        email: emailSchema,
        password: passSchema,
        device: short,
        code: z.string().optional(),
        access: z.string().optional(),
      }),
      req.body,
    )
    if (req.temporaryLan && mode !== 'login') fail(403, '请在电脑本机管理账号')
    let u = get('SELECT * FROM users WHERE email=?', email)
    if (mode === 'login') {
      const valid = await matches(password, u?.secret || 'invalid.' + '0'.repeat(128))
      if (!u || !valid || !get('SELECT id FROM users WHERE id=? AND secret=?', u.id, u.secret))
        fail(401, '邮箱或密码不正确')
    } else {
      if (mode === 'register' && invite && invite !== access) fail(403, '邀请码不正确')
      if (mode === 'register' && u) fail(409, '这个邮箱已注册，请直接登录')
      if (mode === 'reset' && !u) fail(400, '未找到该账号')
      const hash = await encode(password)
      if (smtp || mode === 'reset') confirmCode(email, code)
      if (mode === 'register') {
        u = { id: randomUUID(), email }
        if (!run('INSERT OR IGNORE INTO users VALUES(?,?,?)', u.id, email, hash).changes)
          fail(409, '这个邮箱已注册')
      } else {
        run('UPDATE users SET secret=? WHERE id=?', hash, u.id)
        run('DELETE FROM sessions WHERE uid=?', u.id)
      }
    }
    const token = salt(),
      sid = randomUUID()
    if (req.cookies.xy_session) run('DELETE FROM sessions WHERE token=?', digest(req.cookies.xy_session))
    run('INSERT INTO sessions VALUES(?,?,?,?,?,?)', sid, digest(token), u.id, device, now() + 30 * day, now())
    res.cookie('xy_session', token, { ...cookie, maxAge: 30 * day }).json({ id: u.id, email, sid })
  })
  app.get('/api/read/:token', limit(240, 1), (req, res) => {
    const s = get(
      'SELECT body,stamp,expires FROM shares WHERE token=? AND expires>?',
      req.params.token,
      now(),
    )
    if (!s) fail(404, '这份分享已失效或已被撤回')
    res.json({ ...s, body: JSON.parse(s.body) })
  })
  registerClip(app, store, { extract, limit, findSession })
  app.use('/api', signed)
  registerTeam(app, store, { extract, limit })
  const scanReminders = registerTeamReminders(app, store, { extract })
  const cleanLibrary = registerLibrary(app,store,{extract,limit,request:catalogRequest})
  const cleanStore = store.cleanup
  store.cleanup = () => { cleanStore();cleanLibrary();scanReminders() }
  if (lan) {
    app.get('/api/lan', (req, res) => res.json(lan.status(req)))
    app.post('/api/lan', async (req, res) => res.json(await lan.set(req)))
  }
  app.post('/api/logout', (req, res) => {
    run('DELETE FROM sessions WHERE id=?', req.s.id)
    res.clearCookie('xy_session', cookie).json({ ok: true })
  })
  app.get('/api/devices', (req, res) => {
    res.json(
      all(
        'SELECT s.id,s.device,s.last,(p.sid IS NOT NULL) AS push FROM sessions s LEFT JOIN subscriptions p ON s.id=p.sid WHERE s.uid=? AND s.expires>? ORDER BY last DESC',
        req.s.uid,
        now(),
      ),
    )
  })
  app.post('/api/drop', (req, res) => {
    run('DELETE FROM sessions WHERE uid=? AND id=? AND id<>?', req.s.uid, extract(key, req.body.id), req.s.id)
    res.json({ ok: true })
  })
  app.post('/api/account', limit(12, 10), async (req, res) => {
    if (req.temporaryLan) fail(403, '请在电脑本机管理账号')
    const op = extract(z.enum(['change', 'erase', 'email']), req.body.action)
    const uid = req.s.uid
    const u = get('SELECT * FROM users WHERE id=?', uid)
    if (!(await matches(extract(passSchema, req.body.password), u.secret))) fail(400, '当前密码不正确')
    if (op === 'erase') {
      transaction(() => {
        preserveOwnedRooms(store, uid)
        if (!run('DELETE FROM users WHERE id=? AND secret=?', uid, u.secret).changes)
          fail(409, '账号有变动，请重新登录')
      })
      return res.clearCookie('xy_session', cookie).json({ ok: true })
    }
    if (op === 'email') {
      const email = extract(emailSchema, req.body.email)
      if (get('SELECT id FROM users WHERE email=?', email)) fail(409, '该邮箱已被使用')
      if (smtp) confirmCode(email, req.body.code)
      if (!run('UPDATE users SET email=? WHERE id=? AND secret=?', email, uid, u.secret).changes)
        fail(409, '账号有变动，请重新登录')
    } else {
      const hash = await encode(extract(passSchema, req.body.next))
      if (!run('UPDATE users SET secret=? WHERE id=? AND secret=?', hash, uid, u.secret).changes)
        fail(409, '账号有变动，请重新登录')
    }
    run('DELETE FROM sessions WHERE uid=? AND id<>?', uid, req.s.id)
    res.json({ ok: true })
  })
  app.get('/api/pull', (req, res) => {
    const since = extract(z.coerce.number().int().nonnegative(), req.query.after || 0)
    const rows = all(
      'SELECT id,seq,length(body) AS len FROM entries WHERE uid=? AND seq>? ORDER BY seq LIMIT 101',
      req.s.uid,
      since,
    )
    let total = 0
    const items = []
    for (const row of rows) {
      if (items.length >= 100 || total > 4000000) break
      items.push(wire(get('SELECT * FROM entries WHERE uid=? AND id=?', req.s.uid, row.id)))
      total += row.len || 0
    }
    res.json({ items, more: rows.length > items.length })
  })
  app.post('/api/save', (req, res) => {
    const changes = extract(
      z.object({ op: key, base: z.number().int().nonnegative(), item: schema }),
      req.body,
    )
    const result = save(req.s, changes)
    res.json(result)
  })
  app.get('/api/history/:id', (req, res) => {
    res.json(
      all(
        'SELECT seq,stamp,device FROM history WHERE uid=? AND id=? AND stamp>? ORDER BY seq DESC LIMIT 100',
        req.s.uid,
        req.params.id,
        now() - 30 * day,
      ),
    )
  })
  app.get('/api/history/:id/:seq', (req, res) => {
    const h = get(
      'SELECT body FROM history WHERE uid=? AND id=? AND seq=? AND stamp>?',
      req.s.uid,
      req.params.id,
      req.params.seq,
      now() - 30 * day,
    )
    if (!h) fail(404, '版本不存在')
    res.json(JSON.parse(h.body))
  })
  app.get('/api/shares', (req, res) =>
    res.json(
      all(
        'SELECT id,token,expires,stamp,seq,hidden FROM shares WHERE uid=? AND expires>? ORDER BY stamp DESC',
        req.s.uid,
        now(),
      ),
    ),
  )
  app.post('/api/share', (req, res) => {
    const { id, seq, days, hide } = extract(
      z.object({
        id: key,
        seq: z.number().int(),
        days: z.union([z.literal(1), z.literal(7), z.literal(30)]),
        hide: z.boolean(),
      }),
      req.body,
    )
    const row = get('SELECT * FROM entries WHERE uid=? AND id=? AND seq=? AND trash=0', req.s.uid, id, seq)
    if (!row) fail(409, '版本有变化，请先同步并重新预览')
    const item = JSON.parse(row.body)
    if (!['doc', 'memo'].includes(item.kind)) fail(400, '只可分享文档或备忘')
    const existing = get('SELECT token FROM shares WHERE uid=? AND id=? AND expires>?', req.s.uid, id, now())
    const token = existing?.token || salt(),
      expires = now() + days * day,
      stamp = now()
    const snapshot = makeSnapshot(item, hide)
    if (!snapshot.body.trim() && !item.title.trim()) fail(400, '隐藏任务后没有可分享的内容')
    run(
      'INSERT OR REPLACE INTO shares VALUES(?,?,?,?,?,?,?,?)',
      token,
      req.s.uid,
      id,
      seq,
      stamp,
      expires,
      +hide,
      JSON.stringify(snapshot),
    )
    res.json({ id, token, expires, stamp, seq, hidden: +hide })
  })
  app.post('/api/revoke', (req, res) => {
    run('DELETE FROM shares WHERE uid=? AND token=?', req.s.uid, extract(key, req.body.token))
    res.json({ ok: true })
  })
  app.post('/api/notifications', (req, res) => {
    if (req.body.subscription === null) {
      run('DELETE FROM subscriptions WHERE uid=?', req.s.uid)
    } else {
      const sub = extract(
        z.object({
          endpoint: z.string().url().max(3000),
          keys: z.object({ p256dh: z.string().max(160), auth: z.string().max(90) }),
        }),
        req.body.subscription,
      )
      const url = new URL(sub.endpoint)
      if (
        url.protocol !== 'https:' ||
        url.port ||
        url.username ||
        url.password ||
        !/(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/.test(
          url.hostname,
        )
      )
        fail(400, '当前推送服务暂不支持')
      run('INSERT OR REPLACE INTO subscriptions VALUES(?,?,?)', req.s.uid, req.s.id, JSON.stringify(sub))
    }
    res.json({ ok: true })
  })
  app.use('/api', (_req, res) => res.status(404).json({ error: '未找到接口' }))
  app.use(
    express.static(resolve(root, 'dist'), {
      setHeaders(res, p) {
        if (!p.includes('assets')) res.set('Cache-Control', 'no-cache')
      },
    }),
  )
  app.get(['/s/:token', '/'], (_req, res) => res.sendFile('index.html', { root: resolve(root, 'dist') }))
  app.use((err, req, res, next) => {
    if (!err.status) console.error(err)
    res.status(err.status || 500).json({
      error:
        err.status === 413 && err.type === 'entity.too.large'
          ? '文档超过 10 MB，请减少图片或分篇保存'
          : err.type === 'entity.parse.failed'
            ? '请求内容不是有效 JSON'
            : err.status
              ? err.message
              : '服务暂时不可用，已保留本机副本',
    })
  })
  let running = false
  const dispatch = async () => {
    if (running) return
    running = true
    try {
      const list = all(
        'SELECT a.*,p.body AS sub,p.sid FROM alarms a JOIN subscriptions p ON a.uid=p.uid JOIN sessions s ON p.sid=s.id WHERE s.expires>? AND a.at BETWEEN ? AND ? LIMIT 20',
        now(),
        now() - day,
        now(),
      )
      for (const row of list) {
        try {
          await webpush.sendNotification(
            JSON.parse(row.sub),
            JSON.stringify({ id: row.task, body: row.body }),
            {
              TTL: 3600,
              timeout: 8000,
              vapidDetails: { subject: env.PUSH_CONTACT || 'mailto:admin@example.com', ...vapid },
            },
          )
          run(
            'DELETE FROM alarms WHERE uid=? AND doc=? AND task=? AND at=?',
            row.uid,
            row.doc,
            row.task,
            row.at,
          )
        } catch (e) {
          if ([404, 410].includes(e.statusCode)) run('DELETE FROM subscriptions WHERE sid=?', row.sid)
        }
      }
      scanReminders()
    } finally {
      running = false
    }
  }
  return { app, store, dispatch, lan }
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const desktop = process.argv.includes('--desktop')
  if (desktop) {
    process.env.HOST = '127.0.0.1'
    process.env.PORT = '4178'
    process.env.DESKTOP = '1'
  }
  const { app, store, dispatch } = createApp()
  const host = process.env.HOST || '127.0.0.1',
    port = Number(process.env.PORT || 4178)
  const service = process.env.TLS_CERT
    ? createServer({ cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) }, app)
    : app
  const url = (process.env.TLS_CERT ? 'https' : 'http') + '://' + host + ':' + port
  const openPage = () => {
    if (desktop && process.platform === 'win32') {
      const proc = spawn('explorer.exe', [url], { windowsHide: true, stdio: 'ignore', detached: true })
      proc.on('error', () => console.log('请在浏览器打开 ' + url))
      proc.unref()
    }
  }
  const listener = service.listen(port, host, () => {
    console.log('CloudNotes 2.5.0  ' + url)
    if (desktop) {
      console.log('请保留这个窗口，关闭窗口会停止服务。')
      openPage()
    }
  })
  listener.on('error', async (e) => {
    if (desktop && e.code === 'EADDRINUSE') {
      const existing = await fetch(url + '/api/health', { signal: AbortSignal.timeout(2500) })
        .then((r) => r.json())
        .catch(() => null)
      if (['cloudnotes', 'xuye'].includes(existing?.app)) {
        console.log('本机已运行 CloudNotes，正在打开原服务。')
        openPage()
        store.db.close()
        return
      }
    }
    console.error('无法启动服务，请检查地址和端口。', e.message)
    process.exitCode = 1
  })
  setInterval(() => dispatch().catch(console.error), 15000).unref()
  setInterval(() => store.cleanup(), 3600000).unref()
}

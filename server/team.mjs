import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { key, makeSnapshot } from '../shared/model.mjs'
import { applyChange, decodeChange } from '../shared/changes.mjs'
import { fail } from './db.mjs'

const handoffTtl = 7 * 86400000

function liveHandoff(store, room) {
  const row = store.get('SELECT * FROM room_handoffs WHERE room=?', room)
  if (!row) return null
  if (row.expires <= Date.now()) {
    store.run('DELETE FROM room_handoffs WHERE room=?', room)
    return null
  }
  return row
}

export function transferRoom(store, room, from, to) {
  if (from === to) fail(400, '请选择其他成员接任创建者')
  if (!store.get('SELECT 1 FROM rooms WHERE id=? AND owner=?', room, from))
    fail(409, '创建者已变化，请刷新后再试')
  if (!store.get('SELECT 1 FROM room_members WHERE room=? AND uid=? AND pending=0', room, to))
    fail(409, '接手者需要先加入这份协作文档')
  const now = Date.now()
  store.run('UPDATE rooms SET owner=?,stamp=?,meta=meta+1 WHERE id=?', to, now, room)
  store.run("UPDATE room_members SET role='editor' WHERE room=? AND uid=?", room, from)
  store.run("UPDATE room_members SET role='owner',pending=0 WHERE room=? AND uid=?", room, to)
  store.run('DELETE FROM room_handoffs WHERE room=?', room)
}

export function preserveOwnedRooms(store, uid) {
  const rooms = store.all('SELECT id FROM rooms WHERE owner=?', uid)
  for (const { id } of rooms) {
    const pending = liveHandoff(store, id)
    let successor =
      pending?.to_uid &&
      store.get('SELECT 1 FROM room_members WHERE room=? AND uid=? AND pending=0', id, pending.to_uid)
        ? pending.to_uid
        : store.get(
            "SELECT uid FROM room_members WHERE room=? AND uid<>? AND pending=0 ORDER BY CASE role WHEN 'editor' THEN 0 WHEN 'commenter' THEN 1 ELSE 2 END, rowid LIMIT 1",
            id,
            uid,
          )?.uid
    if (successor) transferRoom(store, id, uid, successor)
  }
}

const role = z.enum(['editor', 'commenter', 'viewer'])
const rev = z.number().int().nonnegative()
const day = z.union([z.literal(''), z.iso.date()])
const request = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('create'),
    title: z.string().trim().max(600),
    source: key.optional(),
    seq: rev.optional(),
  }),
  z.object({
    action: z.literal('invite'),
    room: key,
    email: z.string().trim().toLowerCase().email().max(254),
    role,
  }),
  z.object({ action: z.literal('answer'), room: key, accept: z.boolean() }),
  z.object({ action: z.literal('member'), room: key, user: key, role: role.nullable() }),
  z.object({ action: z.literal('leave'), room: key }),
  z.object({ action: z.literal('archive'), room: key, value: z.boolean() }),
  z.object({
    action: z.literal('comment'),
    room: key,
    text: z.string().trim().min(1).max(3000),
    quote: z.string().max(400).default(''),
    parent: key.optional(),
  }),
  z.object({ action: z.literal('resolve'), room: key, id: key, done: z.boolean() }),
  z.object({
    action: z.literal('task'),
    room: key,
    id: key.optional(),
    version: rev.optional(),
    text: z.string().trim().min(1).max(600),
    assignee: key.nullable(),
    due: day,
    status: z.enum(['todo', 'doing', 'done']),
  }),
  z.object({ action: z.literal('removeTask'), room: key, id: key, version: rev }),
  z.object({ action: z.literal('versions'), room: key }),
  z.object({ action: z.literal('readVersion'), room: key, seq: rev }),
  z.object({ action: z.literal('checkpoint'), room: key, seq: rev }),
  z.object({ action: z.literal('handoff'), room: key, user: key }),
  z.object({ action: z.literal('cancelHandoff'), room: key }),
  z.object({ action: z.literal('answerHandoff'), room: key, accept: z.boolean() }),
])
const live = z.object({
  room: key,
  after: z.number().int().min(-1),
  meta: z.number().int().optional(),
  tab: key,
  change: z.object({ op: key, title: z.array(z.unknown()), body: z.array(z.unknown()) }).optional(),
})

export function registerTeam(app, store, { extract, limit }) {
  const { db, get, all, run, transaction } = store
  db.exec(
    'CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,title TEXT NOT NULL,body TEXT NOT NULL,assets TEXT NOT NULL,seq INTEGER DEFAULT 0,meta INTEGER DEFAULT 1,stamp INTEGER,archived INTEGER DEFAULT 0);' +
      'CREATE TABLE IF NOT EXISTS room_members(room TEXT REFERENCES rooms(id) ON DELETE CASCADE,uid TEXT REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL,pending INTEGER NOT NULL,PRIMARY KEY(room,uid));' +
      'CREATE INDEX IF NOT EXISTS member_rooms ON room_members(uid,room);' +
      'CREATE TABLE IF NOT EXISTS room_updates(room TEXT REFERENCES rooms(id) ON DELETE CASCADE,seq INTEGER,author TEXT,op TEXT,patch TEXT,PRIMARY KEY(room,seq),UNIQUE(room,author,op));' +
      'CREATE TABLE IF NOT EXISTS room_versions(room TEXT REFERENCES rooms(id) ON DELETE CASCADE,seq INTEGER,title TEXT,body TEXT,author TEXT,stamp INTEGER,PRIMARY KEY(room,seq));' +
      'CREATE TABLE IF NOT EXISTS room_tasks(room TEXT REFERENCES rooms(id) ON DELETE CASCADE,id TEXT PRIMARY KEY,assignee TEXT REFERENCES users(id) ON DELETE SET NULL,text TEXT,due TEXT,status TEXT,version INTEGER,stamp INTEGER);' +
      'CREATE INDEX IF NOT EXISTS tasks_in_room ON room_tasks(room);' +
      'CREATE TABLE IF NOT EXISTS room_comments(room TEXT REFERENCES rooms(id) ON DELETE CASCADE,id TEXT PRIMARY KEY,author TEXT,quote TEXT,text TEXT,stamp INTEGER,done INTEGER,parent TEXT);' +
      'CREATE INDEX IF NOT EXISTS discussion ON room_comments(room,stamp);' +
      'CREATE TRIGGER IF NOT EXISTS team_leave AFTER DELETE ON room_members BEGIN UPDATE room_tasks SET assignee=NULL,version=version+1 WHERE room=OLD.room AND assignee=OLD.uid; UPDATE rooms SET meta=meta+1 WHERE id=OLD.room; END;' +
      'CREATE TABLE IF NOT EXISTS room_handoffs(room TEXT PRIMARY KEY REFERENCES rooms(id) ON DELETE CASCADE,from_uid TEXT NOT NULL,to_uid TEXT NOT NULL,stamp INTEGER NOT NULL,expires INTEGER NOT NULL);',
  )
  const editable = (m) => ['editor', 'owner'].includes(m.role)
  function membership(room, uid, pending = false) {
    const m = get(
      'SELECT r.id,r.seq,r.meta,r.archived,m.role,m.pending FROM rooms r JOIN room_members m ON m.room=r.id WHERE r.id=? AND m.uid=?',
      room,
      uid,
    )
    if (!m || (!pending && m.pending)) fail(403, '尚未加入或已被移出这份协作文档')
    return m
  }
  function checkpoint(room, uid) {
    run(
      'INSERT OR IGNORE INTO room_versions SELECT id,seq,title,body,?,? FROM rooms WHERE id=?',
      uid,
      Date.now(),
      room,
    )
    run(
      'DELETE FROM room_versions WHERE room=? AND seq NOT IN (SELECT seq FROM room_versions WHERE room=? ORDER BY seq DESC LIMIT 50)',
      room,
      room,
    )
  }
  app.get('/api/team', (req, res) => {
    const { uid } = req.s
    const rooms = all(
      'SELECT r.id,r.title,r.stamp,r.archived,m.role,m.pending,u.email AS owner,(SELECT count(*) FROM room_members WHERE room=r.id AND pending=0) AS people,h.to_uid AS handoffTo,t.email AS handoffEmail,h.expires AS handoffExpires FROM room_members m JOIN rooms r ON r.id=m.room JOIN users u ON u.id=r.owner LEFT JOIN room_handoffs h ON h.room=r.id AND h.expires>? LEFT JOIN users t ON t.id=h.to_uid WHERE m.uid=? AND (r.archived=0 OR r.owner=?) ORDER BY r.stamp DESC',
      Date.now(),
      uid,
      uid,
    )
    const tasks = all(
      'SELECT t.* FROM room_tasks t JOIN room_members m ON t.room=m.room JOIN rooms r ON r.id=t.room WHERE m.uid=? AND m.pending=0 AND r.archived=0 ORDER BY t.stamp DESC',
      uid,
    )
    res.json({ rooms, tasks })
  })
  function command(req) {
    const a = extract(request, req.body),
      { uid } = req.s
    const now = Date.now()
    if (a.action === 'create') {
      const id = randomUUID()
      let base = { body: '', assets: {}, title: '' }
      if (a.source) {
        const row = get(
          'SELECT body FROM entries WHERE uid=? AND id=? AND seq=? AND trash=0',
          uid,
          a.source,
          a.seq ?? -1,
        )
        if (!row?.body) fail(409, '请先同步原文，再创建协作副本')
        const doc = JSON.parse(row.body)
        if (!['doc', 'memo'].includes(doc.kind)) fail(400, '只支持文档或备忘录')
        base = makeSnapshot(doc, false)
      }
      run(
        'INSERT INTO rooms(id,owner,title,body,assets,stamp) VALUES(?,?,?,?,?,?)',
        id,
        uid,
        a.title || base.title || '未命名协作文档',
        base.body.replace(/\r\n?/g, '\n'),
        JSON.stringify(base.assets),
        now,
      )
      run("INSERT INTO room_members VALUES(?,?,'owner',0)", id, uid)
      checkpoint(id, uid)
      return { id }
    }
    const room = a.room,
      m = membership(room, uid, a.action === 'answer')
    const owner = m.role === 'owner'
    if (a.action === 'archive') {
      if (!owner) fail(403, '仅创建者可以归档或恢复')
      run('UPDATE rooms SET archived=?,stamp=?,meta=meta+1 WHERE id=?', +a.value, now, room)
      return { ok: true }
    }
    if (a.action === 'handoff') {
      if (!owner) fail(403, '仅创建者可以移交所有权')
      if (a.user === uid) fail(400, '请选择其他成员接任创建者')
      if (!get('SELECT 1 FROM room_members WHERE room=? AND uid=? AND pending=0', room, a.user))
        fail(400, '请选择已加入的成员')
      run(
        'INSERT OR REPLACE INTO room_handoffs VALUES(?,?,?,?,?)',
        room,
        uid,
        a.user,
        now,
        now + handoffTtl,
      )
      run('UPDATE rooms SET stamp=?,meta=meta+1 WHERE id=?', now, room)
      return { ok: true }
    }
    if (a.action === 'cancelHandoff') {
      if (!owner) fail(403, '仅创建者可以撤回交接')
      run('DELETE FROM room_handoffs WHERE room=?', room)
      run('UPDATE rooms SET stamp=?,meta=meta+1 WHERE id=?', now, room)
      return { ok: true }
    }
    if (a.action === 'answerHandoff') {
      const pending = liveHandoff(store, room)
      if (!pending || pending.to_uid !== uid) fail(409, '当前没有待确认的所有权交接')
      if (a.accept) transferRoom(store, room, pending.from_uid, uid)
      else {
        run('DELETE FROM room_handoffs WHERE room=?', room)
        run('UPDATE rooms SET stamp=?,meta=meta+1 WHERE id=?', now, room)
      }
      return { ok: true }
    }
    if (m.archived) fail(403, '协作文档已归档')
    const moderator = () => {
      if (!owner) fail(403, '仅创建者可以管理成员')
    }
    const writer = () => {
      if (!editable(m)) fail(403, '需要编辑权限')
    }
    function remove(user) {
      run('DELETE FROM room_members WHERE room=? AND uid=?', room, user)
    }
    switch (a.action) {
      case 'invite': {
        moderator()
        const target = get('SELECT id FROM users WHERE email=?', a.email)
        if (!target) fail(404, '请对方先在此服务注册账号')
        if (get('SELECT 1 FROM room_members WHERE room=? AND uid=?', room, target.id))
          fail(409, '此账号已加入或已收到邀请')
        run('INSERT INTO room_members VALUES(?,?,?,1)', room, target.id, a.role)
        break
      }
      case 'answer':
        if (!m.pending) fail(409, '邀请已处理')
        if (a.accept) run('UPDATE room_members SET pending=0 WHERE room=? AND uid=?', room, uid)
        else remove(uid)
        break
      case 'leave':
        if (owner) fail(409, '创建者请使用归档')
        remove(uid)
        break
      case 'member':
        moderator()
        if (uid === a.user) fail(400, '不可更改创建者权限')
        if (!a.role) {
          const pending = liveHandoff(store, room)
          if (pending?.to_uid === a.user) run('DELETE FROM room_handoffs WHERE room=?', room)
          remove(a.user)
        }
        else {
          if (!run('UPDATE room_members SET role=? WHERE room=? AND uid=?', a.role, room, a.user).changes)
            fail(404, '成员不存在')
          if (a.role !== 'editor')
            run(
              'UPDATE room_tasks SET assignee=NULL,version=version+1 WHERE room=? AND assignee=?',
              room,
              a.user,
            )
        }
        break
      case 'comment': {
        if (m.role === 'viewer') fail(403, '需要评论权限')
        if (
          a.parent &&
          !get(
            'SELECT 1 FROM room_comments WHERE room=? AND id=? AND parent IS NULL AND done=0',
            room,
            a.parent,
          )
        )
          fail(409, '讨论已解决或不存在')
        run(
          'INSERT INTO room_comments VALUES(?,?,?,?,?,?,0,?)',
          room,
          randomUUID(),
          uid,
          a.quote,
          a.text,
          now,
          a.parent ?? null,
        )
        break
      }
      case 'resolve': {
        const post = get(
          'SELECT author FROM room_comments WHERE room=? AND id=? AND parent IS NULL',
          room,
          a.id,
        )
        if (!post) fail(404, '评论不存在')
        if (!editable(m) && !(m.role === 'commenter' && post.author === uid))
          fail(403, '仅编辑者或评论人可以处理')
        run('UPDATE room_comments SET done=? WHERE room=? AND id=?', +a.done, room, a.id)
        break
      }
      case 'task': {
        writer()
        if (
          a.assignee &&
          !get(
            "SELECT 1 FROM room_members WHERE room=? AND uid=? AND pending=0 AND role IN ('editor','owner')",
            room,
            a.assignee,
          )
        )
          fail(400, '请选择已加入且有编辑权限的负责人')
        if (!a.id)
          run(
            'INSERT INTO room_tasks VALUES(?,?,?,?,?,?,1,?)',
            room,
            randomUUID(),
            a.assignee,
            a.text,
            a.due,
            a.status,
            now,
          )
        else if (
          !run(
            'UPDATE room_tasks SET text=?,assignee=?,due=?,status=?,version=version+1,stamp=? WHERE id=? AND room=? AND version=?',
            a.text,
            a.assignee,
            a.due,
            a.status,
            now,
            a.id,
            room,
            a.version ?? -1,
          ).changes
        )
          fail(409, '任务已被其他成员更新，请重新打开任务')
        break
      }
      case 'removeTask':
        writer()
        if (!run('DELETE FROM room_tasks WHERE room=? AND id=? AND version=?', room, a.id, a.version).changes)
          fail(409, '任务已变化，请刷新后重试')
        break
      case 'checkpoint':
        writer()
        if (m.seq !== a.seq) fail(409, '版本已变化，请同步完成后再保存')
        checkpoint(room, uid)
        break
      case 'versions':
        return all(
          'SELECT v.seq,v.stamp,u.email FROM room_versions v LEFT JOIN users u ON u.id=v.author WHERE room=? ORDER BY seq DESC',
          room,
        )
      case 'readVersion': {
        const version = get('SELECT title,body FROM room_versions WHERE room=? AND seq=?', room, a.seq)
        if (!version) fail(404, '版本已过期')
        return version
      }
    }
    run('UPDATE rooms SET stamp=?,meta=meta+1 WHERE id=?', now, room)
    return { ok: true }
  }
  app.post('/api/team', limit(180, 1), (req, res) => res.json(transaction(() => command(req))))

  const presence = new Map()
  function activity(room, tab, user, members) {
    const now = Date.now()
    for (const [key, p] of presence) if (p.until < now) presence.delete(key)
    presence.set(room + ':' + user.id + ':' + tab, {
      room,
      uid: user.uid,
      device: user.device,
      until: now + 7500,
    })
    const active = [...presence.values()].filter(
      (p) => p.room === room && members.some((m) => m.uid === p.uid && !m.pending),
    )
    return active.map(({ uid, device }) => ({ uid, device }))
  }
  function apply(room, m, uid, change) {
    const content = get('SELECT title,body FROM rooms WHERE id=?', room)
    let title, body
    try {
      title = applyChange(content.title, decodeChange(change.title, content.title.length, 600))
      body = applyChange(content.body, decodeChange(change.body, content.body.length, 1000000))
      if (/[\r\n]/.test(title) || !title.isWellFormed() || !body.isWellFormed()) throw Error()
    } catch {
      fail(400, '无法保存这次修改，请检查文档长度与格式')
    }
    const now = Date.now()
    run('INSERT INTO room_updates VALUES(?,?,?,?,?)', room, m.seq + 1, uid, change.op, JSON.stringify(change))
    run('UPDATE rooms SET title=?,body=?,stamp=?,seq=seq+1 WHERE id=?', title, body, now, room)
    const last = get('SELECT stamp,author FROM room_versions WHERE room=? ORDER BY seq DESC LIMIT 1', room)
    if (!last || last.author !== uid || now - last.stamp > 60000) checkpoint(room, uid)
    run('DELETE FROM room_updates WHERE room=? AND seq<=?', room, m.seq + 1 - 1000)
  }
  app.post('/api/team/live', (req, res) => {
    const { room, tab, after, change, meta } = extract(live, req.body)
    const { uid } = req.s
    const m = membership(room, uid)
    if (m.archived) fail(403, '协作文档已归档')
    if (change && !editable(m)) fail(403, '已失去编辑权限，请保存本机修改后重新打开')
    if (change && after < 0) fail(400, '请先加载协作文档')
    if (after > m.seq) fail(409, '本机版本超前，请备份后重新加载')
    if (change && after === m.seq) {
      if (get('SELECT 1 FROM room_updates WHERE room=? AND author=? AND op=?', room, uid, change.op))
        fail(409, '修改已提交，请重新打开')
      transaction(() => apply(room, m, uid, change))
      m.seq++
    }
    const members = all(
      'SELECT m.uid,u.email,m.role,m.pending FROM room_members m JOIN users u ON u.id=m.uid WHERE m.room=? AND (m.pending=0 OR ?=1) ORDER BY m.rowid',
      room,
      +(m.role === 'owner'),
    )
    const out = {
      seq: m.seq,
      meta: m.meta,
      role: m.role,
      members,
      active: activity(room, tab, req.s, members),
      updates: [],
    }
    if (after === -1) {
      const d = get('SELECT title,body,assets FROM rooms WHERE id=?', room)
      out.doc = { title: d.title, body: d.body, assets: JSON.parse(d.assets) }
    } else if (after < m.seq) {
      const batches = all(
        'SELECT seq,author,patch FROM room_updates WHERE room=? AND seq>? ORDER BY seq LIMIT 64',
        room,
        after,
      )
      if (batches[0]?.seq !== after + 1) fail(409, '离线期间版本更新过多，请导出本机修改后重新加载')
      let size = 0
      for (const batch of batches) {
        if (size > 1000000) break
        size += batch.patch.length
        out.updates.push({ ...JSON.parse(batch.patch), seq: batch.seq, author: batch.author })
      }
    }
    if (meta !== m.meta) {
      out.tasks = all('SELECT * FROM room_tasks WHERE room=? ORDER BY stamp DESC', room)
      out.comments = all(
        'SELECT c.*,u.email FROM room_comments c LEFT JOIN users u ON u.id=c.author WHERE room=? ORDER BY c.stamp',
        room,
      )
      const pending = liveHandoff(store, room)
      out.handoff = pending
        ? {
            to: pending.to_uid,
            email: get('SELECT email FROM users WHERE id=?', pending.to_uid)?.email || '',
            expires: pending.expires,
          }
        : null
    }
    res.json(out)
  })
}

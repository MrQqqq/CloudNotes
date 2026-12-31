import { z } from 'zod'
import { key } from '../shared/model.mjs'
import { fail } from './db.mjs'

const seenBody = z.object({
  ids: z.array(key).max(200).optional(),
  all: z.boolean().optional(),
})

function today(now = Date.now()) {
  return new Date(now - new Date(now).getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}

function tomorrow(day) {
  const date = new Date(day + 'T00:00:00')
  date.setDate(date.getDate() + 1)
  return date.toISOString().slice(0, 10)
}

export function reminderKind(task, day = today()) {
  if (!task.assignee || task.status === 'done' || !task.due) return task.assignee && task.status !== 'done' ? 'assigned' : ''
  if (task.due < day) return 'overdue'
  if (task.due === day || task.due === tomorrow(day)) return 'upcoming'
  return 'assigned'
}

export function scanTeamReminders(store, now = Date.now()) {
  const { all, run, get } = store
  const day = today(now)
  const tasks = all(
    `SELECT t.id,t.room,t.assignee,t.text,t.due,t.status,t.version,t.stamp,r.title AS roomTitle,r.archived
     FROM room_tasks t
     JOIN rooms r ON r.id=t.room
     JOIN room_members m ON m.room=t.room AND m.uid=t.assignee AND m.pending=0
     WHERE t.assignee IS NOT NULL AND t.status!='done' AND r.archived=0`,
  )
  const live = new Set()
  for (const task of tasks) {
    const kind = reminderKind(task, day)
    if (!kind) continue
    const id = task.id + '_' + kind
    live.add(id)
    const previous = get('SELECT id,seen FROM team_reminders WHERE id=?', id)
    if (previous) {
      run(
        'UPDATE team_reminders SET text=?,room_title=?,stamp=? WHERE id=?',
        task.text,
        task.roomTitle,
        now,
        id,
      )
      continue
    }
    run(
      'INSERT INTO team_reminders(id,uid,room,task,kind,due,text,room_title,stamp,seen) VALUES(?,?,?,?,?,?,?,?,?,0)',
      id,
      task.assignee,
      task.room,
      task.id,
      kind,
      task.due || '',
      task.text,
      task.roomTitle,
      now,
    )
  }
  for (const row of all('SELECT id FROM team_reminders')) {
    if (!live.has(row.id)) run('DELETE FROM team_reminders WHERE id=?', row.id)
  }
  return all('SELECT count(*) AS n FROM team_reminders')[0].n
}

export function registerTeamReminders(app, store, { extract }) {
  const { db, all, run } = store
  db.exec(`
    CREATE TABLE IF NOT EXISTS team_reminders(
      id TEXT PRIMARY KEY,
      uid TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      room TEXT NOT NULL,
      task TEXT NOT NULL,
      kind TEXT NOT NULL,
      due TEXT NOT NULL,
      text TEXT NOT NULL,
      room_title TEXT NOT NULL,
      stamp INTEGER NOT NULL,
      seen INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS team_reminders_uid ON team_reminders(uid,seen,stamp);
  `)
  app.get('/api/team/reminders', (req, res) => {
    scanTeamReminders(store)
    const items = all(
      'SELECT id,room,task,kind,due,text,room_title AS roomTitle,stamp,seen FROM team_reminders WHERE uid=? ORDER BY seen, stamp DESC',
      req.s.uid,
    )
    res.json({
      items,
      unread: items.filter((item) => !item.seen).length,
    })
  })
  app.post('/api/team/reminders', (req, res) => {
    const body = extract(seenBody, req.body || {})
    if (body.all) run('UPDATE team_reminders SET seen=1 WHERE uid=?', req.s.uid)
    else if (body.ids?.length) {
      for (const id of body.ids) run('UPDATE team_reminders SET seen=1 WHERE uid=? AND id=?', req.s.uid, id)
    } else fail(400, '请选择要标记的提醒')
    res.json({ ok: true })
  })
  return () => scanTeamReminders(store)
}

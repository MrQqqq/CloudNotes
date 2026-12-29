import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
export const day = 86400000
export const fail = (status, message) => {
  throw Object.assign(new Error(message), { status })
}
export function openStore(home) {
  mkdirSync(home, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(join(home, 'xuye.sqlite'))
  db.exec(
    'PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;',
  )
  db.exec(
    [
      'CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,secret TEXT NOT NULL)',
      'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY,token TEXT UNIQUE NOT NULL,uid TEXT REFERENCES users(id) ON DELETE CASCADE,device TEXT,expires INTEGER,last INTEGER)',
      'CREATE TABLE IF NOT EXISTS codes (email TEXT PRIMARY KEY,code TEXT,expires INTEGER,tries INTEGER)',
      'CREATE TABLE IF NOT EXISTS entries (uid TEXT REFERENCES users(id) ON DELETE CASCADE,id TEXT,seq INTEGER UNIQUE,body TEXT,stamp INTEGER,device TEXT,trash INTEGER,PRIMARY KEY(uid,id))',
      'CREATE TABLE IF NOT EXISTS history (uid TEXT REFERENCES users(id) ON DELETE CASCADE,id TEXT,seq INTEGER PRIMARY KEY AUTOINCREMENT,body TEXT,stamp INTEGER,device TEXT)',
      'CREATE INDEX IF NOT EXISTS revisions ON history(uid,id,seq DESC)',
      'CREATE TABLE IF NOT EXISTS receipts(uid TEXT REFERENCES users(id) ON DELETE CASCADE,op TEXT,seq INTEGER,stamp INTEGER,PRIMARY KEY(uid,op))',
      'CREATE TABLE IF NOT EXISTS shares(token TEXT PRIMARY KEY,uid TEXT REFERENCES users(id) ON DELETE CASCADE,id TEXT,seq INTEGER,stamp INTEGER,expires INTEGER,hidden INTEGER,body TEXT,UNIQUE(uid,id))',
      'CREATE TABLE IF NOT EXISTS subscriptions (uid TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,sid TEXT UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,body TEXT)',
      'CREATE TABLE IF NOT EXISTS alarms(uid TEXT REFERENCES users(id) ON DELETE CASCADE,doc TEXT,task TEXT,at INTEGER,body TEXT,PRIMARY KEY(uid,doc,task))',
      'CREATE TABLE IF NOT EXISTS config(name TEXT PRIMARY KEY,value TEXT)',
    ].join(';'),
  )
  const run = (sql, ...args) => db.prepare(sql).run(...args)
  const get = (sql, ...args) => db.prepare(sql).get(...args)
  const all = (sql, ...args) => db.prepare(sql).all(...args)
  const transaction = (fn) => {
    db.exec('BEGIN IMMEDIATE')
    try {
      const out = fn()
      db.exec('COMMIT')
      return out
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
  }
  function save(session, change) {
    const { uid, device } = session,
      { op, base, item } = change
    const now = Date.now()
    return transaction(() => {
      const seen = get('SELECT seq FROM receipts WHERE uid=? AND op=?', uid, op)
      if (seen) return { seq: seen.seq }
      const current = get('SELECT * FROM entries WHERE uid=? AND id=?', uid, item.id)
      if ((current?.seq || 0) !== base) return { conflict: true, current: current ? wire(current) : null }
      const body = JSON.stringify({ ...item, time: now, deleted: item.deleted ? current?.trash || now : 0 })
      const seq = Number(
        run(
          'INSERT INTO history(uid,id,body,stamp,device) VALUES(?,?,?,?,?)',
          uid,
          item.id,
          body,
          now,
          device,
        ).lastInsertRowid,
      )
      run(
        'INSERT OR REPLACE INTO entries VALUES(?,?,?,?,?,?,?)',
        uid,
        item.id,
        seq,
        body,
        now,
        device,
        item.deleted ? current?.trash || now : 0,
      )
      run('INSERT INTO receipts VALUES(?,?,?,?)', uid, op, seq, now)
      if (item.deleted) run('DELETE FROM shares WHERE uid=? AND id=?', uid, item.id)
      run('DELETE FROM alarms WHERE uid=? AND doc=?', uid, item.id)
      if (!item.deleted)
        for (const t of item.tasks)
          if (!t.done && t.at > now)
            run(
              'INSERT OR REPLACE INTO alarms VALUES(?,?,?,?,?)',
              uid,
              item.id,
              t.id,
              t.at,
              t.text.slice(0, 120),
            )
      run(
        'DELETE FROM history WHERE seq IN (SELECT seq FROM history WHERE uid=? AND id=? ORDER BY seq DESC LIMIT -1 OFFSET 100)',
        uid,
        item.id,
      )
      return { seq, time: now }
    })
  }
  function wire(row) {
    return { seq: row.seq, id: row.id, device: row.device, item: row.body ? JSON.parse(row.body) : null }
  }
  function cleanup() {
    const now = Date.now()
    for (const table of ['codes', 'shares', 'sessions'])
      run('DELETE FROM ' + table + ' WHERE expires<=?', now)
    run('DELETE FROM receipts WHERE stamp<?', now - 30 * day)
    run('DELETE FROM history WHERE stamp<? AND seq NOT IN (SELECT seq FROM entries)', now - 30 * day)
    run('DELETE FROM alarms WHERE at<?', now - day)
    for (const row of all(
      'SELECT uid,id FROM entries WHERE trash>0 AND trash<? AND body IS NOT NULL',
      now - 30 * day,
    )) {
      transaction(() => {
        const seq = Number(
          run("INSERT INTO history(uid,id,stamp,device) VALUES(?,?,?,'清理')", row.uid, row.id, now)
            .lastInsertRowid,
        )
        run('UPDATE entries SET body=NULL,seq=?,stamp=? WHERE uid=? AND id=?', seq, now, row.uid, row.id)
        run('DELETE FROM history WHERE uid=? AND id=?', row.uid, row.id)
      })
    }
  }
  cleanup()
  return { db, get, run, all, transaction, save, cleanup, wire }
}

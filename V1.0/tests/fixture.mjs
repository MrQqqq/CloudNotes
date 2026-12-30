import { createApp } from '../server/index.mjs'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'

export const example = { email: 'personal@example.test', password: 'example-1234' }
export const item = (overrides = {}) => ({
  id: randomUUID(),
  kind: 'doc',
  title: '手记',
  body: '记录',
  created: Date.now(),
  time: Date.now(),
  deleted: 0,
  folder: '',
  tags: [],
  star: false,
  archived: false,
  mode: 'rich',
  tasks: [],
  assets: {},
  ...overrides,
})
export async function launch(t, env = {}, catalogRequest) {
  const base = resolve('.verify')
  mkdirSync(base, { recursive: true })
  const home = mkdtempSync(join(base, 'case-'))
  const { app, store } = createApp({ home, env, catalogRequest })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve))
    store.db.close()
    if (home.startsWith(join(base, 'case-'))) rmSync(home, { recursive: true, force: true })
  })
  const send = globalThis.fetch
  function client(device) {
    let cookie = '',
      account = ''
    const request = async (path, opts = {}) => {
      const res = await send(url + path, { ...opts, headers: { ...opts.headers, cookie } })
      const session = res.headers.get('set-cookie')
      if (session) cookie = session.split(';')[0]
      return res
    }
    async function api(path, body, status = 200) {
      const res = await request('/api/' + path, {
        method: body ? 'POST' : 'GET',
        headers: { 'x-xuye': '1', 'x-account': account, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      const out = await res.json()
      assert.equal(res.status, status, path + ' ' + (out.error || ''))
      if (path === 'auth' && res.ok) account = out.id
      return out
    }
    return {
      request,
      api,
      auth: (mode = 'register', opts = {}, status) =>
        api('auth', { device, mode, ...example, ...opts }, status),
      save: (item, base = 0, op = randomUUID()) => api('save', { item, base, op }),
    }
  }
  return { client, store, url }
}

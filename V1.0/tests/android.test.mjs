import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { resolve, join } from 'node:path'
import { unzipSync } from 'fflate'
import { launch, example } from './fixture.mjs'
import 'fake-indexeddb/auto'
globalThis.BroadcastChannel = undefined

const apk = 'downloads/CloudNotes.apk'
test(
  'APK 嵌入网页应用的每个文件，路径可由 Android 读取，下载内容相同',
  { skip: !existsSync(apk) },
  async (t) => {
    const file = readFileSync(apk)
    const files = unzipSync(file)
    assert.ok(files['classes.dex'] && files['AndroidManifest.xml'])
    for (const name of Object.keys(files)) {
      assert.ok(!name.includes('\\'))
      assert.ok(!/\.(p12|dpapi|sqlite|env|jks)$/i.test(name))
    }
    for (const name of readdirSync('dist', { recursive: true, withFileTypes: true }).filter((f) =>
      f.isFile(),
    )) {
      const asset = join(name.parentPath, name.name).slice(5).replaceAll('\\', '/')
      assert.deepEqual(Buffer.from(files['assets/web/' + asset]), readFileSync('dist/' + asset))
    }
    const { url } = await launch(t)
    const data = await fetch(url + '/downloads/CloudNotes.apk')
    assert.equal(data.headers.get('content-type'), 'application/vnd.android.package-archive')
    assert.deepEqual(Buffer.from(await data.arrayBuffer()), file)
    const health = await (await fetch(url + '/api/health')).json()
    assert.equal(health.app, 'cloudnotes')
  },
)
test('未连接服务器时安卓本机模式可启动，导出文件按块交给系统保存', async () => {
  const buffer = []
  globalThis.window = {
    CloudNotesNative: {
      server: () => '',
      beginExport: () => true,
      appendExport: (chunk) => {
        buffer.push(Buffer.from(chunk, 'base64'))
        return true
      },
      finishExport: () => {},
    },
  }
  const bridge = await import('../src/native.ts?local-test')
  const { data } = await bridge.mobileRequest('me')
  assert.equal(data.account, null)
  const text = '日记 ☁️\n'.repeat(14873)
  await bridge.saveToPhone('note.md', text, 'text/markdown;charset=utf-8')
  assert.ok(buffer.length > 1)
  assert.equal(Buffer.concat(buffer).toString('utf8'), text)
  delete globalThis.window
})

const toolchain = resolve('../toolchain')
const localJdk =
  existsSync(toolchain) &&
  readdirSync(toolchain, { withFileTypes: true }).find((f) => f.isDirectory() && f.name.startsWith('jdk'))
const jdk = process.env.JAVA_HOME || (localJdk ? join(toolchain, localJdk.name) : null)
test('Android Java 网络代码经应用接口登录、同步中文和图片、接续网页修改并退出', { skip: !jdk }, async (t) => {
  const { client, url } = await launch(t)
  const classes = mkdtempSync(resolve('.verify', 'probe-'))
  t.after(() => {
    rmSync(classes, { recursive: true, force: true })
    delete globalThis.window
  })
  await promisify(execFile)(join(jdk, 'bin', 'javac'), [
    '-encoding',
    'UTF-8',
    '-d',
    classes,
    'android/src/app/cloudnotes/personal/SyncTransport.java',
    'tests/AndroidNetworkProbe.java',
  ])
  const desktop = client('电脑')
  await desktop.auth()
  let session = ''
  const calls = []
  const win = (globalThis.window = Object.assign(new EventTarget(), {
    setTimeout,
    CloudNotesNative: {
      server: () => url,
      request(id, path, body, account) {
        calls.push(path)
        const proc = execFile(
          join(jdk, 'bin', 'java'),
          ['-cp', classes, 'app.cloudnotes.personal.AndroidNetworkProbe', url, path, account],
          (err, result) => {
            if (err) {
              win.cloudNotesResponse(id, 0, JSON.stringify({ error: err.message }))
              return
            }
            const [code, cookie, data] = result.split(/\r?\n/)
            if (cookie !== '-') session = cookie
            win.cloudNotesResponse(id, Number(code), Buffer.from(data, 'base64').toString('utf8'))
          },
        )
        proc.stdin.end(session + '\n' + Buffer.from(body).toString('base64') + '\n')
      },
    },
  }))
  const app = await import('../src/data.ts?android-integration')
  await app.signIn({ ...example, mode: 'login' })
  assert.ok((await app.api('library')).featured.some((book) => book.id === 7337))
  await assert.rejects(app.api('catalog', { action: 'status', job: 'expired' }), /下载记录/)
  await app.flush()
  const doc = app.blank('doc', {
    title: '手机记录',
    body: '第一段\n![写作](assets/photo.png)',
    assets: { 'photo.png': 'data:image/png;base64,QUJD' },
  })
  await app.put(doc)
  await app.flush()
  const pushed = (await desktop.api('pull')).items[0]
  assert.deepEqual(pushed.item.assets, doc.assets)
  assert.equal(pushed.item.title, '手机记录')
  assert.equal(pushed.device, 'Android · CloudNotes')
  await desktop.save({ ...pushed.item, body: '在电脑接着写' }, pushed.seq)
  await app.flush()
  assert.equal(app.current().entries[doc.id].item.body, '在电脑接着写')
  const team = await app.api('team', {
    action: 'create',
    title: '双端会议',
    source: doc.id,
    seq: app.current().entries[doc.id].seq,
  })
  const webRoom = await desktop.api('team/live', { room: team.id, tab: 'web', after: -1 })
  assert.equal(webRoom.doc.body, '在电脑接着写')
  const { TeamBuffer } = await import('../src/teamSync.ts')
  const buf = new TeamBuffer({ ...webRoom.doc, seq: webRoom.seq, pending: [] })
  buf.change({ title: buf.title, body: buf.body + '，安卓补充' }, app.uid())
  await app.api('team/live', { room: team.id, tab: 'phone', after: 0, change: buf.next() })
  const afterMobile = await desktop.api('team/live', { room: team.id, tab: 'web', after: -1 })
  assert.equal(afterMobile.doc.body, '在电脑接着写，安卓补充')
  assert.ok(calls.includes('team/live'))
  await app.signOut()
  assert.equal(session, '')
  assert.ok(calls.includes('save') && calls.includes('logout'))
})

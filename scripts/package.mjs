import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, cpSync, mkdtempSync } from 'node:fs'
import { resolve, relative, join, basename } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { zipSync, strToU8 } from 'fflate'
import { manualFiles } from './manual.mjs'

const cwd = process.cwd()
const output = resolve(process.env.XY_OUTPUT || '../output')
const runtime = [
  'express',
  'cookie-parser',
  'express-rate-limit',
  'web-push',
  'nodemailer',
  'zod',
  '@codemirror/state',
]
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'))
const pkg = JSON.parse(readFileSync('package.json', 'utf8'))
const short = {
  name: pkg.name,
  version: pkg.version,
  private: true,
  type: 'module',
  engines: { node: '>=24' },
  scripts: { start: pkg.scripts.start },
  dependencies: Object.fromEntries(
    runtime.map((name) => [name, lock.packages['node_modules/' + name].version]),
  ),
}
if (!existsSync('dist/sw.js')) throw Error('Run npm run build first.')
mkdirSync('release', { recursive: true })
mkdirSync(output, { recursive: true })
const stage = mkdtempSync(resolve('release', 'v1-'))
const copy = (name, to = basename(name)) => cpSync(name, join(stage, to), { recursive: true })
for (const entry of ['dist', 'shared', 'server', '使用说明.txt', 'README.md']) copy(entry)
for (const entry of readdirSync('deploy')) copy('deploy/' + entry)
if (existsSync('downloads/CloudNotes.apk')) copy('downloads/CloudNotes.apk', 'downloads/CloudNotes.apk')
else {
  mkdirSync(join(stage, 'downloads'))
  writeFileSync(join(stage, 'downloads', '.keep'), '')
}
writeFileSync(join(stage, 'package.json'), JSON.stringify(short, null, 2))
lock.packages[''] = short
writeFileSync(join(stage, 'package-lock.json'), JSON.stringify(lock, null, 2))
const npm = (...args) =>
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, ...args, '--ignore-scripts', '--no-audit', '--no-fund', '--prefer-offline'],
    { cwd: stage, stdio: 'inherit' },
  )
npm('install', '--package-lock-only', '--omit=dev')
npm('ci', '--omit=dev')
const notices = []
for (const [name, info] of Object.entries(lock.packages)) {
  if (!name || info.dev || !existsSync(name)) continue
  const file = readdirSync(name).find((name) => /^(license|licence|copying)(\.(txt|md))?$/i.test(name))
  notices.push(
    name.replace(/^node_modules\//, '') +
      ' ' +
      info.version +
      ' ' +
      info.license +
      '\n' +
      (file ? readFileSync(join(name, file), 'utf8') : ''),
  )
}
writeFileSync(join(stage, 'THIRD-PARTY-NOTICES.txt'), notices.join('\n\n----\n\n'))
const checks = []
const manual = manualFiles()
function pack(name, base, paths, extra = {}) {
  const files = { ...manual, ...extra }
  const add = (file) => {
    const key = relative(base, file).replaceAll('\\', '/')
    if (
      key.startsWith('../') ||
      /(^|\/)(?:\.env|data|\.verify|\.git)(\/|$)|\.sqlite|\.(pem|p12|jks|keystore|dpapi)$/i.test(key)
    )
      throw Error('Unexpected file ' + key)
    files[key] = new Uint8Array(readFileSync(file))
  }
  for (const name of paths) {
    const path = join(base, name)
    const entry = readdirSync(base, { withFileTypes: true }).find((x) => x.name === name)
    if (entry?.isDirectory()) {
      for (const f of readdirSync(path, { recursive: true, withFileTypes: true }))
        if (f.isFile()) add(join(f.parentPath, f.name))
    } else add(path)
  }
  if (files['启动CloudNotes.cmd'])
    files['启动CloudNotes.cmd'] = strToU8(
      readFileSync('启动CloudNotes.cmd', 'utf8').replace(/\r?\n/g, '\r\n'),
    )
  const filename = 'CloudNotes-V2.5-' + name + '.zip'
  const data = zipSync(files, { level: 5 })
  writeFileSync(join(output, filename), data)
  checks.push(createHash('sha256').update(data).digest('hex') + '  ' + filename)
  console.log(filename + '  ' + (data.length / 1048576).toFixed(2) + ' MiB')
}
const common = [
  'package.json',
  'package-lock.json',
  'node_modules',
  'dist',
  ...(existsSync(join(stage, 'downloads')) ? ['downloads'] : []),
  'server',
  'shared',
  '使用说明.txt',
  'README.md',
  'THIRD-PARTY-NOTICES.txt',
]
pack('服务器部署包', stage, [...common, ...readdirSync('deploy')])
pack('源码', cwd, [
  'src',
  'android',
  'server',
  'shared',
  'scripts',
  'tests',
  'deploy',
  'public',
  'package.json',
  'package-lock.json',
  '.gitignore',
  'service-worker.js',
  'tsconfig.json',
  'vite.config.ts',
  'index.html',
  '启动CloudNotes.cmd',
  'README.md',
  '使用说明.txt',
])
if (process.platform === 'win32' && process.arch === 'x64') {
  const file = resolve('.verify', 'node-LICENSE.txt')
  if (!existsSync(file)) {
    mkdirSync('.verify', { recursive: true })
    const result = await fetch(
      'https://raw.githubusercontent.com/nodejs/node/' + process.version + '/LICENSE',
    )
    if (!result.ok) throw Error('Node distribution LICENSE unavailable')
    writeFileSync(file, await result.text())
  }
  copy('启动CloudNotes.cmd')
  pack('Windows-x64免安装版', stage, [...common, '启动CloudNotes.cmd'], {
    'CloudNotes.ico': readFileSync('dist/favicon.ico'),
    'runtime/node.exe': readFileSync(process.execPath),
    'runtime/LICENSE.txt': readFileSync(file),
  })
}
if (existsSync('downloads/CloudNotes.apk')) {
  const filename = 'CloudNotes-V2.5-Android.apk'
  const apk = readFileSync('downloads/CloudNotes.apk')
  writeFileSync(join(output, filename), apk)
  checks.push(createHash('sha256').update(apk).digest('hex') + '  ' + filename)
}
writeFileSync(join(output, 'CloudNotes-V2.5-SHA256.txt'), checks.join('\n') + '\n')
console.log('Output: ' + output)

import { renderIcon, windowsIcon } from './icons.mjs'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
for (const width of [192, 512]) writeFileSync('dist/icon-' + width + '.png', renderIcon(width).asPng())
writeFileSync('dist/touch.png', renderIcon(180, 'ios').asPng())
writeFileSync('dist/maskable.png', renderIcon(512, 'maskable').asPng())
writeFileSync('dist/favicon.ico', windowsIcon())
const files = readdirSync('dist', { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile() && f.name !== 'sw.js')
  .map((f) => (f.parentPath.slice(4) + '/' + f.name).replaceAll('\\', '/'))
let src = readFileSync('service-worker.js', 'utf8')
const sum = createHash('sha256').update(src)
for (const file of files) sum.update(readFileSync('dist' + file))
writeFileSync(
  'dist/sw.js',
  src.replace('SHELL_VERSION', sum.digest('hex').slice(0, 16)).replace('SHELL_FILES', JSON.stringify(files)),
)

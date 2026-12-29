import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
for (const width of [180, 192, 512]) {
  const icon = new Resvg(readFileSync('public/logo.svg'), { fitTo: { mode: 'width', value: width } })
  writeFileSync('dist/' + (width === 180 ? 'touch' : 'icon-' + width) + '.png', icon.render().asPng())
}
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

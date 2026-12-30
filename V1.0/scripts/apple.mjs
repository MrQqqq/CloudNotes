import { readFileSync, writeFileSync, mkdirSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { Resvg } from '@resvg/resvg-js'

const dest = resolve('apple/Generated')
const web = resolve(dest, 'Web')
const icons = resolve(dest, 'Icons')
mkdirSync(icons, { recursive: true })

// An isolated build keeps the web release and the Android asset manifest untouched.
// Classic scripts also work on WebKit versions with custom-scheme module restrictions.
await build({
  configFile: false,
  plugins: [react()],
  build: {
    target: 'safari16',
    modulePreload: false,
    cssCodeSplit: false,
    outDir: web,
    emptyOutDir: true,
    chunkSizeWarningLimit: 1800,
    rollupOptions: { output: { inlineDynamicImports: true, format: 'iife' } },
  },
})
const index = resolve(web, 'index.html')
const html = readFileSync(index, 'utf8')
  .replace(/<link rel="(?:manifest|apple-touch-icon)"[^>]*>/g, '')
  .replaceAll(' crossorigin', '')
  .replace('type="module"', 'defer')
if (!html.includes('<script defer src="/assets/')) throw Error('Unexpected Vite entry point')
writeFileSync(index, html)
unlinkSync(resolve(web, 'manifest.webmanifest'))

const svg = readFileSync('public/logo.svg', 'utf8')
function png(size, mobile = false) {
  const input = mobile
    ? svg.replace(' rx="18"', '')
    : svg.replace('viewBox="0 0 64 64"', 'viewBox="-6 -6 76 76"')
  return new Resvg(input, { fitTo: { mode: 'width', value: size } }).render().asPng()
}
for (const size of [120, 152, 167, 180])
  writeFileSync(resolve(icons, 'Icon' + size + '.png'), png(size, true))
function record(type, bytes) {
  const header = Buffer.alloc(8)
  header.write(type)
  header.writeUInt32BE(bytes.length + 8, 4)
  return Buffer.concat([header, bytes])
}
const layers = [
  ['icp4', 16],
  ['icp5', 32],
  ['icp6', 64],
  ['ic07', 128],
  ['ic08', 256],
  ['ic09', 512],
  ['ic10', 1024],
  ['ic11', 32],
  ['ic12', 64],
  ['ic13', 256],
  ['ic14', 512],
]
writeFileSync(
  resolve(icons, 'CloudNotes.icns'),
  record('icns', Buffer.concat(layers.map(([t, size]) => record(t, png(size))))),
)

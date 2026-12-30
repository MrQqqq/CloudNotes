import { readFileSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'

export const logo = readFileSync(new URL('../public/logo.svg', import.meta.url), 'utf8')

// System-masked icons need opaque corners. Keep extra space around the mark for circular masks.
export function renderIcon(size, format = 'rounded') {
  let svg = logo
  if (format === 'mac') svg = svg.replace('viewBox="0 0 96 96"', 'viewBox="-8 -8 112 112"')
  if (format === 'ios' || format === 'maskable') svg = svg.replace(' rx="23"', '')
  if (format === 'maskable')
    svg = svg.replace('id="mark"', 'id="mark" transform="translate(9 9) scale(.8125)"')
  return new Resvg(svg, { font: { loadSystemFonts: false }, fitTo: { mode: 'width', value: size } }).render()
}

export function windowsIcon() {
  const sizes = [16, 24, 32, 48, 64, 128, 256]
  const header = Buffer.alloc(6 + sizes.length * 16)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  const images = sizes.map((size, i) => {
    const bytes = renderIcon(size).asPng()
    const p = 6 + i * 16
    header[p] = header[p + 1] = size % 256
    header.writeUInt16LE(1, p + 4)
    header.writeUInt16LE(32, p + 6)
    header.writeUInt32LE(bytes.length, p + 8)
    header.writeUInt32LE(offset, p + 12)
    offset += bytes.length
    return bytes
  })
  return Buffer.concat([header, ...images])
}

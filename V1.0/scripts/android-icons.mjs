import { writeFileSync } from 'node:fs'
import { DOMParser } from '@xmldom/xmldom'
import { logo } from './icons.mjs'

// Android launchers crop the outer 18 dp on each side of the 108 dp canvas.
const svg = new DOMParser().parseFromString(logo, 'image/svg+xml')
const paths = Array.from(svg.getElementsByTagName('path'))
const root = new URL('../android/res/drawable/', import.meta.url)
for (const mono of [false, true]) {
  const elements = paths.flatMap((path) => {
    const fill = path.getAttribute('fill')
    if (mono && fill === 'url(#silk)') return []
    const color = mono ? '#FFFFFF' : { 'url(#paper)': '#AAEDF2', 'url(#silk)': '#FFAC48' }[fill] || fill
    if (!/^#[a-f0-9]{6}$/i.test(color)) throw Error('Unknown vector color')
    return [
      '        <path android:fillColor="' + color + '" android:pathData="' + path.getAttribute('d') + '"/>',
    ]
  })
  const body = [
    '<!-- Generated from public/logo.svg by scripts/android-icons.mjs. -->',
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"',
    '    android:width="108dp" android:height="108dp" android:viewportWidth="108" android:viewportHeight="108">',
    '    <group android:translateX="20.4" android:translateY="20.4" android:scaleX="0.7" android:scaleY="0.7">',
    ...elements,
    '    </group>',
    '</vector>',
    '',
  ]
  writeFileSync(new URL(mono ? 'book_mono.xml' : 'book.xml', root), body.join('\n'))
}

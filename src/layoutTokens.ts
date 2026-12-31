export const faces = {
  auto: { label: '默认字体', css: '', word: '' },
  sans: { label: '黑体', css: '"PingFang SC","Microsoft YaHei",sans-serif', word: 'Microsoft YaHei' },
  serif: { label: '宋体', css: '"Songti SC",SimSun,"Noto Serif SC",serif', word: 'SimSun' },
  kai: { label: '楷体', css: '"Kaiti SC",KaiTi,STKaiti,serif', word: 'KaiTi' },
  mono: { label: '等宽', css: 'Consolas,Menlo,monospace', word: 'Consolas' },
}
export type Face = keyof typeof faces
export const sizes = [0, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48]
export const alignments = ['left', 'center', 'right', 'justify'] as const
export type Layout = { align: (typeof alignments)[number]; indent: number; spacing: number }
export const defaultLayout: Layout = { align: 'left', indent: 0, spacing: 0 }
const layoutPattern = /^(left|center|right|justify)-([0-4])-(0|10|12|15|18|20|25|30)$/
export const fontPattern = /^(auto|sans|serif|kai|mono)-(0|12|14|16|18|20|24|28|32|36|48)$/
export const layoutMarker =
  /^<span data-layout="((?:left|center|right|justify)-[0-4]-(?:0|10|12|15|18|20|25|30))"><\/span>/

export function readLayout(value?: string | null): Layout | undefined {
  const m = layoutPattern.exec(value || '')
  return m ? { align: m[1] as Layout['align'], indent: +m[2], spacing: +m[3] } : undefined
}
export function layoutStyle(l: Layout) {
  return (
    'text-align:' +
    l.align +
    ';padding-left:' +
    l.indent * 2 +
    'em;' +
    (l.spacing ? 'line-height:' + l.spacing / 10 + ';' : '')
  )
}
export function readFont(value?: string | null) {
  const m = fontPattern.exec(value || '')
  return m ? { face: m[1] as Face, size: +m[2] } : undefined
}
export function fontStyle(value: string) {
  const font = readFont(value)
  if (!font) return ''
  const css = faces[font.face].css
  return (css ? 'font-family:' + css + ';' : '') + (font.size ? 'font-size:' + font.size + 'px;' : '')
}

export const readingFaces = {
  auto: {
    label: '默认',
    css: 'XYSerif, "Noto Serif CJK SC", "Noto Serif SC", "Songti SC", SimSun, serif',
  },
  serif: {
    label: '宋体',
    css: '"Noto Serif CJK SC", "Noto Serif SC", "Songti SC", STSong, SimSun, serif',
  },
  sans: {
    label: '黑体',
    css: '"Noto Sans CJK SC", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", SimHei, sans-serif',
  },
  kai: {
    label: '楷体',
    css: 'CNKai, "Kaiti SC", STKaiti, KaiTi, "LXGW WenKai", serif',
  },
} as const
export type ReadingFace = keyof typeof readingFaces
export const readingFaceIds = Object.keys(readingFaces) as ReadingFace[]
export function readReadingFace(value?: string | null): ReadingFace {
  return value && value in readingFaces ? (value as ReadingFace) : 'auto'
}
export function readingFaceCss(value?: string | null) {
  return readingFaces[readReadingFace(value)].css
}

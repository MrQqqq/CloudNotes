export const inks = {
  ocean: '#1265ae',
  leaf: '#09785d',
  plum: '#8052ae',
  rose: '#bc374e',
  amber: '#a5550d',
}
export type Ink = keyof typeof inks
export const inkNames = Object.keys(inks).join('|')
const customInk = /^hex-([0-9a-f]{6})$/

export function inkColor(value?: string | null) {
  if (!value) return
  if (Object.hasOwn(inks, value)) return inks[value as Ink]
  const custom = customInk.exec(value)
  return custom ? '#' + custom[1] : undefined
}
export function inkToken(input: string) {
  let hex = input.trim().toLowerCase()
  const short = /^#([0-9a-f]{3})$/.exec(hex)
  if (short) hex = '#' + [...short[1]].map((digit) => digit + digit).join('')
  const named = (Object.entries(inks) as [Ink, string][]).find(([, color]) => color === hex)
  if (named) return named[0]
  const full = /^#([0-9a-f]{6})$/.exec(hex)
  return full ? 'hex-' + full[1] : undefined
}

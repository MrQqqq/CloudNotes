export function encodeMath(tex: string) {
  return tex.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
export function decodeMath(text: string) {
  return text.replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
}
export function mathMarkup(tex: string, display: 'inline' | 'block') {
  return '<span data-math="' + display + '">' + encodeMath(tex) + '</span>'
}

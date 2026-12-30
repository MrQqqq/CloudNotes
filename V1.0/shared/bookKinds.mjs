// The local reader and the optional private library store the same reflowable text.
export const formats = {
  EPUB: ['epub'],
  TXT: ['txt', 'text'],
  MOBI: ['mobi', 'prc'],
  AZW: ['azw'],
  AZW3: ['azw3', 'kf8'],
  PalmDOC: ['pdb'],
  PDF: ['pdf'],
  FB2: ['fb2', 'fb2.zip', 'fbz'],
  HTML: ['html', 'htm', 'xhtml', 'xht'],
  Markdown: ['md', 'markdown', 'mdown'],
  DOCX: ['docx'],
  ODT: ['odt'],
}
export const bookKinds = [...Object.keys(formats), '短篇']

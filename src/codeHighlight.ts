const aliases: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  py: 'python',
  rb: 'ruby',
  sh: 'shell',
  bash: 'shell',
  zsh: 'shell',
  yml: 'yaml',
  md: 'markdown',
  html: 'xml',
  xhtml: 'xml',
  vue: 'xml',
  cs: 'csharp',
  'c++': 'cpp',
}

const keywordSets: Record<string, Set<string>> = {
  javascript: new Set(
    'as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield true false null undefined'.split(
      ' ',
    ),
  ),
  typescript: new Set(
    'as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof interface implements let namespace new of private protected public readonly return set static super switch this throw try type typeof var void while with yield true false null undefined enum declare abstract unknown never any'.split(
      ' ',
    ),
  ),
  python: new Set(
    'and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try while with yield True False None self'.split(
      ' ',
    ),
  ),
  ruby: new Set(
    'BEGIN END alias and begin break case class def defined do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield'.split(
      ' ',
    ),
  ),
  java: new Set(
    'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while true false null'.split(
      ' ',
    ),
  ),
  csharp: new Set(
    'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while var async await get set'.split(
      ' ',
    ),
  ),
  cpp: new Set(
    'alignas alignof asm auto bool break case catch char class const constexpr continue default delete do double else enum explicit export extern false float for friend if inline int long namespace new noexcept nullptr operator private protected public register reinterpret_cast return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile wchar_t while'.split(
      ' ',
    ),
  ),
  sql: new Set(
    'SELECT FROM WHERE AND OR INSERT INTO VALUES UPDATE SET DELETE CREATE ALTER DROP TABLE VIEW INDEX JOIN LEFT RIGHT INNER OUTER ON AS GROUP BY ORDER HAVING LIMIT OFFSET DISTINCT NULL IS NOT LIKE IN EXISTS CASE WHEN THEN ELSE END ASC DESC UNION ALL'.split(
      ' ',
    ),
  ),
  shell: new Set(
    'if then else elif fi for while in do done case esac function select time coproc export local readonly declare unset return exit source true false'.split(
      ' ',
    ),
  ),
  yaml: new Set('true false null yes no on off'.split(' ')),
  markdown: new Set('true false null'.split(' ')),
}

const typeWords = new Set(
  'Array Boolean Date Error Function JSON Map Math Number Object Promise RegExp Set String Symbol WeakMap bigint boolean byte char double float int long short string uint ulong ushort void any unknown never number'.split(
    ' ',
  ),
)

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}

function span(kind: string, value: string) {
  return `<span class="tok-${kind}">${escapeHtml(value)}</span>`
}

function normalized(language: string) {
  const key = language.toLowerCase().replace(/^language-/, '').trim()
  return aliases[key] || key
}

function known(language: string) {
  return Object.hasOwn(keywordSets, language) || ['css', 'json', 'xml', 'plaintext', 'text'].includes(language)
}

export function highlightLanguage(language: string) {
  const value = normalized(language)
  return known(value) ? value : ''
}

export function highlightCode(source: string, language = '') {
  const lang = normalized(language)
  if (!known(lang) || lang === 'plaintext' || lang === 'text') return escapeHtml(source)
  const keywords = keywordSets[lang] || new Set<string>()
  const out: string[] = []
  let i = 0
  let expectFunction = false
  const add = (kind: string, value: string) => out.push(span(kind, value))
  while (i < source.length) {
    const rest = source.slice(i)
    const line = lang === 'python' || lang === 'ruby' || lang === 'shell' || lang === 'yaml' || lang === 'markdown'
    const commentStart = line ? rest.search(/#/) : lang === 'sql' ? rest.search(/--/) : rest.search(/\/\//)
    const blockStart = rest.indexOf('/*')
    if (blockStart === 0 && ['javascript', 'typescript', 'java', 'csharp', 'cpp', 'css', 'sql'].includes(lang)) {
      const end = source.indexOf('*/', i + 2)
      const value = source.slice(i, end < 0 ? source.length : end + 2)
      add('comment', value)
      i += value.length
      continue
    }
    if (commentStart === 0) {
      const end = source.indexOf('\n', i)
      const value = source.slice(i, end < 0 ? source.length : end)
      add('comment', value)
      i += value.length
      continue
    }
    const first = source[i]
    if (first === '"' || first === "'" || (first === '`' && ['javascript', 'typescript'].includes(lang))) {
      let end = i + 1
      while (end < source.length) {
        if (source[end] === '\\') {
          end += 2
          continue
        }
        if (source[end] === first) {
          end++
          break
        }
        end++
      }
      add('string', source.slice(i, end))
      i = end
      continue
    }
    if (first === '<' && lang === 'xml') {
      const end = source.indexOf('>', i + 1)
      const value = source.slice(i, end < 0 ? source.length : end + 1)
      add('tag', value)
      i += value.length
      continue
    }
    const number = /^(?:0x[\da-f]+|\d+(?:\.\d+)?(?:e[+-]?\d+)?)/i.exec(rest)
    if (number) {
      add('number', number[0])
      i += number[0].length
      continue
    }
    const word = /^[A-Za-z_$][\w$-]*/.exec(rest)
    if (word) {
      const value = word[0]
      const next = source.slice(i + value.length).match(/^\s*\(/)
      if (keywords.has(value) || (lang === 'sql' && keywords.has(value.toUpperCase()))) add('keyword', value)
      else if (typeWords.has(value)) add('type', value)
      else if (next) {
        add('function', value)
        expectFunction = false
      } else if (expectFunction) add('function', value)
      else out.push(escapeHtml(value))
      i += value.length
      continue
    }
    if (/^[=+*/%!?<>:&|^-]/.test(first)) add('operator', first)
    else out.push(escapeHtml(first))
    expectFunction = first === ':'
    i++
  }
  return out.join('')
}

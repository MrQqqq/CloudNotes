import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { marked } from 'marked'

// Only these files are part of the public manual. Ignore unrelated working notes.
const names = [
  'README', '01-personal', '02-team', '03-data', '04-troubleshooting',
  '05-deployment', '06-architecture', '07-api', '08-development', '09-roadmap',
]
const labels = [
  '概览与安装', '个人使用手册', '协作与团队计划', '数据、备份与恢复', '故障排查',
  '部署与运维', '架构与同步机制', '接口参考', '开发、测试与发布', '后续优化路线图',
]
const filename = 'CloudNotes手册.html'
const read = (path) => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const id = (i) => 'ch-' + String(i).padStart(2, '0')

export function manualFiles() {
  const files = {}
  const chapters = names.map((name, i) => {
    const path = 'docs/' + name + '.md'
    const source = read(path)
    files[path] = Buffer.from(source)
    let section = 0
    const html = marked.parse(source, { async: false })
      .replace(/href="([^"]+)"/g, (attr, link) => {
        if (/^https?:\/\//.test(link)) return attr
        const index = names.findIndex((n) => n + '.md' === link)
        if (index === -1) throw Error('Unknown manual link in ' + path + ' → ' + link)
        return 'href="#' + id(index) + '"'
      })
      .replace(/<(h[23])>/g, (_, tag) => '<' + tag + ' id="' + id(i) + '-' + (++section) + '">')
      .replaceAll('<table>', '<div class="table-scroll" tabindex="0"><table>')
      .replaceAll('</table>', '</table></div>')
    if (!section || !html.startsWith('<h1>')) throw Error('Missing headings in ' + path)
    return '<article id="' + id(i) + '"><div class="kicker">CLOUDNOTES &nbsp; / &nbsp; ' +
      (i ? '第 ' + i + ' 章' : '使用与维护手册') + '</div>' + html + '</article>'
  })
  const nav = labels.map((label, i) => '<a href="#' + id(i) + '"><span>' +
    String(i).padStart(2, '0') + '</span>' + label + '</a>').join('\n')
  const logo = 'data:image/svg+xml;base64,' + Buffer.from(read('public/logo.svg')).toString('base64')
  const version = JSON.parse(read('package.json')).version
  files[filename] = Buffer.from(
    read('scripts/manual.html')
      .replaceAll('@@VERSION@@', version)
      .replaceAll('@@LOGO@@', logo)
      .replace('@@NAV@@', () => nav)
      .replace('@@CONTENT@@', () => chapters.join('\n')),
  )
  return files
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const out = resolve(process.env.XY_OUTPUT || '../output')
  const manual = manualFiles()
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, filename), manual[filename])
  console.log(join(out, filename))
}

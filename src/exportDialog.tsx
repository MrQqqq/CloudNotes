import { useState } from 'react'
import {
  Check,
  Download,
  FileText,
  FileType,
  BookOpen,
  FileCode2,
  FileSpreadsheet,
  File,
  FilePenLine,
  LoaderCircle,
} from 'lucide-react'
import { Modal } from './ui'
import { visibleTitle, type Item } from './data'
import { download } from './files'
import { saveToPhone, native } from './native'
import type { Format } from './exportFile'
import fontLicense from '@fontsource/noto-sans-sc/LICENSE?raw'

const options = [
  ['docx', 'Word', '可编辑的图文与表格', FileText, '#205bb2'],
  ['pdf', 'PDF', 'A4 分页，可搜索文字', FileType, '#b33446'],
  ['md', 'Markdown', '将普通文档转换为 MD 文件，图片随包导出', FilePenLine, '#315379'],
  ['html', 'HTML', '内嵌图片，离线网页', FileCode2, '#a8540f'],
  ['epub', 'EPUB', '带章节目录的电子书', BookOpen, '#7653aa'],
  ['txt', 'TXT', '纯文字，保留清单状态', File, '#4b6772'],
  ['xlsx', 'Excel', '只提取表格，每张表单独一页', FileSpreadsheet, '#047554'],
] as const

export function ExportDialog({ item, close }: { item: Item; close: () => void }) {
  const [format, choose] = useState<Format>('docx')
  const [name, rename] = useState(() => visibleTitle(item).slice(0, 100))
  const [title, include] = useState(true),
    [mdTitle, includeMd] = useState(false)
  const [busy, B] = useState(false),
    [error, E] = useState('')
  async function save() {
    if (!name.trim() || busy) return
    B(true)
    E('')
    try {
      const { exportFile } = await import('./exportFile')
      const file = await exportFile(item, format, name, format === 'md' ? mdTitle : title)
      if (native) await saveToPhone(file.name, file.data, file.type)
      else download(file.name, file.data, file.type)
      close()
    } catch (e) {
      E(e instanceof Error ? e.message : '导出失败，请换一种格式再试')
    } finally {
      B(false)
    }
  }
  return (
    <Modal
      title="导出文档"
      className="document-export"
      onClose={() => {
        if (!busy) close()
      }}
    >
      <div className="stack">
        <label>
          文件名
          <input value={name} maxLength={100} onChange={(e) => rename(e.target.value)} disabled={busy} />
        </label>
        <div className="export-formats" role="group" aria-label="文件格式">
          {options.map(([key, text, hint, Icon, color]) => (
            <button
              key={key}
              aria-pressed={format === key}
              disabled={busy}
              onClick={() => {
                choose(key)
                E('')
              }}
            >
              <span className="format-symbol" style={{ color }}>
                <Icon />
              </span>
              <span>
                <strong>{text}</strong>
                <small>{hint}</small>
              </span>
              {format === key && <Check className="format-check" />}
            </button>
          ))}
        </div>
        {format !== 'xlsx' && !!item.title.trim() && (
          <label className="check">
            <input
              type="checkbox"
              disabled={busy}
              checked={format === 'md' ? mdTitle : title}
              onChange={(e) => (format === 'md' ? includeMd : include)(e.target.checked)}
            />
            在正文开头加入文档标题
          </label>
        )}
        <small>
          在本机生成文件。
          {format === 'xlsx' ? '单元格按文本导出，保留前导零。' : '不包含评论、成员信息和历史版本。'}
        </small>
        {format === 'pdf' && (
          <details className="font-license">
            <summary>内嵌字体 · Noto Sans SC 使用许可</summary>
            <pre>{fontLicense}</pre>
          </details>
        )}
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        <div className="action-row">
          <button className="soft" onClick={close} disabled={busy}>
            取消
          </button>
          <button className="primary" disabled={!name.trim() || busy} onClick={save}>
            {busy ? <LoaderCircle className="spin" /> : <Download />}
            {busy ? '正在生成…' : '导出 ' + (format === 'md' ? 'Markdown' : format.toUpperCase())}
          </button>
        </div>
      </div>
    </Modal>
  )
}

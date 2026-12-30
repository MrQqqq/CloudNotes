import { memo, useEffect, useState, useRef, type ReactNode, type FormEvent, type Ref } from 'react'
import {
  ArrowUpRight,
  X,
  Check,
  LoaderCircle,
  CloudOff,
  CloudCheck,
  HardDrive,
  CloudAlert,
  FileText,
  FileCode2,
  CalendarDays,
  AlarmClock,
  ChevronRight,
  Trash2,
  NotebookPen,
} from 'lucide-react'
import { marked } from 'marked'
import { overdue } from './calendar'
import DOMPurify from 'dompurify'
import {
  type Item,
  type Task,
  type Entry,
  plain,
  relative,
  iso,
  visibleTitle,
  current,
  notify,
  when,
  pending,
  shift,
  sync,
  useWorkspace,
} from './data'
export type EditTask = (item: Item, t: Task, fresh?: boolean, proposedBody?: string) => void
export type ViewDoc = (id: string, task?: string) => void
export const errorMsg = (e: unknown) => notify(e instanceof Error ? e.message : '操作未完成')
// Both editors keep single-line title data. A grid mirror wraps long titles even in older WebKit.
export function DocumentTitle({
  value,
  change,
  label,
  ref,
}: {
  value: string
  change: (title: string) => void
  label: string
  ref?: Ref<HTMLTextAreaElement>
}) {
  return (
    <div className="document-title">
      <span aria-hidden="true">{value + '\u200b'}</span>
      <textarea
        ref={ref}
        rows={1}
        aria-label={label}
        value={value}
        placeholder="添加标题"
        maxLength={600}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.preventDefault()
        }}
        onChange={(e) => change(e.target.value.replace(/[\r\n]+/g, ' '))}
      />
    </div>
  )
}
export function Modal({
  children,
  title,
  onClose,
  wide = false,
  className = '',
}: {
  children: ReactNode
  title: string
  onClose: () => void
  wide?: boolean
  className?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dlg = ref.current!
    dlg.showModal()
    dlg.querySelector<HTMLElement>('[data-initial-focus]')?.focus({ preventScroll: true })
    return () => dlg.close()
  }, [])
  return (
    <dialog
      className={wide ? 'wide ' + className : className}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      aria-label={title}
    >
      <div className="modal-inner">
        <div className="modal-head">
          <h2>{title}</h2>
          <button className="icon" onClick={onClose} aria-label="关闭">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Submit({
  action,
  label,
  children,
  className = 'primary',
  actions,
  disabled = false,
}: {
  disabled?: boolean
  actions?: ReactNode
  action: () => Promise<unknown>
  label: string
  children?: ReactNode
  className?: string
}) {
  const [busy, set] = useState(false),
    [error, msg] = useState('')
  async function run(e: FormEvent) {
    e.preventDefault()
    if (busy || disabled) return
    set(true)
    msg('')
    try {
      await action()
    } catch (e) {
      msg((e as Error).message)
    } finally {
      set(false)
    }
  }
  const submit = (
    <button disabled={busy || disabled} className={className} type="submit">
      {busy && <LoaderCircle className="spin" />}
      {label}
    </button>
  )
  return (
    <form onSubmit={run} className="stack">
      {children}
      {error && (
        <div role="alert" className="error">
          {error}
        </div>
      )}
      {actions ? (
        <div className="action-row form-actions">
          {actions}
          {submit}
        </div>
      ) : (
        submit
      )}
    </form>
  )
}
export function Toast() {
  const [text, set] = useState('')
  useEffect(() => {
    let wait = 0
    const show = (e: Event) => {
      clearTimeout(wait)
      set((e as CustomEvent).detail)
      wait = window.setTimeout(() => set(''), 4400)
    }
    window.addEventListener('message-xy', show)
    return () => {
      clearTimeout(wait)
      window.removeEventListener('message-xy', show)
    }
  }, [])
  return text ? (
    <div role="status" className="toast">
      {text}
    </div>
  ) : null
}
export function SyncStatus({ login }: { login: () => void }) {
  const s = useWorkspace()
  const count = pending().length
  const [Icon, label] = s.storageError
    ? [CloudAlert, '保存失败']
    : s.saving
      ? [LoaderCircle, '保存中']
      : s.expired
        ? [CloudAlert, '重新登录']
        : !s.account
          ? [HardDrive, '已存本机']
          : s.offline
            ? [CloudOff, '等待联网']
            : s.error
              ? [CloudAlert, '同步失败']
              : count
                ? [LoaderCircle, '待同步 ' + count]
                : s.last
                  ? [CloudCheck, '已同步']
                  : [LoaderCircle, '正在同步']
  return (
    <button
      aria-label={label}
      className={'sync ' + (s.storageError || s.expired || s.offline || s.error ? 'warning' : '')}
      title={
        s.error || (!s.account ? '本机保存，登录后可跨端同步' : s.last ? '最近同步 ' + when(s.last) : label)
      }
      onClick={async () => {
        if (!s.account || s.expired) return login()
        await sync()
        notify(
          current().error ||
            (current().offline
              ? '等待联网后同步'
              : current().last
                ? '最近同步 ' + when(current().last)
                : '正在同步'),
        )
      }}
    >
      <Icon className={Icon === LoaderCircle ? 'spin' : ''} />
      <span>{label}</span>
    </button>
  )
}
export const Preview = memo(function Preview({ body, assets }: { body: string; assets: Item['assets'] }) {
  const html = marked.parse(body, { async: false, gfm: true, breaks: true })
  const fragment = DOMPurify.sanitize(html, {
    RETURN_DOM_FRAGMENT: true,
    ALLOWED_TAGS: [
      'p',
      'br',
      'hr',
      'pre',
      'code',
      'em',
      'strong',
      'del',
      'blockquote',
      'a',
      'img',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'ol',
      'ul',
      'li',
      'input',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ],
    ALLOWED_ATTR: ['href', 'src', 'title', 'alt', 'type', 'checked', 'disabled', 'start', 'align'],
    ALLOW_DATA_ATTR: false,
  })!
  fragment.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || ''
    if (src.startsWith('assets/') && Object.hasOwn(assets, src.slice(7))) img.src = assets[src.slice(7)]
    else img.replaceWith(document.createTextNode('[外部图片 · ' + (img.alt || '未加载') + ']'))
  })
  fragment.querySelectorAll('input').forEach((el) => {
    if (el.type !== 'checkbox') el.remove()
    else el.disabled = true
  })
  fragment.querySelectorAll('a').forEach((a) => {
    if (!/^(https?:\/\/|mailto:)/i.test(a.getAttribute('href') || '')) {
      a.removeAttribute('href')
      return
    }
    a.rel = 'noopener noreferrer'
    a.target = '_blank'
  })
  const box = document.createElement('div')
  box.appendChild(fragment)
  return <div className="prose preview" dangerouslySetInnerHTML={{ __html: box.innerHTML }} />
})
export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <span
        className={'art ' + (title.includes('计划') ? 'art-3' : title.includes('文档') ? 'art-5' : 'art-4')}
        aria-hidden="true"
      />
      <b>{title}</b>
      {hint && <p>{hint}</p>}
      {children}
    </div>
  )
}
export function DocRow({
  entry,
  open,
  query = '',
  onRestore,
}: {
  entry: Entry
  open: ViewDoc
  query?: string
  onRestore?: () => void
}) {
  const d = entry.item
  const text = plain(d.body)
    .replace(/^\|[ \t:|-]+\|$/gm, ' ')
    .replace(/[\s|]+/g, ' ')
    .trim()
  const index = text.toLowerCase().indexOf(query.toLowerCase())
  const desc =
    text === visibleTitle(d)
      ? d.kind === 'memo'
        ? '收件箱 · 备忘录'
        : '我的文档'
      : (index > 16 ? '…' : '') + text.slice(Math.max(0, index - 16), Math.max(60, index + 50))
  const Icon = d.deleted ? Trash2 : d.kind === 'memo' ? NotebookPen : d.mode === 'md' ? FileCode2 : FileText
  const photo = Object.entries(d.assets).find(([file]) => d.body.includes('assets/' + file))?.[1]
  const label = d.kind === 'memo' ? '备忘录' : d.mode === 'md' ? 'Markdown' : '普通文档'
  return (
    <div className="doc-row">
      <button onClick={() => open(d.id)} className="doc-open">
        <div className={'doc-icon ' + (d.kind === 'memo' ? 'memo' : d.mode === 'md' ? 'md' : '')}>
          <Icon />
        </div>
        <div className="grow">
          <strong>{visibleTitle(d)}</strong>
          <small>{desc || d.tags.map((t) => '#' + t).join(' ') || '暂无正文'}</small>
          <div className="doc-chips">
            <span>{label}</span>
            {d.tags.slice(0, 2).map((t) => (
              <span key={t}>#{t}</span>
            ))}
          </div>
        </div>
        {photo && <img className="doc-thumb" loading="lazy" src={photo} alt="" />}
        <div className="doc-date">
          {relative(d.time)}
          {entry.device && <small>{entry.device}</small>}
        </div>
      </button>
      {onRestore && (
        <button onClick={onRestore} className="soft">
          恢复
        </button>
      )}
    </div>
  )
}
export function TaskRow({
  item,
  t,
  edit,
  open,
  toggle,
  showDate = false,
}: {
  item: Item
  t: Task
  edit: EditTask
  open: ViewDoc
  toggle: () => void
  showDate?: boolean
}) {
  const today = iso()
  const label = (day: string) => (day.slice(0, 4) === today.slice(0, 4) ? day.slice(5) : day)
  return (
    <div className={'task-row ' + (t.done ? 'done' : '')}>
      <button
        role="checkbox"
        aria-label={'完成 ' + t.text}
        aria-checked={t.done}
        className="tick"
        onClick={toggle}
      >
        <span>{t.done && <Check size={13} />}</span>
      </button>
      <div className="grow">
        <button className="task-text" onClick={() => edit(item, t)}>
          {t.text}
        </button>
        <div className="meta">
          {t.detached ? <span className="warning">待重新关联</span> : null}
          {item.kind !== 'task' && (
            <button onClick={() => open(item.id, t.id)} className="source">
              <ArrowUpRight />
              {visibleTitle(item)}
            </button>
          )}
          {overdue(t, today) && <span className="warning">已逾期</span>}
          {showDate && t.date && (
            <span>
              <CalendarDays />
              {t.due && t.date !== t.due
                ? t.date.slice(0, 4) !== t.due.slice(0, 4)
                  ? t.date + ' 至 ' + t.due
                  : label(t.date) + ' 至 ' + label(t.due)
                : label(t.date)}
            </span>
          )}
          {t.due && (!showDate || !t.date) && (
            <span className={!t.done && t.due < today ? 'warning' : ''}>{label(t.due)} 截止</span>
          )}
          {t.at > 0 && (
            <span>
              <AlarmClock />
              {when(t.at)}
            </span>
          )}
        </div>
      </div>
      <button className="icon subtle" onClick={() => edit(item, t)} aria-label="任务详情">
        <ChevronRight />
      </button>
    </div>
  )
}
export function DateStrip({
  date,
  change,
  marked,
}: {
  date: string
  change: (d: string) => void
  marked?: Set<string>
}) {
  const start = shift(date, -((new Date(date + 'T12:00:00').getDay() + 6) % 7))
  return (
    <div className="dates">
      {Array.from('一二三四五六日', (label, i) => {
        const day = shift(start, i)
        return (
          <button
            key={day}
            aria-pressed={day === date}
            aria-current={iso() === day ? 'date' : undefined}
            aria-label={day + ' 星期' + label + (marked?.has(day) ? ' · 有未完成计划' : '')}
            className={(iso() === day ? 'today' : '') + (marked?.has(day) ? ' has-event' : '')}
            title={day + (marked?.has(day) ? ' · 有未完成计划' : '')}
            onClick={() => change(day)}
          >
            <small>{label}</small>
            <span>{Number(day.slice(-2))}</span>
          </button>
        )
      })}
    </div>
  )
}

import {
  memo,
  useEffect,
  useLayoutEffect,
  useState,
  useRef,
  type ReactNode,
  type FormEvent,
  type Ref,
  type ClipboardEvent,
  type KeyboardEvent,
  type MouseEvent,
  type RefObject,
} from 'react'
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
import { documentBody } from './document'
import { editSpan, livePreviewLine, sourceLines } from './writing'
import { paintMath } from './formula'
import { overdue } from './calendar'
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
  down,
}: {
  value: string
  change: (title: string) => void
  label: string
  ref?: Ref<HTMLTextAreaElement>
  down?: () => void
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
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            e.preventDefault()
            down?.()
          }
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
  const box = documentBody(body, assets)
  box.querySelectorAll<HTMLElement>('[data-math]').forEach((el) => {
    paintMath(el, el.textContent || '', el.dataset.math === 'block')
  })
  return <div className="prose preview" dangerouslySetInnerHTML={{ __html: box.innerHTML }} />
})

// One source editor. Lines outside the caret render in place; click a rendered line to see its source again.
function LiveLines({
  body,
  lines,
  assets,
  onGap,
  onBlock,
}: {
  body: string
  lines: { start: number; end: number }[]
  assets: Item['assets']
  onGap: (cursor: number) => void
  onBlock: (event: MouseEvent<HTMLElement>, source: string, origin: number) => void
}) {
  const nodes: ReactNode[] = []
  let chunk: { start: number; end: number }[] = []
  const flush = () => {
    if (!chunk.length) return
    const origin = chunk[0].start
    const source = chunk.map((line) => body.slice(line.start, line.end)).join('\n')
    nodes.push(
      <div
        key={origin}
        className="live-doc"
        onMouseDown={(event) => {
          if (event.button !== 0) return
          event.preventDefault()
          onBlock(event, source, origin)
        }}
      >
        <Preview body={source} assets={assets} />
      </div>,
    )
    chunk = []
  }
  for (const line of lines) {
    if (line.start === line.end) {
      flush()
      nodes.push(
        <div
          key={'gap-' + line.start}
          className="live-break"
          onMouseDown={(event) => {
            if (event.button !== 0) return
            event.preventDefault()
            onGap(line.start)
          }}
        />,
      )
    } else chunk.push(line)
  }
  flush()
  return <>{nodes}</>
}
export function MarkdownField({
  body,
  assets,
  field,
  live = true,
  className = '',
  title,
  onTitle,
  onChange,
  onBlur,
  onPaste,
  onScroll,
  onSelect,
  placeholder,
  label,
  maxLength,
  base,
  place,
}: {
  body: string
  assets: Item['assets']
  field: RefObject<HTMLTextAreaElement | null>
  live?: boolean
  className?: string
  title?: string
  onTitle?: (title: string) => void
  label: string
  placeholder?: string
  maxLength?: number
  onChange: (value: string, cursor: number) => void
  onBlur?: () => void
  onPaste?: (event: ClipboardEvent<HTMLTextAreaElement>) => void
  onScroll?: () => void
  onSelect?: (cursor: number) => void
  base?: RefObject<number>
  place?: RefObject<((start: number, end?: number) => void) | null>
}) {
  const [sel, setSel] = useState({ start: body.length, end: body.length })
  const [reveal, setReveal] = useState(false)
  const [draft, setDraft] = useState<string | null>(null)
  const pending = useRef<{ start: number; end: number } | null>(null)
  const keepSource = useRef(false)
  const composing = useRef(false)
  const bodyRef = useRef(body)
  const spanRef = useRef({ start: 0, end: body.length })
  const anchorRef = useRef(body.length)
  bodyRef.current = body
  const from = Math.max(0, Math.min(sel.start, body.length))
  const to = Math.max(0, Math.min(sel.end, body.length))
  const span = live ? editSpan(body, from, to) : { start: 0, end: body.length }
  spanRef.current = span
  if (base) base.current = live ? span.start : 0
  const shown = body.slice(span.start, span.end)
  const fancy = live && !reveal && livePreviewLine(shown)
  const lines = live ? sourceLines(body) : []
  const beforeLines = lines.filter((line) => line.start < span.start)
  const afterLines = lines.filter((line) => line.start > span.end)
  const limit = maxLength == null ? undefined : Math.max(0, maxLength - (body.length - shown.length))
  const putSel = (start: number, end: number) => {
    setSel((cur) => (cur.start === start && cur.end === end ? cur : { start, end }))
  }
  const showSource = (cursor: number, end = cursor) => {
    const next = editSpan(bodyRef.current, cursor, end).start
    keepSource.current = next !== spanRef.current.start
    pending.current = { start: cursor, end }
    anchorRef.current = cursor
    putSel(cursor, end)
    setReveal(true)
  }
  const commit = (value: string, localStart: number, localEnd: number) => {
    const { start, end } = spanRef.current
    const next = bodyRef.current.slice(0, start) + value + bodyRef.current.slice(end)
    const cursor = start + localStart
    const cursorEnd = start + localEnd
    pending.current = { start: cursor, end: cursorEnd }
    anchorRef.current = cursor
    putSel(cursor, cursorEnd)
    onChange(next, cursor)
  }
  useEffect(() => {
    if (!place) return
    place.current = (start: number, end = start) => {
      if (!live) {
        const input = field.current
        if (!input) return
        input.focus()
        input.setSelectionRange(start, end)
        return
      }
      showSource(start, end)
    }
    return () => {
      if (place) place.current = null
    }
  }, [live, field, place])
  useLayoutEffect(() => {
    if (!live) return
    if (keepSource.current) {
      keepSource.current = false
      setReveal(true)
    } else setReveal(false)
  }, [live, span.start])
  useLayoutEffect(() => {
    const input = field.current
    if (!input || !live || composing.current) return
    const mark = pending.current
    if (!mark) return
    pending.current = null
    input.focus()
    const origin = span.start
    const a = mark.start - origin
    const b = mark.end - origin
    input.setSelectionRange(Math.min(a, b), Math.max(a, b), a > b ? 'backward' : 'forward')
  })
  const onDraftKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (composing.current || event.nativeEvent.isComposing || event.key === 'Process') return
    const input = event.currentTarget
    const localStart = input.selectionStart
    const localEnd = input.selectionEnd
    if (localStart !== localEnd) return
    const source = bodyRef.current
    const { start, end } = spanRef.current
    const rows = sourceLines(source)
    const index = rows.findIndex((line) => line.start === start)
    const atFirst = !input.value.slice(0, localStart).includes('\n')
    const atLast = !input.value.slice(localEnd).includes('\n')
    const jump = (next: number) => {
      event.preventDefault()
      const anchor = event.shiftKey ? anchorRef.current : next
      if (!event.shiftKey) anchorRef.current = next
      pending.current = { start: anchor, end: next }
      putSel(anchor, next)
    }
    if (event.key === 'ArrowUp' && atFirst && index > 0) {
      const prev = rows[index - 1]
      jump(prev.start + Math.min(localStart, prev.end - prev.start))
    } else if (event.key === 'ArrowDown' && atLast && index >= 0 && index < rows.length - 1) {
      const next = rows[index + 1]
      const column = localStart - (input.value.lastIndexOf('\n') + 1)
      jump(next.start + Math.min(Math.max(column, 0), next.end - next.start))
    } else if (event.key === 'ArrowLeft' && atFirst && localStart === 0 && index > 0) jump(rows[index - 1].end)
    else if (event.key === 'ArrowRight' && atLast && localEnd === input.value.length && index >= 0 && index < rows.length - 1)
      jump(rows[index + 1].start)
    else if (event.key === 'Backspace' && atFirst && localStart === 0 && start > 0) {
      event.preventDefault()
      const next = source.slice(0, start - 1) + source.slice(start)
      pending.current = { start: start - 1, end: start - 1 }
      anchorRef.current = start - 1
      putSel(start - 1, start - 1)
      onChange(next, start - 1)
    } else if ((event.key === 'Delete' || event.key === 'Del') && atLast && localEnd === input.value.length && end < source.length) {
      event.preventDefault()
      const cursor = start + localEnd
      const next = source.slice(0, end) + source.slice(end + 1)
      pending.current = { start: cursor, end: cursor }
      anchorRef.current = cursor
      putSel(cursor, cursor)
      onChange(next, cursor)
    }
  }
  const openRendered = (event: MouseEvent<HTMLElement>, source: string, origin: number) => {
    const root = event.currentTarget
    const hit = (event.target as HTMLElement).closest('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,hr')
    if (!hit || !root.contains(hit)) return
    const blocks = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,hr')]
    const index = blocks.indexOf(hit)
    let seen = 0
    let offset = 0
    for (const line of source.split('\n')) {
      if (line.trim()) {
        if (seen === index) {
          const rect = hit.getBoundingClientRect()
          const ratio = rect.width > 0 ? (event.clientX - rect.left) / rect.width : 1
          const column = Math.max(0, Math.min(line.length, Math.round(ratio * line.length)))
          showSource(origin + offset + column)
          return
        }
        seen++
      }
      offset += line.length + 1
    }
  }
  return (
    <div className="markdown-stage live-sheet">
      {onTitle && (
        <DocumentTitle
          label="文档标题"
          value={title || ''}
          change={onTitle}
          down={() => field.current?.focus()}
        />
      )}
      {!live ? (
        <textarea
          ref={field}
          aria-label={label}
          className={className}
          value={body}
          spellCheck={false}
          placeholder={placeholder}
          maxLength={maxLength}
          onScroll={onScroll}
          onSelect={(event) => onSelect?.(event.currentTarget.selectionStart)}
          onChange={(event) => onChange(event.target.value, event.target.selectionStart)}
          onBlur={onBlur}
          onPaste={onPaste}
        />
      ) : (
        <>
          <LiveLines body={body} lines={beforeLines} assets={assets} onGap={showSource} onBlock={openRendered} />
          <div className={fancy ? 'live-row is-view' : 'live-row'}>
            {fancy && (
              <div className="live-row-view">
                <Preview body={shown} assets={assets} />
              </div>
            )}
            <textarea
              ref={field}
              aria-label={label}
              className={className + ' live-draft'}
              value={draft ?? shown}
              style={fancy ? undefined : { height: `calc(${Math.max(1, (draft ?? shown).split('\n').length)} * 1.85em)` }}
              spellCheck={false}
              placeholder={body ? undefined : placeholder}
              maxLength={limit}
              onScroll={onScroll}
              onBlur={onBlur}
              onPaste={onPaste}
              onKeyDown={onDraftKey}
              onMouseDown={() => {
                if (fancy) setReveal(true)
              }}
              onCompositionStart={() => {
                composing.current = true
                setDraft(field.current?.value ?? shown)
              }}
              onCompositionEnd={(event) => {
                composing.current = false
                setDraft(null)
                commit(event.currentTarget.value, event.currentTarget.selectionStart, event.currentTarget.selectionEnd)
              }}
              onSelect={(event) => {
                if (composing.current) return
                const start = span.start + event.currentTarget.selectionStart
                const end = span.start + event.currentTarget.selectionEnd
                if (event.currentTarget.selectionStart === event.currentTarget.selectionEnd) anchorRef.current = start
                putSel(start, end)
                onSelect?.(start)
              }}
              onChange={(event) => {
                if (composing.current) {
                  setDraft(event.target.value)
                  return
                }
                setDraft(null)
                commit(event.target.value, event.target.selectionStart, event.target.selectionEnd)
              }}
            />
          </div>
          <LiveLines body={body} lines={afterLines} assets={assets} onGap={showSource} onBlock={openRendered} />
        </>
      )}
    </div>
  )
}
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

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
  CalendarDays,
  AlarmClock,
  ChevronRight,
  Trash2,
  NotebookPen,
} from 'lucide-react'
import { documentBody } from './document'
import { openBody } from './richOpen'

import { overdue } from './calendar'
import { repeatLabel } from './planRecurrence'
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
  localDB,
} from './data'
import { backup } from './files'
import { roomDrafts } from './teamClient'
import { serviceHost } from './native'
export type EditTask = (item: Item, t: Task, fresh?: boolean, proposedBody?: string) => void
export type ViewDoc = (id: string, task?: string) => void
export const errorMsg = (e: unknown) => notify(e instanceof Error ? e.message : '操作未完成')
// Personal and team documents keep single-line title data. A grid mirror wraps long titles even in older WebKit.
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
export function SyncStatus({ login, open }: { login: () => void; open?: (id: string) => void }) {
  const s = useWorkspace()
  const count = pending().length
  const [panel, show] = useState(false)
  const [draft, setDraft] = useState('')
  const [teamDrafts, setTeamDrafts] = useState<{ key: string; title: string; body: string }[]>([])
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
  useEffect(() => {
    if (!panel) return
    let live = true
    void localDB
      .then((db) => db.get('meta', s.space + ':capture'))
      .then((v) => {
        if (live) setDraft(typeof v?.text === 'string' ? v.text.trim() : '')
      })
      .catch(() => {
        if (live) setDraft('')
      })
    if (s.account)
      void roomDrafts(s.account.id)
        .then((rows) => {
          if (live)
            setTeamDrafts(
              rows.map((row) => ({
                key: row.key,
                title: row.draft?.title || '未命名协作草稿',
                body: row.draft?.body || '',
              })),
            )
        })
        .catch(() => {
          if (live) setTeamDrafts([])
        })
    else setTeamDrafts([])
    return () => {
      live = false
    }
  }, [panel, s.space, s.account])
  const waiting = pending()
  const copies = Object.values(s.entries).filter((e) => visibleTitle(e.item).startsWith('[冲突副本]'))
  return (
    <>
      <button
        aria-label={label + '，打开同步详情'}
        className={'sync ' + (s.storageError || s.expired || s.offline || s.error ? 'warning' : '')}
        title={s.error || (!s.account ? '本机保存，登录后可跨端同步' : s.last ? '最近同步 ' + when(s.last) : label)}
        onClick={() => show(true)}
      >
        <Icon className={Icon === LoaderCircle ? 'spin' : ''} />
        <span>{label}</span>
      </button>
      {panel && (
        <Modal title="同步详情" onClose={() => show(false)}>
          <div className="stack">
            <p>
              {s.account
                ? (serviceHost || '当前服务') + ' · ' + s.account.email
                : '当前是本机空间，登录后可跨端同步。'}
            </p>
            <p className="hint">
              {s.last ? '最近同步 ' + when(s.last) : '还没有成功同步记录。'}
              {s.error ? ' ' + s.error : ''}
              {s.offline ? ' 当前等待联网。' : ''}
              {s.storageError ? ' 本机写入失败，请先复制仍看得到的文字。' : ''}
            </p>
            {waiting.length ? (
              <div className="stack">
                <b>未上传文档</b>
                {waiting.map((entry) => (
                  <button
                    key={entry.item.id}
                    className="list-action"
                    onClick={() => {
                      show(false)
                      open?.(entry.item.id)
                    }}
                  >
                    <span className="grow">{visibleTitle(entry.item)}</span>
                    <ChevronRight />
                  </button>
                ))}
              </div>
            ) : (
              <p className="hint">没有待上传的个人修改。</p>
            )}
            {draft ? (
              <div className="stack">
                <b>首页未提交速记</b>
                <p>{draft.slice(0, 180)}</p>
                <button
                  className="soft"
                  onClick={() => {
                    void navigator.clipboard?.writeText(draft).then(
                      () => notify('已复制首页草稿'),
                      () => notify('无法复制，请手动选择文字'),
                    )
                  }}
                >
                  复制草稿
                </button>
              </div>
            ) : null}
            {copies.length ? (
              <div className="stack">
                <b>冲突副本</b>
                {copies.map((entry) => (
                  <button
                    key={entry.item.id}
                    className="list-action"
                    onClick={() => {
                      show(false)
                      open?.(entry.item.id)
                    }}
                  >
                    <span className="grow">{visibleTitle(entry.item)}</span>
                    <ChevronRight />
                  </button>
                ))}
              </div>
            ) : null}
            {teamDrafts.length ? (
              <div className="stack">
                <b>协作草稿</b>
                {teamDrafts.map((row) => (
                  <div className="row" key={row.key}>
                    <span className="grow">{row.title}</span>
                    <button
                      className="text-btn"
                      onClick={() => {
                        void navigator.clipboard?.writeText(row.title + '\n\n' + row.body).then(
                          () => notify('已复制协作草稿'),
                          () => notify('无法复制，请到协作空间导出'),
                        )
                      }}
                    >
                      复制
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
            <button
              className="primary"
              onClick={async () => {
                if (!s.account || s.expired) {
                  show(false)
                  return login()
                }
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
              {s.account && !s.expired ? '立即同步' : '登录后同步'}
            </button>
            <button className="soft" onClick={() => void backup()}>
              导出个人备份
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
export const Preview = memo(function Preview({ body, assets }: { body: string; assets: Item['assets'] }) {
  const box = documentBody(openBody(body), assets)
  box.querySelectorAll<HTMLElement>('[data-math]').forEach((el) => {
    void import('./formula').then(({ paintMath }) =>
      paintMath(el, el.textContent || '', el.dataset.math === 'block'),
    )
  })
  return <div className="prose preview" dangerouslySetInnerHTML={{ __html: box.innerHTML }} />
})

export function Empty({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  const copy =
    hint ||
    (title.includes('计划')
      ? '把要做的事写下来，安排到合适的日期。'
      : title.includes('文档')
        ? '从随手记或模板开始，慢慢整理成文。'
        : title.includes('回收站')
          ? '移入回收站的内容会在这里保留 30 天。'
          : title.includes('分享')
            ? '发布后的只读链接会出现在这里。'
            : undefined)
  return (
    <div className="empty">
      <span
        className={'art ' + (title.includes('计划') ? 'art-3' : title.includes('文档') ? 'art-5' : 'art-4')}
        aria-hidden="true"
      />
      <b>{title}</b>
      {copy && <p>{copy}</p>}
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
  const Icon = d.deleted ? Trash2 : d.kind === 'memo' ? NotebookPen : FileText
  const photo = Object.entries(d.assets).find(([file]) => d.body.includes('assets/' + file))?.[1]
  const label = d.kind === 'memo' ? '备忘录' : '普通文档'
  return (
    <div className="doc-row">
      <button onClick={() => open(d.id)} className="doc-open">
        <div className={'doc-icon ' + (d.kind === 'memo' ? 'memo' : '')}>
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
      <button role="checkbox" aria-label={'完成 ' + t.text} aria-checked={t.done} className="tick" onClick={toggle}>
        <span>{t.done && <Check size={13} />}</span>
      </button>
      <div className="grow">
        <button className="task-text" onClick={() => edit(item, t)}>
          {t.text}
        </button>
        <div className="meta">
          {t.detached ? <span className="warning">待重新关联</span> : null}
          {t.priority ? (
            <span className={'priority-badge p' + t.priority}>
              P{t.priority}{' '}
              {t.priority === 1
                ? '重要紧急'
                : t.priority === 2
                  ? '重要不紧急'
                  : t.priority === 3
                    ? '紧急不重要'
                    : '不重要不紧急'}
            </span>
          ) : null}
          {t.repeat ? <span className="repeat-mark">{repeatLabel(t.repeat)}</span> : null}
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

import { pendingByDay, monthDays, shiftMonth, plannedForWeek } from './calendar'
import { teamTaskInView } from './calendar'
import { steps, late, type Team, type OpenRoom } from './teamClient'
import { WorkIcon } from './teamHub'
import { useState, useEffect } from 'react'
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Link2,
  CalendarDays,
  CalendarRange,
  CornerDownLeft,
} from 'lucide-react'
import {
  type Task,
  type Item,
  iso,
  shift,
  monday,
  task,
  blank,
  visibleTitle,
  put,
  current,
  withTask,
  reconcile,
  notify,
  rowsOf,
  plain,
  useWorkspace,
} from './data'
import { type EditTask, type ViewDoc, Modal, DateStrip, Empty, Submit, TaskRow } from './ui'
export type TaskEditor = { item: Item; t: Task; fresh: boolean; proposedBody?: string; onSaved?: () => void }
export const pairs = (items: Item[]) =>
  items.filter((d) => !d.deleted).flatMap((item) => item.tasks.map((t) => ({ item, t })))
export const onDay = (t: Task, day: string) => t.date === day || t.due === day
export const overdue = (t: Task) =>
  !t.done && !onDay(t, iso()) && ((!!t.due && t.due < iso()) || (!!t.date && t.date < iso()))
export function TaskDialog({ initial, close }: { initial: TaskEditor; close: () => void }) {
  const { item, t: orig, fresh } = initial
  const [t, set] = useState(orig)
  const [at, A] = useState(
    orig.at ? iso(new Date(orig.at)) + 'T' + new Date(orig.at).toTimeString().slice(0, 5) : '',
  )
  const patch = (v: Partial<Task>) => set({ ...t, ...v })
  const choices = rowsOf(item.body).filter(
    (r) => r.raw && !item.tasks.some((t) => !t.detached && t.line === r.line),
  )
  function verify() {
    const next = current().entries[item.id]?.item
    if (
      next &&
      (next.deleted || next.body !== item.body || JSON.stringify(next.tasks) !== JSON.stringify(item.tasks))
    )
      throw Error('原文有新修改，请关闭后重新打开')
    return next || item
  }
  async function save() {
    const latest = verify()
    const reminder = at ? new Date(at).getTime() : 0
    if (reminder && reminder !== orig.at && reminder < Date.now()) throw Error('请选择未来的提醒时间')
    if (!t.text.trim()) throw Error('请填写任务内容')
    const value = { ...t, text: t.text.trim(), at: reminder, date: t.date || at.slice(0, 10) }
    if (
      !fresh &&
      orig.date &&
      t.date &&
      orig.date !== t.date &&
      orig.at > Date.now() &&
      orig.at === reminder &&
      confirm('将原来的提醒一并移至新的计划日？')
    ) {
      const moved = new Date(t.date + at.slice(10)).getTime()
      if (moved <= Date.now()) throw Error('改期后提醒已经过期，请重新选择')
      value.at = moved
    }
    const source = initial.proposedBody === undefined ? latest : reconcile(latest, initial.proposedBody)
    await put(withTask(source, value), true)
    if (current().storageError) throw Error('本机写入失败，请导出备份')
    initial.onSaved?.()
    close()
    notify(fresh ? '已加入计划' : '计划已更新')
  }
  return (
    <Modal title={fresh ? '加入计划' : '编辑计划'} onClose={close}>
      <Submit action={save} label={fresh ? '加入计划' : '保存修改'}>
        <label>
          事项
          <input
            required
            autoFocus
            placeholder="要完成什么？"
            maxLength={600}
            value={t.text}
            onChange={(e) => patch({ text: e.target.value })}
          />
        </label>
        {item.kind !== 'task' && (
          <small className="row">
            <Link2 />
            来源 · {visibleTitle(item)}
          </small>
        )}
        {t.detached && (
          <label>
            原句已变化，重新关联
            <select
              value=""
              onChange={(e) => {
                const r = choices.find((x) => x.line === +e.target.value)
                if (r) patch({ ...r, text: plain(r.raw), detached: false })
              }}
            >
              <option value="">保留独立状态</option>
              {choices.map((r) => (
                <option key={r.line} value={r.line}>
                  {r.line + 1} · {r.raw}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="row wrap">
          {[
            [iso(), '今天'],
            [shift(iso(), 1), '明天'],
            ['', '暂不安排'],
          ].map(([d, label]) => (
            <button
              className="chip"
              type="button"
              key={label}
              aria-pressed={t.date === d}
              onClick={() => patch({ date: d })}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="fields">
          <label>
            计划日
            <input type="date" value={t.date} onChange={(e) => patch({ date: e.target.value })} />
          </label>
          <label>
            截止日
            <input type="date" value={t.due} onChange={(e) => patch({ due: e.target.value })} />
          </label>
        </div>
        <label>
          单次提醒
          <input type="datetime-local" value={at} onChange={(e) => A(e.target.value)} />
        </label>
        {at && <small>默认在应用打开时提醒。登录后可在「设备与提醒」中启用系统推送。</small>}
        <label className="check">
          <input
            type="checkbox"
            checked={!!t.goal}
            onChange={(e) => patch({ goal: e.target.checked ? monday(t.date || iso()) : undefined })}
          />
          计入周目标（{(t.goal || monday(t.date || iso())).slice(5)} 起）
        </label>
      </Submit>
      {!fresh && (
        <button
          className="danger text-btn"
          onClick={async () => {
            if (!confirm('移出计划并取消提醒？原文中的清单行会保留。')) return
            try {
              const latest = verify()
              await put(
                item.kind === 'task'
                  ? { ...latest, deleted: Date.now() }
                  : { ...latest, tasks: latest.tasks.filter((x) => x.id !== orig.id) },
                true,
              )
              close()
            } catch (e) {
              alert((e as Error).message)
            }
          }}
        >
          <Trash2 />
          {item.kind === 'task' ? '移入回收站' : '移出计划'}
        </button>
      )}
    </Modal>
  )
}
function MonthGrid({
  date,
  change,
  counts,
}: {
  date: string
  change: (value: string) => void
  counts: Map<string, number>
}) {
  const days = monthDays(date)
  return (
    <div className="month-grid">
      {Array.from('一二三四五六日', (s) => (
        <small key={s}>{s}</small>
      ))}
      {days.map((day) => (
        <button
          key={day}
          className={
            (day.slice(0, 7) !== date.slice(0, 7) ? 'muted-day ' : '') + (day === iso() ? 'today' : '')
          }
          aria-pressed={day === date}
          aria-label={day + ' ' + (counts.get(day) || 0) + ' 项待办'}
          onClick={() => change(day)}
        >
          <b>{Number(day.slice(-2))}</b>
          {counts.has(day) && <i>{counts.get(day)}</i>}
        </button>
      ))}
    </div>
  )
}
type Props = {
  items: Item[]
  edit: EditTask
  open: ViewDoc
  small?: boolean
  date: string
  changeDate: (value: string) => void
  filter?: string
  changeFilter?: (value: string) => void
  team?: Team
  openRoom?: OpenRoom
}
export function Planner({
  items,
  edit,
  open,
  small = false,
  date,
  changeDate: D,
  filter = '当天',
  changeFilter: F,
  team,
  openRoom,
}: Props) {
  const [goal, G] = useState<string | null>(null)
  const [unfinished, hideDone] = useState(false)
  const [quick, setQuick] = useState('')
  const monthly = filter === '月历'
  const all = filter === '我的分工' ? [] : pairs(items)
  const start = monday(date)
  const weekEnd = shift(start, 6)
  const week = items.find((d) => !d.deleted && d.kind === 'week' && d.week === start)
  const list = all
    .filter(({ t }) => {
      if (filter === '未安排') return !t.date && !t.due
      if (filter === '未来 7 天') return [t.date, t.due].some((x) => x > iso() && x <= shift(iso(), 7))
      if (filter === '本周') return plannedForWeek(t, start, weekEnd)
      return onDay(t, date) || (date === iso() && overdue(t))
    })
    .sort(
      (a, b) =>
        Number(a.t.done) - Number(b.t.done) ||
        Number(overdue(b.t)) - Number(overdue(a.t)) ||
        (a.t.date || a.t.due).localeCompare(b.t.date || b.t.due) ||
        (a.t.at || Infinity) - (b.t.at || Infinity),
    )
  const work = team?.mine.filter((w) => teamTaskInView(w, filter, date)) || []
  const shownWork = work.filter((t) => !unfinished || t.status !== 'done')
  const total = list.length + work.length
  const done = list.filter((x) => x.t.done).length + work.filter((w) => w.status === 'done').length
  const shown = unfinished ? list.filter(({ t }) => !t.done) : list
  const counts = pendingByDay(all)
  for (const w of team?.mine || [])
    if (w.due && w.status !== 'done') counts.set(w.due, (counts.get(w.due) || 0) + 1)
  function makeTask(text: string) {
    const t = task(text, filter === '未安排' ? '' : filter === '未来 7 天' ? shift(iso(), 1) : date)
    if (filter === '本周') t.goal = start
    return t
  }
  function add() {
    edit(blank('task'), makeTask(''), true)
  }
  function slide(n: number) {
    D(monthly ? shiftMonth(date, n) : shift(date, n * 7))
    G(null)
  }
  const title =
    filter === '当天' || monthly
      ? date === iso()
        ? '今日计划'
        : date.slice(5).replace('-', ' 月 ') + ' 日计划'
      : filter
  return (
    <section className={small ? 'planner mini surface' : 'planner full-plan' + (monthly ? ' monthly' : '')}>
      {!small && (
        <>
          <div className="row between page-title">
            <h1>我的计划</h1>
            <button onClick={add} className="primary">
              <Plus />
              新建计划
            </button>
          </div>
          <div className="tabs">
            {[
              '当天',
              '未来 7 天',
              '未安排',
              '本周',
              '月历',
              ...(team?.mine.length || filter === '我的分工' ? ['我的分工'] : []),
            ].map((f) => (
              <button
                aria-pressed={f === filter}
                key={f}
                onClick={() => {
                  F?.(f)
                  D(iso())
                  G(null)
                }}
              >
                {f === '月历' && <CalendarRange />}
                {f === '当天' ? '按日' : f === '本周' ? '周计划' : f}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="agenda-grid">
        {(filter === '当天' || filter === '本周' || monthly) && (
          <>
            <div className="calendar-block">
              <div className="row between plan-heading">
                <h3>
                  <CalendarDays />
                  {small ? title : date.slice(0, 4) + ' 年 ' + Number(date.slice(5, 7)) + ' 月'}
                </h3>
                <div className="row tight">
                  <button className="icon" aria-label={monthly ? '上个月' : '上周'} onClick={() => slide(-1)}>
                    <ChevronLeft />
                  </button>
                  <button className="icon" aria-label={monthly ? '下个月' : '下周'} onClick={() => slide(1)}>
                    <ChevronRight />
                  </button>
                  {small ? (
                    <button onClick={add} className="square" aria-label="新建计划">
                      <Plus />
                    </button>
                  ) : (
                    <button
                      className="soft"
                      onClick={() => {
                        D(iso())
                        G(null)
                      }}
                    >
                      回到今天
                    </button>
                  )}
                </div>
              </div>
              {monthly ? (
                <MonthGrid date={date} change={D} counts={counts} />
              ) : (
                <DateStrip
                  marked={new Set(counts.keys())}
                  date={date}
                  change={(d) => {
                    D(d)
                    G(null)
                  }}
                />
              )}
            </div>
          </>
        )}
        <div className="agenda-content">
          {filter === '本周' && (
            <div className="goal">
              <div className="row between">
                <b>
                  周目标 · {start.slice(5)} 至 {shift(start, 6).slice(5)}
                </b>
                {goal === null ? (
                  <button className="text-btn" onClick={() => G(week?.title || '')}>
                    {week?.title ? '修改' : '设置目标'}
                  </button>
                ) : (
                  <button
                    className="text-btn"
                    onClick={() => {
                      void put({ ...(week || blank('week', { week: start })), title: goal.trim() })
                      G(null)
                    }}
                  >
                    保存
                  </button>
                )}
              </div>
              {goal === null ? (
                <p>{week?.title || '写下这周最想完成的一件事'}</p>
              ) : (
                <input value={goal} autoFocus maxLength={350} onChange={(e) => G(e.target.value)} />
              )}
            </div>
          )}
          <div className="row between progress-heading">
            <span>{small ? '完成进度' : title}</span>
            <div className="row">
              {!small && done > 0 && (
                <button className="text-btn" aria-pressed={unfinished} onClick={() => hideDone(!unfinished)}>
                  {unfinished ? '显示已完成' : '隐藏已完成'}
                </button>
              )}
              <small>
                <b>{done}</b> / {total}
              </small>
            </div>
          </div>
          <div className="track">
            <div style={{ width: (total ? (100 * done) / total : 0) + '%' }} />
          </div>
          {!small && filter !== '我的分工' && (
            <form
              className="quick-task"
              onSubmit={(e) => {
                e.preventDefault()
                const v = quick.trim()
                if (!v) return
                void put(blank('task', { title: v, tasks: [makeTask(v)] })).then(() => {
                  if (current().storageError) {
                    notify('本机写入失败，请立即导出备份')
                    return
                  }
                  setQuick((existing) => (existing.trim() === v ? '' : existing))
                  notify('已添加计划')
                })
              }}
            >
              <Plus />
              <input
                value={quick}
                maxLength={600}
                aria-label="快速添加计划"
                onChange={(e) => setQuick(e.target.value)}
                placeholder={
                  filter === '未安排'
                    ? '添加未安排日期的任务'
                    : filter === '未来 7 天'
                      ? '添加明天的计划'
                      : date === iso()
                        ? '添加今天的计划'
                        : '添加 ' + date.slice(5) + ' 的计划'
                }
              />
              <button type="submit" className="icon" aria-label="确定添加计划" disabled={!quick.trim()}>
                <CornerDownLeft />
              </button>
            </form>
          )}
          {shownWork.map((w) => (
            <button
              key={w.id}
              className="assigned-line planner-work"
              onClick={() => openRoom?.({ id: w.room, section: 'tasks', task: w.id })}
            >
              <WorkIcon work={w} />
              <div className="grow">
                <b>{w.text}</b>
                <small>
                  团队 · {team?.rooms.find((r) => r.id === w.room)?.title || '未命名'} · {steps[w.status]}
                </small>
              </div>
              <small className={late(w) ? 'warning' : ''}>
                {late(w) ? '已逾期 ' : ''}
                {w.due || '未安排'}
              </small>
            </button>
          ))}
          {!shown.length && !shownWork.length ? (
            <Empty
              title={total ? '计划已全部完成' : small ? '这一天还没有计划' : '暂无计划'}
              hint={
                small || total || filter === '我的分工'
                  ? undefined
                  : '可直接新建，也可以从文档中挑选一句加入计划。'
              }
            >
              {filter !== '我的分工' && (
                <button className="text-btn" onClick={add}>
                  <Plus />
                  添加计划
                </button>
              )}
            </Empty>
          ) : (
            shown.map(({ item, t }) => (
              <TaskRow
                key={item.id + t.id}
                {...{ item, t, edit, open }}
                toggle={() => void put(withTask(item, { ...t, done: !t.done }), true)}
                showDate={filter !== '当天' || overdue(t)}
              />
            ))
          )}
          {small && date !== iso() && (
            <button className="text-btn" onClick={() => D(iso())}>
              回到今天
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
export function Reminders({ open, edit }: { open: ViewDoc; edit: EditTask }) {
  const s = useWorkspace()
  const [alarm, A] = useState<{ item: Item; t: Task } | null>(null)
  function go(pair: { item: Item; t: Task }) {
    A(null)
    pair.item.kind === 'task' ? edit(pair.item, pair.t) : open(pair.item.id, pair.t.id)
  }
  useEffect(() => {
    if (!s.ready) return
    function jump(id: string) {
      const found = pairs(Object.values(current().entries).map((e) => e.item)).find((v) => v.t.id === id)
      if (found) {
        go(found)
        history.replaceState(null, '', '/')
      }
    }
    const param = new URLSearchParams(location.search).get('task')
    if (param) jump(param)
    function check() {
      if (document.hidden || alarm) return
      for (const pair of pairs(Object.values(current().entries).map((e) => e.item))) {
        const t = pair.t
        const k = 'xy-seen-' + t.id
        if (
          !t.done &&
          t.at &&
          t.at <= Date.now() &&
          t.at > Date.now() - 86400000 &&
          localStorage.getItem(k) !== String(t.at)
        ) {
          localStorage.setItem(k, String(t.at))
          A(pair)
          break
        }
      }
    }
    const onMessage = (e: MessageEvent) => {
      if (e.data?.task) jump(e.data.task)
    }
    navigator.serviceWorker?.addEventListener('message', onMessage)
    const timer = setInterval(check, 5000)
    return () => {
      clearInterval(timer)
      navigator.serviceWorker?.removeEventListener('message', onMessage)
    }
  }, [s.space, s.ready, !!s.last, alarm])
  return alarm ? (
    <div className="alarm">
      <Bell />
      <button onClick={() => go(alarm)}>{alarm.t.text} · 查看</button>
      <button onClick={() => A(null)}>知道了</button>
    </div>
  ) : null
}

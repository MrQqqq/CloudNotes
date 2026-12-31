import {
  pendingByDay,
  monthDays,
  monthProgress,
  taskInView,
  teamTaskInView,
  overdue,
  localMinute,
  scheduleTask,
  reminderTime,
  goalWeek,
} from './calendar'
import { CalendarPicker, DateField, MonthNav, MonthGrid, TimeField, defaultReminder } from './DateControls'
import { steps, late, type Team, type OpenRoom } from './teamClient'
import { WorkIcon } from './teamHub'
import { useState, useEffect, useRef } from 'react'
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Link2,
  CalendarDays,
  CalendarRange,
  Calendar1,
  ListChecks,
  CalendarClock,
  Inbox,
  Users,
  CornerDownLeft,
  Grid2x2,
  Sparkles,
  NotebookPen,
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
  settlePlans,
} from './data'
import { type EditTask, type ViewDoc, Modal, DateStrip, Empty, Submit, TaskRow } from './ui'
import { completePlanTask, repeatChoices, repeatLabel, type RepeatKind } from './planRecurrence'
import {
  PriorityFilter,
  PriorityPicker,
  QuadrantView,
  type PriorityLevel,
} from './planQuadrants'
import { filterByPriority, sortPlans } from './planPriority'

import { PomodoroPanel } from './pomodoro'
import { PlanCalendarBar } from './planCalendarBar'
import { TimeBlocking } from './timeBlocking'
import { HabitTracker } from './habitTracker'
import { WeeklyReviewPanel } from './weeklyReview'
import './planPlus.css'
import './planFocus.css'
import './styles/polish.css'
export type TaskEditor = {
  item: Item
  t: Task
  fresh: boolean
  proposedBody?: string
  onSaved?: (saved: Task) => void
}
export const pairs = (items: Item[]) =>
  items.filter((d) => !d.deleted).flatMap((item) => item.tasks.map((t) => ({ item, t })))
export function TaskDialog({ initial, close }: { initial: TaskEditor; close: () => void }) {
  const { item, t: orig, fresh } = initial
  const [t, set] = useState(orig)
  const [at, A] = useState(orig.at ? localMinute(orig.at) : '')
  const [active, activate] = useState<'date' | 'due' | 'alarm'>('date')
  const [month, move] = useState(orig.date || orig.due || iso())
  const patch = (v: Partial<Task>) => set((prev) => ({ ...prev, ...v }))
  const picked = active === 'alarm' ? at.slice(0, 10) : t[active]
  const goalDay = t.date || t.due || at.slice(0, 10) || iso()
  const invalid = !!t.date && !!t.due && t.due < t.date
  const calendar = useRef<HTMLElement>(null)
  function revealCalendar() {
    requestAnimationFrame(() => calendar.current?.scrollIntoView({ block: 'nearest' }))
  }
  function focus(field: typeof active) {
    revealCalendar()
    activate(field)
    move((field === 'alarm' ? at.slice(0, 10) : t[field]) || goalDay)
  }
  function pick(day: string, field = active) {
    move(day)
    if (field === 'alarm') A(day + at.slice(10))
    else if (field === 'date') {
      patch({ date: day })
      activate('due')
      revealCalendar()
    } else patch({ due: day })
  }
  function toggleAlarm() {
    if (at) {
      A('')
      if (active === 'alarm') focus('date')
    } else {
      const time = defaultReminder(goalDay)
      A(time)
      activate('alarm')
      revealCalendar()
      move(time.slice(0, 10))
    }
  }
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
    if (!t.text.trim()) throw Error('请填写任务内容')
    const value = scheduleTask({ ...t, text: t.text.trim() }, at, orig, fresh)
    if (
      !fresh &&
      orig.date &&
      value.date &&
      orig.date !== value.date &&
      orig.at > Date.now() &&
      orig.at === value.at &&
      at.slice(0, 10) === orig.date &&
      confirm('将原来的提醒一并移至新的计划日？')
    )
      value.at = reminderTime(value.date + at.slice(10))
    const source = initial.proposedBody === undefined ? latest : reconcile(latest, initial.proposedBody)
    await put(withTask(source, value), true)
    if (current().storageError) throw Error('本机写入失败，请导出备份')
    initial.onSaved?.(value)
    close()
    notify(fresh ? '已加入计划' : '计划已更新')
  }
  return (
    <Modal className="plan-dialog" title={fresh ? '加入计划' : '编辑计划'} onClose={close}>
      <Submit
        disabled={invalid}
        action={save}
        label={fresh ? '加入计划' : '保存修改'}
        actions={
          <>
            {!fresh && (
              <button
                type="button"
                className="danger text-btn remove-plan"
                onClick={async () => {
                  if (
                    !confirm(
                      item.kind === 'task'
                        ? '将计划移入回收站并取消提醒？'
                        : '移出计划并取消提醒？原文中的清单行会保留。',
                    )
                  )
                    return
                  try {
                    const latest = verify()
                    await put(
                      item.kind === 'task'
                        ? { ...latest, deleted: Date.now() }
                        : { ...latest, tasks: latest.tasks.filter((x) => x.id !== orig.id) },
                      true,
                    )
                    if (current().storageError) throw Error('本机写入失败，请导出备份')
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

            <button type="button" className="soft" onClick={close}>
              取消
            </button>
          </>
        }
      >
        <div className="plan-editor">
          <div className="plan-details">
            <label>
              事项
              <input
                required
                data-initial-focus={window.innerWidth > 760 ? '' : undefined}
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
                    if (e.target.value && r) patch({ ...r, text: plain(r.raw), detached: false })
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

            <div className="plan-shortcuts">
              {[
                [iso(), '今天'],
                [shift(iso(), 1), '明天'],
                [shift(monday(iso()), 7), '下周一'],
              ].map(([d, label]) => (
                <button type="button" className="chip" key={label} onClick={() => pick(d, 'date')}>
                  {label}
                </button>
              ))}
              <button
                type="button"
                className="chip"
                aria-pressed={!t.date && !t.due && !at}
                onClick={() => {
                  patch({ date: '', due: '', goal: undefined })
                  A('')
                  move(iso())
                  activate('date')
                }}
              >
                暂不安排
              </button>
            </div>
            <div className="date-pair">
              <DateField
                label="开始日期"
                active={active === 'date'}
                value={t.date}
                open={() => focus('date')}
                clear={() => {
                  patch({ date: '' })
                  focus('date')
                }}
              />
              <DateField
                label="截止日期"
                active={active === 'due'}
                value={t.due}
                open={() => focus('due')}
                clear={() => {
                  patch({ due: '' })
                  focus('due')
                }}
              />
            </div>

            <div className="plan-alarm">
              <div className="row between">
                <span className="row">
                  <Bell />
                  单次提醒
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-label="单次提醒"
                  aria-checked={!!at}
                  className="alarm-switch"
                  onClick={toggleAlarm}
                >
                  <span />
                </button>
              </div>
              {at && (
                <>
                  <div className="alarm-controls">
                    <DateField
                      label="提醒日期"
                      active={active === 'alarm'}
                      value={at.slice(0, 10)}
                      open={() => focus('alarm')}
                    />
                    <TimeField value={at} change={A} />
                  </div>
                  <small>默认在应用打开时提醒。</small>
                </>
              )}
            </div>
            <PriorityPicker
              value={t.priority}
              change={(priority?: PriorityLevel) => patch({ priority })}
            />
            <div className="repeat-picker">
              <span>重复</span>
              <div className="repeat-choices" role="group" aria-label="重复规则">
                {repeatChoices.map((choice) => (
                  <button
                    type="button"
                    key={choice.label}
                    className="chip"
                    aria-pressed={(t.repeat?.kind || '') === choice.kind}
                    onClick={() =>
                      patch({
                        repeat:
                          choice.kind === ''
                            ? undefined
                            : choice.kind === 'interval'
                              ? { kind: 'interval', n: t.repeat?.n || 2, unit: t.repeat?.unit || 'day' }
                              : { kind: choice.kind as RepeatKind },
                      })
                    }
                  >
                    {choice.label}
                  </button>
                ))}
              </div>
              {t.repeat?.kind === 'interval' && (
                <div className="repeat-interval">
                  <span>每</span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    aria-label="重复间隔"
                    value={t.repeat.n || 1}
                    onChange={(e) =>
                      patch({
                        repeat: {
                          kind: 'interval',
                          n: Math.max(1, Math.min(365, Number(e.target.value) || 1)),
                          unit: t.repeat?.unit || 'day',
                        },
                      })
                    }
                  />
                  <select
                    aria-label="间隔单位"
                    value={t.repeat.unit || 'day'}
                    onChange={(e) =>
                      patch({
                        repeat: {
                          kind: 'interval',
                          n: t.repeat?.n || 1,
                          unit: e.target.value === 'week' ? 'week' : 'day',
                        },
                      })
                    }
                  >
                    <option value="day">天</option>
                    <option value="week">周</option>
                  </select>
                </div>
              )}
              {t.repeat && <small>完成后会记下本次，并安排下一次：{repeatLabel(t.repeat)}</small>}
            </div>
            <label className="check">
              <input
                type="checkbox"
                checked={!!t.goal}
                onChange={(e) => patch({ goal: e.target.checked ? monday(goalDay) : undefined })}
              />
              计入周目标（{goalWeek(t, at, orig).slice(5)} 起）
            </label>
          </div>
          <CalendarPicker
            ref={calendar}
            error={invalid ? '截止日期不能早于开始日期' : undefined}
            label={
              active === 'date' ? '选择开始日期' : active === 'due' ? '选择截止日期（可选）' : '选择提醒日期'
            }
            date={month}
            move={move}
            change={pick}
            selected={picked}
            start={active !== 'alarm' ? t.date : ''}
            end={active !== 'alarm' ? t.due : ''}
          />
        </div>
      </Submit>
    </Modal>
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
const planTabs = [
  ['月历', '月历', CalendarRange],
  ['当天', '周历', Calendar1],
  ['本周', '周计划', ListChecks],
  ['未来 7 天', '未来 7 天', CalendarClock],
  ['未安排', '未安排', Inbox],
  ['四象限', '四象限', Grid2x2],
  ['时间块', '时间块', CalendarClock],
  ['习惯', '习惯', Sparkles],
  ['周复盘', '周复盘', NotebookPen],
  ['我的分工', '我的分工', Users],
] as const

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
  const [adding, setAdding] = useState(false)
  const [homeMonth, setHomeMonth] = useState(false)
  const [priority, setPriority] = useState<number | 'all'>('all')
  const monthly = small ? homeMonth : filter === '月历'
  const today = iso()
  const all = filter === '我的分工' ? [] : pairs(items)
  const start = monday(date)
  const week = items.find((d) => !d.deleted && d.kind === 'week' && d.week === start)
  const list = sortPlans(
    filterByPriority(
      all.filter(({ t }) => taskInView(t, filter, date, today)),
      priority,
    ),
    (a, b) =>
      Number(a.t.done) - Number(b.t.done) ||
      Number(overdue(b.t, today)) - Number(overdue(a.t, today)) ||
      (a.t.date || a.t.due).localeCompare(b.t.date || b.t.due) ||
      (a.t.at || Infinity) - (b.t.at || Infinity),
  )
  const quadrantList = sortPlans(
    filterByPriority(
      all.filter(({ t }) => !unfinished || !t.done),
      priority,
    ),
    (a, b) => Number(a.t.done) - Number(b.t.done) || a.t.text.localeCompare(b.t.text, 'zh-CN'),
  )
  function togglePlan(item: (typeof all)[number]['item'], t: (typeof all)[number]['t']) {
    const next = completePlanTask(t)
    void put(settlePlans(withTask(item, next)), true).then(() => {
      if (t.repeat && !t.done) notify('已完成本次，下次安排在 ' + (next.date || next.due || '未安排'))
    })
  }
  const work = team?.mine.filter((w) => teamTaskInView(w, filter, date)) || []
  const shownWork = work.filter((t) => !unfinished || t.status !== 'done')
  const total = list.length + work.length
  const done = list.filter((x) => x.t.done).length + work.filter((w) => w.status === 'done').length
  const month = monthly && !small ? monthProgress(date, all, team?.mine) : null
  const percent = total ? Math.floor((100 * done) / total) : 0
  const shown = unfinished ? list.filter(({ t }) => !t.done) : list
  const days = monthly ? monthDays(date) : Array.from({ length: 7 }, (_, i) => shift(start, i))
  const counts = pendingByDay(all, days, today)
  for (const w of team?.mine || []) {
    if (!w.due || w.status === 'done') continue
    counts.set(w.due, (counts.get(w.due) || 0) + 1)
    if (w.due < today) counts.set(today, (counts.get(today) || 0) + 1)
  }
  function makeTask(text: string) {
    const t = task(text, filter === '未安排' ? '' : filter === '未来 7 天' ? shift(iso(), 1) : date)
    if (filter === '本周') t.goal = start
    return t
  }
  function add() {
    edit(blank('task'), makeTask(''), true)
  }
  function slide(n: number) {
    D(shift(date, n * 7))
    G(null)
  }
  const daily = filter === '当天' || monthly
  const title = daily
    ? date === today
      ? '今日计划'
      : Number(date.slice(5, 7)) + ' 月 ' + Number(date.slice(8)) + ' 日'
    : filter === '本周'
      ? '周计划'
      : filter
  const period = daily
    ? new Date(date + 'T12:00:00').toLocaleDateString('zh-CN', { weekday: 'long' })
    : filter === '本周'
      ? start.slice(5) + ' 至 ' + shift(start, 6).slice(5)
      : filter === '未来 7 天'
        ? shift(today, 1).slice(5) + ' 至 ' + shift(today, 7).slice(5)
        : ''
  return (
    <section className={small ? 'planner mini surface' : 'planner full-plan' + (monthly ? ' monthly' : '')}>
      {!small && (
        <>
          <div className="row between page-title">
            <h1>
              <CalendarDays />
              我的计划
            </h1>
            <div className="plan-tools">
              <PlanCalendarBar items={items} />
              <button onClick={add} className="primary">
                <Plus />
                新建计划
              </button>
            </div>
          </div>
          <div className="tabs" role="group" aria-label="计划视图">
            {planTabs
              .filter(([key]) => key !== '我的分工' || team?.mine.length || filter === key)
              .map(([f, label, Icon]) => (
                <button
                  aria-pressed={f === filter}
                  key={f}
                  onClick={() => {
                    F?.(f)
                    G(null)
                  }}
                >
                  <Icon />
                  {label}
                </button>
              ))}
          </div>
        </>
      )}
      {!small && <PomodoroPanel tasks={all} />}
      {!small && !['我的分工', '习惯', '周复盘', '时间块'].includes(filter) && (
        <PriorityFilter value={priority} change={setPriority} />
      )}
      {filter === '四象限' && !small ? (
        <QuadrantView list={quadrantList} edit={edit} open={open} toggle={togglePlan} />
      ) : filter === '时间块' && !small ? (
        <TimeBlocking items={items} date={date} changeDate={D} edit={edit} open={open} />
      ) : filter === '习惯' && !small ? (
        <HabitTracker />
      ) : filter === '周复盘' && !small ? (
        <WeeklyReviewPanel items={items} />
      ) : (
      <div className="agenda-grid">
        {(filter === '当天' || filter === '本周' || monthly) && (
          <>
            <div className="calendar-block">
              {small && (
                <div className="row between home-calendar-head">
                  <h3>
                    <CalendarDays />
                    {title}
                  </h3>
                  <div className="row tight">
                    <button
                      type="button"
                      className="calendar-toggle"
                      onClick={() => setHomeMonth(!homeMonth)}
                    >
                      <CalendarRange />
                      {monthly ? '周历' : '月历'}
                    </button>
                    <button onClick={add} className="square" aria-label="新建计划">
                      <Plus />
                    </button>
                  </div>
                </div>
              )}
              {monthly ? (
                <div className="row between plan-heading month-heading">
                  <MonthNav date={date} move={D} />
                  {!small && (
                    <button className="soft" onClick={() => D(today)}>
                      今天
                    </button>
                  )}
                </div>
              ) : (
                <div className="row between plan-heading">
                  <h3>
                    {!small && <CalendarDays />}
                    {date.slice(0, 4) + ' 年 ' + Number(date.slice(5, 7)) + ' 月'}
                  </h3>
                  <div className="row tight">
                    <button className="icon" aria-label="上周" onClick={() => slide(-1)}>
                      <ChevronLeft />
                    </button>
                    <button className="icon" aria-label="下周" onClick={() => slide(1)}>
                      <ChevronRight />
                    </button>
                    {!small && (
                      <button
                        className="soft"
                        onClick={() => {
                          D(today)
                          G(null)
                        }}
                      >
                        回到今天
                      </button>
                    )}
                  </div>
                </div>
              )}
              {monthly ? (
                <MonthGrid date={date} selected={date} move={D} change={D} counts={counts} />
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
              {month && (
                <div className="month-overview">
                  <span>{Number(date.slice(5, 7))} 月计划</span>
                  <strong>{month.total} 项</strong>
                  <span className="month-done">已完成 {month.done} 项</span>
                </div>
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
                <input
                  value={goal}
                  aria-label="周目标"
                  autoFocus
                  maxLength={350}
                  onChange={(e) => G(e.target.value)}
                />
              )}
            </div>
          )}
          {small ? (
            total > 0 && (
              <>
                <div className="row between progress-heading">
                  <span>{total === done ? '全部完成' : '待办 ' + (total - done) + ' 项'}</span>
                  <small>
                    已完成 <b>{done}</b> / {total}
                  </small>
                </div>
                <div className="track">
                  <div style={{ width: percent + '%' }} />
                </div>
              </>
            )
          ) : (
            <div className="row agenda-summary">
              {total > 0 && (
                <span
                  className="progress-ring"
                  role="img"
                  aria-label={'完成 ' + percent + '%'}
                  style={{
                    backgroundImage: 'conic-gradient(var(--success) ' + percent + '%, var(--well) 0)',
                  }}
                >
                  <b>{percent}%</b>
                </span>
              )}
              <div className="grow" aria-live="polite">
                <h2>
                  {title} {period && <small>{period}</small>}
                </h2>
                {total > 0 && (
                  <small>
                    待办 {total - done} 项 · 已完成 {done} 项
                  </small>
                )}
              </div>
              {done > 0 && (
                <button className="text-btn" aria-pressed={unfinished} onClick={() => hideDone(!unfinished)}>
                  {unfinished ? '显示已完成' : '隐藏已完成'}
                </button>
              )}
            </div>
          )}
          {!small && filter !== '我的分工' && (
            <form
              className="quick-task"
              onSubmit={(e) => {
                e.preventDefault()
                const v = quick.trim()
                if (!v || adding) return
                setAdding(true)
                void put(blank('task', { title: v, tasks: [makeTask(v)] }))
                  .then(() => {
                    if (current().storageError) {
                      notify('本机写入失败，请立即导出备份')
                      return
                    }
                    setQuick((existing) => (existing.trim() === v ? '' : existing))
                    notify('已添加计划')
                  })
                  .catch((e) => notify((e as Error).message))
                  .finally(() => setAdding(false))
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
              <button
                type="submit"
                className="icon"
                aria-label="确定添加计划"
                disabled={adding || !quick.trim()}
              >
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
              title={
                total
                  ? '计划已全部完成'
                  : filter === '我的分工'
                    ? '还没有分配给你的任务'
                    : daily
                      ? '这一天还没有计划'
                      : '暂无计划'
              }
              hint={
                small || total || filter === '我的分工'
                  ? undefined
                  : '在上方输入，或选中文档里的文字加入计划。'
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
                toggle={() => togglePlan(item, t)}
                showDate={monthly || filter !== '当天' || overdue(t, today) || !!t.due}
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
      )}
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
    if (!alarm) return
    const item = s.entries[alarm.item.id]?.item
    const t = item?.tasks.find((v) => v.id === alarm.t.id)
    if (!item || item.deleted || !t || t.done || t.at !== alarm.t.at) A(null)
    else if (item !== alarm.item) A({ item, t })
  }, [alarm, s.entries])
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
    check()
    document.addEventListener('visibilitychange', check)
    const timer = setInterval(check, 5000)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', check)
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

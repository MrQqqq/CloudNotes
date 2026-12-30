import { useLayoutEffect, useRef, useState, type Ref } from 'react'
import { Bell, CalendarDays, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { iso, localMinute, monday, monthDays, reminderTime, shift, shiftMonth } from './calendar'
import { Modal, Submit } from './ui'

const weekdays = Array.from('一二三四五六日')
const digit = (n: number) => String(n).padStart(2, '0')
const times = (length: number) => Array.from({ length }, (_, i) => digit(i))
const hours = times(24)
const minutes = times(60)

export function MonthNav({ date, move }: { date: string; move: (day: string) => void }) {
  const year = Number(date.slice(0, 4))
  const month = Number(date.slice(5, 7))
  const current = new Date().getFullYear()
  const first = Math.min(current - 20, year - 5)
  const last = Math.max(current + 30, year + 5)
  return (
    <div className="month-nav">
      <select
        aria-label="年份"
        value={year}
        onChange={(e) => move(shiftMonth(date, (+e.target.value - year) * 12))}
      >
        {Array.from({ length: last - first + 1 }, (_, i) => (
          <option key={i} value={first + i}>
            {first + i} 年
          </option>
        ))}
      </select>
      <select
        aria-label="月份"
        value={month}
        onChange={(e) => move(shiftMonth(date, +e.target.value - month))}
      >
        {Array.from({ length: 12 }, (_, i) => (
          <option key={i} value={i + 1}>
            {i + 1} 月
          </option>
        ))}
      </select>
      <button type="button" className="icon" aria-label="上个月" onClick={() => move(shiftMonth(date, -1))}>
        <ChevronLeft />
      </button>
      <button type="button" className="icon" aria-label="下个月" onClick={() => move(shiftMonth(date, 1))}>
        <ChevronRight />
      </button>
    </div>
  )
}

type GridProps = {
  date: string
  selected: string
  change: (day: string) => void
  move: (day: string) => void
  counts?: Map<string, number>
  start?: string
  end?: string
}
export function MonthGrid({ date, selected, change, move, counts, start, end }: GridProps) {
  const days = monthDays(date)
  const today = iso()
  const grid = useRef<HTMLDivElement>(null)
  const focus = useRef('')
  useLayoutEffect(() => {
    if (focus.current) {
      grid.current?.querySelector<HTMLButtonElement>('[data-day="' + focus.current + '"]')?.focus()
      focus.current = ''
    }
  })
  const tabDay = days.includes(selected) ? selected : days.includes(today) ? today : date
  return (
    <div className="month-grid" ref={grid} role="group" aria-label={date.slice(0, 7) + ' 月历'}>
      {weekdays.map((s) => (
        <small key={s}>{s}</small>
      ))}
      {days.map((day) => {
        const middle = start && end && start < day && day < end
        const edge = day === start || day === end
        const count = counts?.get(day) || 0
        return (
          <button
            key={day}
            type="button"
            data-day={day}
            className={[
              day.slice(0, 7) !== date.slice(0, 7) && 'muted-day',
              day === today && 'today',
              middle && 'in-range',
              edge && 'range-edge',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-current={day === today ? 'date' : undefined}
            aria-pressed={day === selected || edge}
            aria-label={day + (counts ? ' ' + count + ' 项待办' : '')}
            tabIndex={day === tabDay ? 0 : -1}
            onClick={() => change(day)}
            onKeyDown={(e) => {
              const offsets: Record<string, number> = {
                ArrowLeft: -1,
                ArrowRight: 1,
                ArrowUp: -7,
                ArrowDown: 7,
              }
              const next = offsets[e.key]
                ? shift(day, offsets[e.key])
                : e.key === 'PageUp'
                  ? shiftMonth(day, -1)
                  : e.key === 'PageDown'
                    ? shiftMonth(day, 1)
                    : e.key === 'Home'
                      ? monday(day)
                      : e.key === 'End'
                        ? shift(monday(day), 6)
                        : ''
              if (!next) return
              e.preventDefault()
              const target = grid.current?.querySelector<HTMLButtonElement>('[data-day="' + next + '"]')
              if (target) target.focus()
              else {
                focus.current = next
                move(next)
              }
            }}
          >
            <b>{Number(day.slice(-2))}</b>
            {count > 0 && <i>{count > 99 ? '99+' : count}</i>}
          </button>
        )
      })}
    </div>
  )
}

export function DateField({
  label,
  value,
  active,
  open,
  clear,
}: {
  label: string
  value: string
  active: boolean
  open: () => void
  clear?: () => void
}) {
  return (
    <div className={'plan-date' + (active ? ' active' : '')}>
      <button type="button" onClick={open} aria-pressed={active}>
        <small>{label}</small>
        <span>{value || '未设置'}</span>
      </button>
      {value && clear ? (
        <button type="button" className="icon" aria-label={'清除' + label} onClick={clear}>
          <X />
        </button>
      ) : (
        <CalendarDays />
      )}
    </div>
  )
}

export function TimeField({ value, change }: { value: string; change: (value: string) => void }) {
  return (
    <div className="time-field">
      <select
        aria-label="提醒小时"
        value={value.slice(11, 13)}
        onChange={(e) => change(value.slice(0, 11) + e.target.value + value.slice(13))}
      >
        {hours.map((h) => (
          <option key={h}>{h}</option>
        ))}
      </select>
      <span>:</span>
      <select
        aria-label="提醒分钟"
        value={value.slice(14, 16)}
        onChange={(e) => change(value.slice(0, 14) + e.target.value)}
      >
        {minutes.map((m) => (
          <option key={m}>{m}</option>
        ))}
      </select>
    </div>
  )
}
export function defaultReminder(day: string) {
  const soon = localMinute(Date.now() + 30 * 60000)
  return day > soon.slice(0, 10) ? day + 'T09:00' : soon
}
export function CalendarPicker({
  label,
  date,
  move,
  ref,
  error,
  ...props
}: GridProps & { label: string; error?: string; ref?: Ref<HTMLElement> }) {
  return (
    <section ref={ref} className="calendar-picker" aria-label={label}>
      <div className="row between picker-title">
        <strong aria-live="polite">{label}</strong>
        <button type="button" className="text-btn" onClick={() => props.change(iso())}>
          选今天
        </button>
      </div>
      {error && (
        <small className="error" role="alert">
          {error}
        </small>
      )}
      <MonthNav date={date} move={move} />
      <MonthGrid {...props} date={date} move={move} />
    </section>
  )
}

export function DueField({ value, change }: { value: string; change: (value: string) => void }) {
  const [date, setDate] = useState('')
  const calendar = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    if (date) calendar.current?.scrollIntoView({ block: 'nearest' })
  }, [date])
  return (
    <>
      <DateField
        label="截止日期"
        value={value}
        active={!!date}
        open={() => setDate(date ? '' : value || iso())}
        clear={() => {
          change('')
          setDate('')
        }}
      />
      {date && (
        <CalendarPicker
          ref={calendar}
          label="选择截止日期"
          date={date}
          move={setDate}
          selected={value}
          change={(d) => {
            change(d)
            setDate('')
          }}
        />
      )}
    </>
  )
}

export function QuickAlarm({
  title,
  value,
  save,
  close,
}: {
  title: string
  value: string
  save: (v: string) => void
  close: () => void
}) {
  const [at, set] = useState(value || defaultReminder(iso()))
  const [date, move] = useState(at.slice(0, 10))
  return (
    <Modal title={title} className="alarm-dialog" onClose={close}>
      <Submit
        label="确定"
        action={async () => {
          reminderTime(at)
          save(at)
        }}
        actions={
          <button className="soft" type="button" onClick={() => save('')}>
            不提醒
          </button>
        }
      >
        <CalendarPicker
          label="选择提醒日期"
          date={date}
          selected={at.slice(0, 10)}
          move={move}
          change={(d) => {
            move(d)
            set(d + at.slice(10))
          }}
        />
        <div className="row between">
          <span className="row tight">
            <Bell />
            {at.slice(0, 10)}
          </span>
          <TimeField value={at} change={set} />
        </div>
        <small>将在当天加入计划。默认在应用打开时提醒。</small>
      </Submit>
    </Modal>
  )
}

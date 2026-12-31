import { useMemo, useRef, useState } from 'react'
import { CalendarClock, ChevronLeft, ChevronRight } from 'lucide-react'
import { iso, monday, shift } from './calendar'
import { current, notify, put, withTask, type Item, type Task } from './data'
import type { EditTask, ViewDoc } from './ui'
import {
  DEFAULT_BLOCK,
  applyTimeBlock,
  blocksOnDay,
  clearTimeBlock,
  findOverlaps,
  formatMinutes,
  hasTimeBlock,
  minutesFromPointer,
  moveTimeBlock,
  resizeTimeBlock,
  scheduledWithoutBlock,
  unscheduledTasks,
} from './timeBlockStore'
import './planFocus.css'
import './styles/polish.css'

const HOUR_HEIGHT = 48
const START_HOUR = 6
const END_HOUR = 23
const HOURS = Array.from({ length: END_HOUR - START_HOUR }, (_, i) => START_HOUR + i)

type Pair = { item: Item; task: Task }

export function TimeBlocking({
  items,
  date,
  changeDate,
  edit,
  open,
}: {
  items: Item[]
  date: string
  changeDate: (day: string) => void
  edit: EditTask
  open: ViewDoc
}) {
  const [mode, setMode] = useState<'day' | 'week'>('day')
  const [dragging, setDragging] = useState('')
  const days = mode === 'week' ? Array.from({ length: 7 }, (_, i) => shift(monday(date), i)) : [date]
  const tray = useMemo(() => {
    const loose = unscheduledTasks(items)
    const planned = scheduledWithoutBlock(items, date)
    const seen = new Set(loose.map((row) => row.task.id))
    return [...loose, ...planned.filter((row) => !seen.has(row.task.id))]
  }, [items, date])

  async function save(item: Item, task: Task) {
    await put(withTask(item, task), true)
    if (current().storageError) notify('本机写入失败，请立即导出备份')
  }

  function pairOf(taskId: string): Pair | undefined {
    for (const item of items) {
      const task = item.tasks.find((row) => row.id === taskId)
      if (task) return { item, task }
    }
  }

  async function place(taskId: string, day: string, start: number) {
    const found = pairOf(taskId)
    if (!found) return
    const next = hasTimeBlock(found.task)
      ? moveTimeBlock(found.task, day, start)
      : applyTimeBlock(found.task, day, start, start + DEFAULT_BLOCK)
    const overlaps = findOverlaps(blocksOnDay(items, day), {
      taskId,
      date: day,
      start: next.start as number,
      end: next.end as number,
    })
    await save(found.item, next)
    notify(overlaps.length ? '已排入时间块，与已有安排有重叠' : '已排入时间块')
  }

  return (
    <section className="time-blocking" aria-label="时间块排期">
      <div className="row between time-block-head">
        <div>
          <h2>
            <CalendarClock />
            时间块排期
          </h2>
          <p className="hint">把待安排的计划拖到小时格子里，拖动色块可改时段，拉底部可调整时长。</p>
        </div>
        <div className="row tight">
          <button type="button" className="chip" aria-pressed={mode === 'day'} onClick={() => setMode('day')}>
            日视图
          </button>
          <button type="button" className="chip" aria-pressed={mode === 'week'} onClick={() => setMode('week')}>
            周视图
          </button>
          <button type="button" className="icon" aria-label="前一天" onClick={() => changeDate(shift(date, mode === 'week' ? -7 : -1))}>
            <ChevronLeft />
          </button>
          <button type="button" className="soft" onClick={() => changeDate(iso())}>
            今天
          </button>
          <button type="button" className="icon" aria-label="后一天" onClick={() => changeDate(shift(date, mode === 'week' ? 7 : 1))}>
            <ChevronRight />
          </button>
        </div>
      </div>
      <div className="time-block-layout">
        <aside
          className="time-block-tray"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            const id = e.dataTransfer.getData('text/task-id')
            const found = pairOf(id)
            if (found && hasTimeBlock(found.task)) {
              void save(found.item, clearTimeBlock(found.task)).then(() => notify('已移回待安排'))
            }
            setDragging('')
          }}
        >
          <h3>待安排</h3>
          {tray.length ? (
            tray.map(({ item, task }) => (
              <button
                key={task.id}
                type="button"
                className="time-block-chip"
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/task-id', task.id)
                  setDragging(task.id)
                }}
                onDragEnd={() => setDragging('')}
                onClick={() => (item.kind === 'task' ? edit(item, task) : open(item.id, task.id))}
              >
                {task.text}
              </button>
            ))
          ) : (
            <p className="hint">当前没有待安排的计划。</p>
          )}
        </aside>
        <div className={'time-block-grid' + (mode === 'week' ? ' week' : '')}>
          <div className="time-block-hours" aria-hidden="true">
            <span className="time-block-hours-pad" />
            {HOURS.map((hour) => (
              <span key={hour}>{String(hour).padStart(2, '0')}:00</span>
            ))}
          </div>
          {days.map((day) => (
            <DayColumn
              key={day}
              day={day}
              items={items}
              active={day === date}
              dragging={dragging}
              onPick={() => changeDate(day)}
              onPlace={place}
              onOpen={(pair) => (pair.item.kind === 'task' ? edit(pair.item, pair.task) : open(pair.item.id, pair.task.id))}
              onSave={save}
              onDrag={setDragging}
            />
          ))}
        </div>
      </div>
    </section>
  )
}

function DayColumn({
  day,
  items,
  active,
  dragging,
  onPick,
  onPlace,
  onOpen,
  onSave,
  onDrag,
}: {
  day: string
  items: Item[]
  active: boolean
  dragging: string
  onPick: () => void
  onPlace: (taskId: string, day: string, start: number) => Promise<void>
  onOpen: (pair: Pair) => void
  onSave: (item: Item, task: Task) => Promise<void>
  onDrag: (id: string) => void
}) {
  const col = useRef<HTMLDivElement>(null)
  const blocks = blocksOnDay(items, day)
  const pairs = items.flatMap((item) => item.tasks.map((task) => ({ item, task })))

  function startFromEvent(clientY: number) {
    const box = col.current?.getBoundingClientRect()
    if (!box) return START_HOUR * 60
    return Math.max(START_HOUR * 60, Math.min((END_HOUR - 1) * 60, minutesFromPointer(clientY - box.top, HOUR_HEIGHT, START_HOUR)))
  }

  return (
    <div className={'time-block-day' + (active ? ' active' : '')}>
      <button type="button" className="time-block-day-label" onClick={onPick}>
        {day.slice(5)}
        <small>{new Date(day + 'T12:00:00').toLocaleDateString('zh-CN', { weekday: 'short' })}</small>
      </button>
      <div
        ref={col}
        className="time-block-slots"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          const id = e.dataTransfer.getData('text/task-id') || dragging
          if (id) void onPlace(id, day, startFromEvent(e.clientY))
          onDrag('')
        }}
      >
        {HOURS.map((hour) => (
          <div key={hour} className="time-block-slot" />
        ))}
        {blocks.map((block) => {
          const pair = pairs.find((row) => row.task.id === block.taskId)
          if (!pair) return null
          return (
            <TimeBlockCard
              key={block.taskId}
              block={block}
              pair={pair}
              onOpen={() => onOpen(pair)}
              onSave={onSave}
              onDrag={onDrag}
            />
          )
        })}
      </div>
    </div>
  )
}

function TimeBlockCard({
  block,
  pair,
  onOpen,
  onSave,
  onDrag,
}: {
  block: ReturnType<typeof blocksOnDay>[number]
  pair: Pair
  onOpen: () => void
  onSave: (item: Item, task: Task) => Promise<void>
  onDrag: (id: string) => void
}) {
  const top = ((block.start - START_HOUR * 60) / 60) * HOUR_HEIGHT
  const height = Math.max(22, ((block.end - block.start) / 60) * HOUR_HEIGHT - 2)
  const resizing = useRef(false)

  return (
    <article
      className={'time-block-card' + (block.done ? ' done' : '')}
      style={{ top, height }}
      draggable
      onDragStart={(e) => {
        if (resizing.current) {
          e.preventDefault()
          return
        }
        e.dataTransfer.setData('text/task-id', block.taskId)
        onDrag(block.taskId)
      }}
      onDragEnd={() => onDrag('')}
      onDoubleClick={onOpen}
    >
      <strong>
        {block.text}
        <small>
          {' '}
          {formatMinutes(block.start)}–{formatMinutes(block.end)}
        </small>
      </strong>
      <button
        type="button"
        className="time-block-resize"
        aria-label={'调整 ' + block.text + ' 的结束时间'}
        onPointerDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          resizing.current = true
          const startY = e.clientY
          const origin = block.end
          let latest = pair.task
          const move = (ev: PointerEvent) => {
            const delta = Math.round(((ev.clientY - startY) / HOUR_HEIGHT) * 60)
            latest = resizeTimeBlock(pair.task, origin + delta)
          }
          const up = () => {
            resizing.current = false
            window.removeEventListener('pointermove', move)
            window.removeEventListener('pointerup', up)
            void onSave(pair.item, latest)
          }
          window.addEventListener('pointermove', move)
          window.addEventListener('pointerup', up)
        }}
      />
    </article>
  )
}

import type { Item, Task } from './data.ts'
import { iso } from './calendar.ts'

export const SLOT_MINUTES = 15
export const DAY_MINUTES = 1440
export const DEFAULT_BLOCK = 60

export type TimeBlock = {
  itemId: string
  taskId: string
  text: string
  date: string
  start: number
  end: number
  done: boolean
}

export function snapMinutes(value: number, step = SLOT_MINUTES) {
  const n = Math.round(Number(value) / step) * step
  return Number.isFinite(n) ? n : 0
}

export function clampBlock(start: number, end: number, step = SLOT_MINUTES) {
  let from = snapMinutes(start, step)
  let to = snapMinutes(end, step)
  from = Math.max(0, Math.min(DAY_MINUTES - step, from))
  to = Math.max(from + step, Math.min(DAY_MINUTES, to))
  return { start: from, end: to }
}

export function formatMinutes(value: number) {
  const safe = Math.max(0, Math.min(DAY_MINUTES, Math.round(value)))
  const hour = Math.floor(safe / 60)
  const minute = safe % 60
  return String(hour).padStart(2, '0') + ':' + String(minute).padStart(2, '0')
}

export function hasTimeBlock(task: Pick<Task, 'date' | 'start' | 'end'>) {
  return !!task.date && Number.isInteger(task.start) && Number.isInteger(task.end) && (task.end || 0) > (task.start || 0)
}

export function applyTimeBlock(task: Task, date: string, start: number, end: number): Task {
  const block = clampBlock(start, end)
  return { ...task, date, start: block.start, end: block.end }
}

export function clearTimeBlock(task: Task): Task {
  const next = { ...task }
  delete next.start
  delete next.end
  return next
}

export function moveTimeBlock(task: Task, date: string, start: number): Task {
  const duration = hasTimeBlock(task) ? (task.end as number) - (task.start as number) : DEFAULT_BLOCK
  return applyTimeBlock(task, date, start, start + duration)
}

export function resizeTimeBlock(task: Task, end: number): Task {
  if (!hasTimeBlock(task)) return task
  return applyTimeBlock(task, task.date, task.start as number, end)
}

export function blocksOverlap(
  a: Pick<TimeBlock, 'date' | 'start' | 'end'>,
  b: Pick<TimeBlock, 'date' | 'start' | 'end'>,
) {
  return a.date === b.date && a.start < b.end && a.end > b.start
}

export function findOverlaps(blocks: TimeBlock[], candidate: Pick<TimeBlock, 'date' | 'start' | 'end' | 'taskId'>) {
  return blocks.filter((block) => block.taskId !== candidate.taskId && blocksOverlap(block, candidate))
}

export function blocksOnDay(items: Item[], day: string): TimeBlock[] {
  const list: TimeBlock[] = []
  for (const item of items) {
    if (item.deleted) continue
    for (const task of item.tasks) {
      if (!hasTimeBlock(task) || task.date !== day) continue
      list.push({
        itemId: item.id,
        taskId: task.id,
        text: task.text,
        date: task.date,
        start: task.start as number,
        end: task.end as number,
        done: task.done,
      })
    }
  }
  return list.sort((a, b) => a.start - b.start || a.end - b.end)
}

export function unscheduledTasks(items: Item[]) {
  return items
    .filter((item) => !item.deleted)
    .flatMap((item) => item.tasks.map((task) => ({ item, task })))
    .filter(({ task }) => !task.done && !hasTimeBlock(task))
}

export function scheduledWithoutBlock(items: Item[], day: string) {
  return items
    .filter((item) => !item.deleted)
    .flatMap((item) => item.tasks.map((task) => ({ item, task })))
    .filter(({ task }) => !task.done && !hasTimeBlock(task) && (task.date === day || task.due === day))
}

export function minutesFromPointer(offsetY: number, hourHeight: number, startHour = 0) {
  const raw = startHour * 60 + (offsetY / hourHeight) * 60
  return snapMinutes(raw)
}

export function todayOr(day?: string) {
  return day || iso()
}

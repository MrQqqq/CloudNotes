import type { Task } from './data.ts'

export const priorities = [
  { level: 1, code: 'P1', label: '重要紧急', hint: '马上处理' },
  { level: 2, code: 'P2', label: '重要不紧急', hint: '安排时间推进' },
  { level: 3, code: 'P3', label: '紧急不重要', hint: '尽快了结或委托' },
  { level: 4, code: 'P4', label: '不重要不紧急', hint: '有空再做' },
] as const

export type PriorityLevel = 1 | 2 | 3 | 4

export function priorityOf(task: Pick<Task, 'priority'>) {
  return task.priority === 1 || task.priority === 2 || task.priority === 3 || task.priority === 4
    ? task.priority
    : 0
}

export function priorityLabel(level?: number) {
  return priorities.find((p) => p.level === level)?.code || ''
}

export function comparePriority(a: Pick<Task, 'priority'>, b: Pick<Task, 'priority'>) {
  const left = priorityOf(a) || 9
  const right = priorityOf(b) || 9
  return left - right
}

export function filterByPriority<T extends { t: Task }>(list: T[], level: number | 'all') {
  if (level === 'all') return list
  if (level === 0) return list.filter(({ t }) => !priorityOf(t))
  return list.filter(({ t }) => priorityOf(t) === level)
}

export function sortPlans<T extends { t: Task }>(list: T[], compare: (a: T, b: T) => number) {
  return list.slice().sort((a, b) => comparePriority(a.t, b.t) || compare(a, b))
}

export function quadrantGroups<T extends { t: Task }>(list: T[]) {
  return {
    p1: list.filter(({ t }) => priorityOf(t) === 1),
    p2: list.filter(({ t }) => priorityOf(t) === 2),
    p3: list.filter(({ t }) => priorityOf(t) === 3),
    p4: list.filter(({ t }) => priorityOf(t) === 4),
    none: list.filter(({ t }) => !priorityOf(t)),
  }
}

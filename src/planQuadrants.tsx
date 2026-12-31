import { Grid2x2 } from 'lucide-react'
import type { Item, Task } from './data'
import { type EditTask, type ViewDoc, TaskRow, Empty } from './ui'
import {
  priorities,
  priorityOf,
  quadrantGroups,
  type PriorityLevel,
} from './planPriority'

export {
  priorities,
  priorityOf,
  priorityLabel,
  comparePriority,
  filterByPriority,
  sortPlans,
  quadrantGroups,
  type PriorityLevel,
} from './planPriority'

export function PriorityBadge({ level }: { level?: number }) {
  const item = priorities.find((p) => p.level === level)
  if (!item) return null
  return (
    <span className={'priority-badge p' + item.level} title={item.label}>
      {item.code} {item.label}
    </span>
  )
}

export function PriorityPicker({
  value,
  change,
}: {
  value?: number
  change: (level?: PriorityLevel) => void
}) {
  return (
    <div className="priority-picker" role="group" aria-label="优先级">
      <span>优先级</span>
      <div className="priority-choices">
        <button type="button" className="chip" aria-pressed={!priorityOf({ priority: value })} onClick={() => change()}>
          未分级
        </button>
        {priorities.map((item) => (
          <button
            type="button"
            key={item.level}
            className={'chip p' + item.level}
            aria-pressed={value === item.level}
            onClick={() => change(item.level)}
          >
            {item.code} {item.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function PriorityFilter({
  value,
  change,
}: {
  value: number | 'all'
  change: (level: number | 'all') => void
}) {
  return (
    <div className="priority-filter" role="group" aria-label="按优先级筛选">
      <button type="button" className="chip" aria-pressed={value === 'all'} onClick={() => change('all')}>
        全部优先级
      </button>
      {priorities.map((item) => (
        <button
          type="button"
          key={item.level}
          className={'chip p' + item.level}
          aria-pressed={value === item.level}
          onClick={() => change(item.level)}
        >
          {item.code}
        </button>
      ))}
      <button type="button" className="chip" aria-pressed={value === 0} onClick={() => change(0)}>
        未分级
      </button>
    </div>
  )
}

export function QuadrantView({
  list,
  edit,
  open,
  toggle,
}: {
  list: { item: Item; t: Task }[]
  edit: EditTask
  open: ViewDoc
  toggle: (item: Item, t: Task) => void
}) {
  const groups = quadrantGroups(list)
  const cells = [
    ['p1', priorities[0], groups.p1],
    ['p2', priorities[1], groups.p2],
    ['p3', priorities[2], groups.p3],
    ['p4', priorities[3], groups.p4],
  ] as const
  return (
    <div className="quadrant-board">
      <div className="quadrant-grid">
        {cells.map(([key, meta, rows]) => (
          <section key={key} className={'quadrant-cell p' + meta.level} aria-label={meta.code + ' ' + meta.label}>
            <header>
              <Grid2x2 />
              <div>
                <b>
                  {meta.code} {meta.label}
                </b>
                <small>{meta.hint}</small>
              </div>
              <em>{rows.length}</em>
            </header>
            {rows.length ? (
              rows.map(({ item, t }) => (
                <TaskRow
                  key={item.id + t.id}
                  {...{ item, t, edit, open }}
                  toggle={() => toggle(item, t)}
                  showDate
                />
              ))
            ) : (
              <p className="hint">这一格暂时没有计划</p>
            )}
          </section>
        ))}
      </div>
      {groups.none.length > 0 && (
        <section className="quadrant-cell unranked" aria-label="未分级">
          <header>
            <div>
              <b>未分级</b>
              <small>打开计划详情即可标上优先级</small>
            </div>
            <em>{groups.none.length}</em>
          </header>
          {groups.none.map(({ item, t }) => (
            <TaskRow
              key={item.id + t.id}
              {...{ item, t, edit, open }}
              toggle={() => toggle(item, t)}
              showDate
            />
          ))}
        </section>
      )}
      {!list.length && <Empty title="还没有可放入四象限的计划" hint="先新建计划，再按重要和紧急程度归类。" />}
    </div>
  )
}

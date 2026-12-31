import { useEffect, useState } from 'react'
import {
  BookOpen,
  Check,
  Droplet,
  Dumbbell,
  Heart,
  Leaf,
  Moon,
  PenLine,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { iso, shift } from './calendar'
import { current, notify, useWorkspace } from './data'
import {
  currentStreak,
  habitColors,
  habitIcons,
  isComplete,
  isScheduled,
  loadHabits,
  longestStreak,
  saveHabits,
  toggleCompletion,
  weekDays,
  type Habit,
} from './habitStore'
import './planFocus.css'
import './styles/polish.css'

const icons = {
  sparkles: Sparkles,
  book: BookOpen,
  dumbbell: Dumbbell,
  droplet: Droplet,
  moon: Moon,
  leaf: Leaf,
  pen: PenLine,
  heart: Heart,
}

export function HabitTracker() {
  const space = useWorkspace().space
  const today = iso()
  const [habits, setHabits] = useState<Habit[]>([])
  const [name, setName] = useState('')
  const [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6, 7])
  const [color, setColor] = useState<(typeof habitColors)[number]>(habitColors[0])
  const [icon, setIcon] = useState<(typeof habitIcons)[number]>(habitIcons[0])

  useEffect(() => {
    void loadHabits(space).then(setHabits)
  }, [space])

  async function persist(next: Habit[]) {
    setHabits(await saveHabits(space, next))
  }

  async function add() {
    try {
      const habit = {
        name,
        days,
        color,
        icon,
        completions: [],
        created: Date.now(),
        archived: false,
        id: '',
      }
      await persist([...habits, habit as Habit])
      setName('')
      notify('已添加习惯')
    } catch (e) {
      notify(e instanceof Error ? e.message : '习惯保存失败')
    }
  }

  return (
    <section className="habit-tracker" aria-label="习惯打卡">
      <div className="row between">
        <div>
          <h2>习惯打卡</h2>
          <p className="hint">按设定的星期完成打卡，连续天数会自动累计。</p>
        </div>
      </div>
      <form
        className="habit-form"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <input
          value={name}
          maxLength={40}
          aria-label="习惯名称"
          placeholder="例如：晨读 20 分钟"
          onChange={(e) => setName(e.target.value)}
        />
        <div className="habit-days" role="group" aria-label="打卡星期">
          {weekDays.map(([value, label]) => (
            <button
              type="button"
              key={value}
              className="chip"
              aria-pressed={days.includes(value)}
              onClick={() =>
                setDays((prev) => (prev.includes(value) ? prev.filter((n) => n !== value) : [...prev, value].sort()))
              }
            >
              {label}
            </button>
          ))}
        </div>
        <div className="habit-looks">
          <div className="habit-colors" role="group" aria-label="习惯颜色">
            {habitColors.map((item) => (
              <button
                type="button"
                key={item}
                className="habit-swatch"
                aria-label={'颜色 ' + item}
                aria-pressed={color === item}
                style={{ background: item }}
                onClick={() => setColor(item)}
              />
            ))}
          </div>
          <div className="habit-icons" role="group" aria-label="习惯图标">
            {habitIcons.map((item) => {
              const Icon = icons[item]
              return (
                <button type="button" key={item} className="icon" aria-pressed={icon === item} onClick={() => setIcon(item)}>
                  <Icon />
                </button>
              )
            })}
          </div>
        </div>
        <button type="submit" className="primary" disabled={!name.trim()}>
          <Plus />
          添加习惯
        </button>
      </form>
      <div className="habit-list">
        {habits.filter((habit) => !habit.archived).length ? (
          habits
            .filter((habit) => !habit.archived)
            .map((habit) => {
              const Icon = icons[habit.icon as keyof typeof icons] || Sparkles
              const due = isScheduled(habit, today)
              const done = isComplete(habit, today)
              return (
                <article key={habit.id} className="habit-card" style={{ ['--habit' as string]: habit.color }}>
                  <div className="habit-card-head">
                    <span className="habit-mark">
                      <Icon />
                    </span>
                    <div className="grow">
                      <strong>{habit.name}</strong>
                      <small>
                        当前连续 {currentStreak(habit, today)} 天 · 最长 {longestStreak(habit)} 天
                      </small>
                    </div>
                    <button
                      type="button"
                      className={'habit-check' + (done ? ' on' : '')}
                      aria-pressed={done}
                      disabled={!due}
                      onClick={() =>
                        void persist(habits.map((item) => (item.id === habit.id ? toggleCompletion(item, today) : item)))
                      }
                    >
                      <Check />
                      {due ? (done ? '已打卡' : '今日打卡') : '今日休息'}
                    </button>
                    <button
                      type="button"
                      className="icon"
                      aria-label={'删除 ' + habit.name}
                      onClick={() => {
                        if (!confirm('删除这个习惯及其打卡记录？')) return
                        void persist(habits.filter((item) => item.id !== habit.id))
                      }}
                    >
                      <Trash2 />
                    </button>
                  </div>
                  <div className="habit-week">
                    {Array.from({ length: 7 }, (_, i) => shift(today, i - 6)).map((day) => (
                      <span
                        key={day}
                        className={
                          'habit-dot' +
                          (isComplete(habit, day) ? ' done' : '') +
                          (isScheduled(habit, day) ? '' : ' rest')
                        }
                        title={day}
                      >
                        {day.slice(8)}
                      </span>
                    ))}
                  </div>
                </article>
              )
            })
        ) : (
          <p className="hint">添加第一个习惯后，就可以开始每日打卡。</p>
        )}
      </div>
      {current().storageError && <p className="hint">本机写入失败，请立即导出备份。</p>}
    </section>
  )
}

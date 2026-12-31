import { useEffect, useMemo, useRef, useState } from 'react'
import { Pause, Play, RotateCcw, Timer } from 'lucide-react'
import {
  defaultFocusPrefs,
  loadFocusPrefs,
  logFocusSession,
  saveFocusPrefs,
  todayFocusStats,
  type FocusPrefs,
} from './pomodoroStore'
import type { Item, Task } from './data'
import { notify } from './data'

type Mode = 'focus' | 'short' | 'long'

const modeLabel: Record<Mode, string> = {
  focus: '专注',
  short: '短休息',
  long: '长休息',
}

function minutesOf(prefs: FocusPrefs, mode: Mode) {
  return mode === 'focus' ? prefs.focus : mode === 'short' ? prefs.shortBreak : prefs.longBreak
}

function formatClock(ms: number) {
  const total = Math.max(0, Math.ceil(ms / 1000))
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0')
}

export function PomodoroPanel({
  tasks,
  compact = false,
}: {
  tasks: { item: Item; t: Task }[]
  compact?: boolean
}) {
  const [prefs, setPrefs] = useState(defaultFocusPrefs)
  const [mode, setMode] = useState<Mode>('focus')
  const [left, setLeft] = useState(defaultFocusPrefs.focus * 60000)
  const [running, setRunning] = useState(false)
  const [taskId, setTaskId] = useState('')
  const [stats, setStats] = useState({ count: 0, minutes: 0 })
  const [openPrefs, setOpenPrefs] = useState(false)
  const started = useRef(0)
  const remain = useRef(left)
  const modeRef = useRef(mode)
  const prefsRef = useRef(prefs)
  const taskRef = useRef(taskId)
  const rounds = useRef(0)
  remain.current = left
  modeRef.current = mode
  prefsRef.current = prefs
  taskRef.current = taskId

  const bound = useMemo(() => tasks.find((x) => x.t.id === taskId), [tasks, taskId])

  async function refresh() {
    setStats(await todayFocusStats())
  }

  useEffect(() => {
    void loadFocusPrefs().then((next) => {
      setPrefs(next)
      setLeft(next.focus * 60000)
    })
    void refresh()
  }, [])

  useEffect(() => {
    if (!running) return
    const tick = window.setInterval(() => {
      const elapsed = Date.now() - started.current
      const next = remain.current - elapsed
      started.current = Date.now()
      if (next > 0) {
        remain.current = next
        setLeft(next)
        return
      }
      remain.current = 0
      setLeft(0)
      setRunning(false)
      void finishPhase()
    }, 250)
    return () => clearInterval(tick)
  }, [running])

  async function finishPhase() {
    const current = modeRef.current
    const length = minutesOf(prefsRef.current, current)
    if (current === 'focus') {
      const boundTask = tasks.find((x) => x.t.id === taskRef.current)
      await logFocusSession({
        taskId: boundTask?.t.id,
        taskText: boundTask?.t.text,
        started: Date.now() - length * 60000,
        ended: Date.now(),
        minutes: length,
        kind: 'focus',
      })
      rounds.current += 1
      await refresh()
      notify('已记录一次专注 · ' + length + ' 分钟')
      const nextMode = rounds.current % prefsRef.current.rounds === 0 ? 'long' : 'short'
      switchMode(nextMode, false)
    } else {
      notify(current === 'long' ? '长休息结束，可以开始下一轮专注' : '短休息结束，可以开始下一轮专注')
      switchMode('focus', false)
    }
  }

  function switchMode(next: Mode, resetClock = true) {
    setMode(next)
    setRunning(false)
    const ms = minutesOf(prefsRef.current, next) * 60000
    remain.current = ms
    setLeft(ms)
    if (!resetClock) return
  }

  function toggle() {
    if (running) {
      remain.current = left
      setRunning(false)
      return
    }
    started.current = Date.now()
    setRunning(true)
  }

  function reset() {
    setRunning(false)
    const ms = minutesOf(prefs, mode) * 60000
    remain.current = ms
    setLeft(ms)
  }

  async function savePrefs(next: FocusPrefs) {
    const saved = await saveFocusPrefs(next)
    setPrefs(saved)
    if (!running) {
      const ms = minutesOf(saved, mode) * 60000
      remain.current = ms
      setLeft(ms)
    }
  }

  return (
    <section className={'pomodoro-panel' + (compact ? ' compact' : '')} aria-label="番茄钟">
      <div className="row between">
        <h3>
          <Timer />
          番茄钟
        </h3>
        <small>
          今日专注 {stats.count} 次 · {stats.minutes} 分钟
        </small>
      </div>
      <div className="pomodoro-modes" role="group" aria-label="计时阶段">
        {(['focus', 'short', 'long'] as Mode[]).map((item) => (
          <button type="button" key={item} className="chip" aria-pressed={mode === item} onClick={() => switchMode(item)}>
            {modeLabel[item]}
          </button>
        ))}
      </div>
      <div className="pomodoro-clock" aria-live="polite">
        {formatClock(left)}
      </div>
      {bound && <p className="hint">当前绑定 · {bound.t.text}</p>}
      <label className="pomodoro-bind">
        绑定任务
        <select value={taskId} onChange={(e) => setTaskId(e.target.value)} aria-label="绑定任务">
          <option value="">不绑定具体任务</option>
          {tasks
            .filter(({ t }) => !t.done)
            .map(({ t }) => (
              <option key={t.id} value={t.id}>
                {t.text}
              </option>
            ))}
        </select>
      </label>
      <div className="row pomodoro-actions">
        <button type="button" className="primary" onClick={toggle}>
          {running ? <Pause /> : <Play />}
          {running ? '暂停' : '开始'}
        </button>
        <button type="button" className="soft" onClick={reset}>
          <RotateCcw />
          重置
        </button>
        <button type="button" className="text-btn" onClick={() => setOpenPrefs(!openPrefs)}>
          {openPrefs ? '收起时长' : '自定义时长'}
        </button>
      </div>
      {openPrefs && (
        <form
          className="pomodoro-prefs"
          onSubmit={(e) => {
            e.preventDefault()
            const data = new FormData(e.currentTarget)
            void savePrefs({
              focus: Number(data.get('focus')),
              shortBreak: Number(data.get('shortBreak')),
              longBreak: Number(data.get('longBreak')),
              rounds: Number(data.get('rounds')),
            })
          }}
        >
          <label>
            专注分钟
            <input name="focus" type="number" min={1} max={180} defaultValue={prefs.focus} />
          </label>
          <label>
            短休息分钟
            <input name="shortBreak" type="number" min={1} max={60} defaultValue={prefs.shortBreak} />
          </label>
          <label>
            长休息分钟
            <input name="longBreak" type="number" min={1} max={90} defaultValue={prefs.longBreak} />
          </label>
          <label>
            几轮后长休息
            <input name="rounds" type="number" min={2} max={8} defaultValue={prefs.rounds} />
          </label>
          <button type="submit" className="soft">
            保存时长
          </button>
        </form>
      )}
    </section>
  )
}

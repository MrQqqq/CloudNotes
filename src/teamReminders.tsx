import { useEffect, useState } from 'react'
import { Bell } from 'lucide-react'
import { call, current } from './data'
import type { OpenRoom } from './teamClient'
import './ebookIllustrations.css'
import './styles/polish.css'

export type TeamReminder = {
  id: string
  room: string
  task: string
  kind: 'assigned' | 'upcoming' | 'overdue'
  due: string
  text: string
  roomTitle: string
  stamp: number
  seen: number
}

const labels = { assigned: '新指派', upcoming: '即将截止', overdue: '已逾期' }

export function useTeamReminders(account?: string) {
  const [items, setItems] = useState<TeamReminder[]>([])
  const [unread, setUnread] = useState(0)
  useEffect(() => {
    if (!account) {
      setItems([])
      setUnread(0)
      return
    }
    let live = true
    async function load() {
      if (account !== current().space) return
      try {
        const data = await call<{ items: TeamReminder[]; unread: number }>('team/reminders', undefined, account)
        if (!live) return
        setItems(data.items)
        setUnread(data.unread)
      } catch {
        if (live) setUnread(0)
      }
    }
    void load()
    const timer = window.setInterval(() => void load(), 15000)
    const wake = () => {
      if (!document.hidden) void load()
    }
    window.addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      live = false
      clearInterval(timer)
      window.removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
    }
  }, [account])
  async function mark(ids?: string[]) {
    if (!account) return
    await call('team/reminders', ids ? { ids } : { all: true }, account)
    setItems((rows) => rows.map((row) => (!ids || ids.includes(row.id) ? { ...row, seen: 1 } : row)))
    setUnread(0)
  }
  return { items, unread, mark }
}

export function TeamReminderBadge({ count }: { count: number }) {
  if (!count) return null
  return (
    <em className="invitation-count team-reminder-badge" aria-label={count + ' 条团队提醒'}>
      {count}
    </em>
  )
}

export function TeamReminderHost({
  account,
  open,
}: {
  account?: string
  open: OpenRoom
}) {
  const reminders = useTeamReminders(account)
  const [openList, setOpenList] = useState(false)
  if (!account || !reminders.items.length) return null
  return (
    <>
      {reminders.unread > 0 && (
        <button className="alarm" onClick={() => setOpenList(true)}>
          <Bell />
          {reminders.unread} 条团队任务提醒
        </button>
      )}
      {openList && (
        <aside className="team-reminders" aria-label="团队任务提醒">
          <h2>团队任务提醒</h2>
          {reminders.items.map((item) => (
            <button
              key={item.id}
              className="reminder-row"
              onClick={() => {
                void reminders.mark([item.id])
                open({ id: item.room, section: 'tasks', task: item.task })
                setOpenList(false)
              }}
            >
              <strong>{labels[item.kind]}</strong> · {item.text}
              <small>
                {item.roomTitle}
                {item.due ? ' · ' + item.due : ''}
              </small>
            </button>
          ))}
          <button
            className="text-btn"
            onClick={() => {
              void reminders.mark()
              setOpenList(false)
            }}
          >
            全部标为已读
          </button>
        </aside>
      )}
    </>
  )
}

export function useTeamReminderCount(account?: string) {
  return useTeamReminders(account).unread
}

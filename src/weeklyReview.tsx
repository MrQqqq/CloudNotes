import { useEffect, useState } from 'react'
import { NotebookPen } from 'lucide-react'
import { blank, notify, put, useWorkspace, type Item } from './data'
import { buildWeeklyReview, formatWeeklyReview, type WeeklyReview } from './weeklyReviewStore'
import './planFocus.css'
import './styles/polish.css'

export function WeeklyReviewPanel({ items }: { items: Item[] }) {
  const space = useWorkspace().space
  const [review, setReview] = useState<WeeklyReview | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    let live = true
    void buildWeeklyReview(items, space).then((next) => {
      if (live) setReview(next)
    })
    return () => {
      live = false
    }
  }, [items, space])

  async function saveNote() {
    if (!review || saving) return
    setSaving(true)
    try {
      await put(
        blank('doc', {
          title: '本周复盘 · ' + review.start.slice(5) + ' 至 ' + review.end.slice(5),
          body: formatWeeklyReview(review),
        }),
        true,
      )
      notify('已保存为复盘笔记')
    } catch (e) {
      notify(e instanceof Error ? e.message : '复盘笔记保存失败')
    } finally {
      setSaving(false)
    }
  }

  if (!review) return <p className="hint">正在汇总本周记录…</p>

  return (
    <section className="weekly-review" aria-label="本周复盘">
      <div className="row between">
        <div>
          <h2>本周复盘</h2>
          <p className="hint">
            {review.start} 至 {review.end} 的计划、专注、习惯、阅读和笔记会汇总在这里。
          </p>
        </div>
        <button type="button" className="primary" onClick={() => void saveNote()} disabled={saving}>
          <NotebookPen />
          保存为复盘笔记
        </button>
      </div>
      <div className="review-grid">
        <article>
          <small>完成计划</small>
          <strong>{review.completedTasks.length}</strong>
        </article>
        <article>
          <small>专注分钟</small>
          <strong>{review.focusMinutes}</strong>
        </article>
        <article>
          <small>习惯完成率</small>
          <strong>{review.habitRate}%</strong>
        </article>
        <article>
          <small>阅读分钟</small>
          <strong>{review.readingMinutes}</strong>
        </article>
        <article>
          <small>新建笔记</small>
          <strong>{review.notesCreated.length}</strong>
        </article>
        <article>
          <small>更新笔记</small>
          <strong>{review.notesUpdated.length}</strong>
        </article>
      </div>
      <div className="review-lists">
        <section>
          <h3>完成的计划</h3>
          {review.completedTasks.length ? (
            <ul>
              {review.completedTasks.map((task) => (
                <li key={task.date + task.text}>
                  {task.date.slice(5)} · {task.text}
                </li>
              ))}
            </ul>
          ) : (
            <p className="hint">本周完成的计划会列在这里。</p>
          )}
        </section>
        <section>
          <h3>本周笔记</h3>
          {review.notesCreated.length || review.notesUpdated.length ? (
            <ul>
              {review.notesCreated.map((note) => (
                <li key={'c' + note.id}>新建 · {note.title}</li>
              ))}
              {review.notesUpdated.map((note) => (
                <li key={'u' + note.id}>更新 · {note.title}</li>
              ))}
            </ul>
          ) : (
            <p className="hint">本周新建或更新的笔记会列在这里。</p>
          )}
        </section>
      </div>
    </section>
  )
}

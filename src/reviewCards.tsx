import { useEffect, useState } from 'react'
import { BookMarked, CalendarPlus, Layers, RotateCcw } from 'lucide-react'
import { current, notify, put } from './data'
import { Empty } from './ui'
import {
  addReviewFromHighlight,
  dueReviewCards,
  listReviewCards,
  planFromHighlight,
  removeReviewCard,
  saveReviewCard,
  scheduleReview,
  type ReviewCard,
} from './knowledgeLoop'
import './styles/polish.css'

const grades = [
  [1, '忘记了'],
  [3, '有点难'],
  [4, '记得'],
  [5, '很熟'],
] as const

export async function convertHighlightToPlan(data: {
  text: string
  bookTitle: string
  chapter: string
  note?: string
}) {
  if (!data.text.trim()) return notify('请先选中要转换的文字')
  await put(planFromHighlight(data))
  notify(current().storageError ? '本机保存失败，请先导出备份' : '已把划线加入今日计划')
}

export async function convertHighlightToReview(
  space: string,
  data: {
    text: string
    note?: string
    bookId: string
    bookTitle: string
    chapter: string
    highlightId?: string
  },
) {
  if (!data.text.trim()) return notify('请先选中要复习的文字')
  await addReviewFromHighlight(space, data)
  notify('已加入今日复习')
}

export function HighlightLoopActions({
  space,
  text,
  note,
  bookId,
  bookTitle,
  chapter,
  highlightId,
}: {
  space: string
  text: string
  note?: string
  bookId: string
  bookTitle: string
  chapter: string
  highlightId?: string
}) {
  return (
    <div className="highlight-loop-actions">
      <button
        className="soft"
        aria-label="划线转待办"
        onClick={() => void convertHighlightToPlan({ text, bookTitle, chapter, note })}
      >
        <CalendarPlus />
        转为待办
      </button>
      <button
        className="soft"
        aria-label="加入复习卡片"
        onClick={() =>
          void convertHighlightToReview(space, { text, note, bookId, bookTitle, chapter, highlightId })
        }
      >
        <RotateCcw />
        加入复习
      </button>
    </div>
  )
}

export function ReviewDeck({ space, openBook }: { space: string; openBook: (id: string) => void }) {
  const [cards, setCards] = useState<ReviewCard[]>([])
  const [queue, setQueue] = useState<ReviewCard[]>([])
  const [flipped, setFlipped] = useState(false)
  const [ready, setReady] = useState(false)

  async function reload() {
    const [all, due] = await Promise.all([listReviewCards(space), dueReviewCards(space)])
    setCards(all)
    setQueue(due)
    setFlipped(false)
    setReady(true)
  }

  useEffect(() => {
    void reload().catch(() => {
      setReady(true)
      notify('复习卡片暂时无法读取')
    })
  }, [space])

  const currentCard = queue[0]

  async function grade(quality: number) {
    if (!currentCard) return
    await saveReviewCard(scheduleReview(currentCard, quality))
    await reload()
  }

  return (
    <section className="review-page">
      <div className="page-title row between">
        <h1>
          <Layers />
          今日复习
        </h1>
        <small className="result-count">{queue.length} 张到期</small>
      </div>
      <p className="hint">从电子书划线加入复习后，卡片会按间隔重复出现。今天到期的内容集中在这里回顾。</p>
      {!ready ? (
        <p className="hint">正在整理今日卡片…</p>
      ) : !currentCard ? (
        <div className="surface empty-library">
          <Empty
            title={cards.length ? '今天的复习已经完成' : '还没有复习卡片'}
            hint={
              cards.length
                ? '新的划线加入后，会按记忆间隔再次出现。'
                : '阅读时选中文字并点加入复习，即可生成卡片。'
            }
          />
        </div>
      ) : (
        <article className={'review-card surface' + (flipped ? ' flipped' : '')}>
          <small>
            《{currentCard.bookTitle}》 · {currentCard.chapter}
          </small>
          <blockquote>{flipped ? currentCard.back || currentCard.front : currentCard.front}</blockquote>
          <div className="row wrap review-actions">
            <button className="soft" onClick={() => setFlipped((value) => !value)}>
              {flipped ? '查看原文' : '显示提示'}
            </button>
            <button className="text-btn" onClick={() => openBook(currentCard.bookId)}>
              <BookMarked />
              打开原书
            </button>
            <button
              className="text-btn"
              onClick={() =>
                void removeReviewCard(space, currentCard.id)
                  .then(reload)
                  .then(() => notify('已移除这张复习卡片'))
              }
            >
              移除卡片
            </button>
          </div>
          {flipped && (
            <div className="review-grades" role="group" aria-label="复习结果">
              {grades.map(([quality, label]) => (
                <button key={quality} className={quality >= 4 ? 'primary' : 'soft'} onClick={() => void grade(quality)}>
                  {label}
                </button>
              ))}
            </div>
          )}
        </article>
      )}
      {cards.length > 0 && (
        <p className="hint">
          卡片库共 {cards.length} 张，下次复习按间隔自动安排。
        </p>
      )}
    </section>
  )
}

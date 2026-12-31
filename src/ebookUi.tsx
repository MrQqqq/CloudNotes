import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Highlighter,
  Headphones,
  BarChart3,
  Pause,
  Play,
  Square,
  BookMarked,
  Trash2,
  StickyNote,
} from 'lucide-react'
import { uid, current, blank, put } from './data'
import { Modal } from './ui'
import {
  colorNames,
  highlightColors,
  highlightNoteBody,
  listHighlights,
  paragraphSlices,
  readSelection,
  removeHighlight,
  saveHighlight,
  splitParagraph,
  type Highlight,
  type HighlightColor,
} from './ebookHighlights'
import {
  formatDuration,
  idleMs,
  loadStats,
  recordProgress,
  recordReading,
  summarizeStats,
  type ReadingStats,
} from './ebookStats'
import {
  chapterParagraphs,
  listVoices,
  nextParagraph,
  pauseSpeech,
  preferredVoice,
  resumeSpeech,
  speakParagraph,
  speechAvailable,
  stopSpeech,
  ttsRates,
  type TtsVoice,
} from './ebookTts'
import type { Book } from './bookShelf'
import type { Chapter } from './bookFormat'
import { HighlightLoopActions } from './reviewCards'
import './ebook.css'

export function renderChapterText(
  chapterText: string,
  highlights: Highlight[],
  chapterIndex: number,
  hit?: string,
  speaking?: number,
) {
  return paragraphSlices(chapterText).map((slice, index) => {
    const pieces = splitParagraph(slice.text, slice.start, highlights, chapterIndex, hit)
    return (
      <p key={index} className={speaking === index ? 'tts-current' : undefined} data-para={index}>
        {pieces.map((piece, i) => {
          const content = piece.hit ? <mark className="search-hit">{piece.text}</mark> : piece.text
          return piece.color ? (
            <mark key={i} className={'hl-' + piece.color} data-highlight={piece.id}>
              {content}
            </mark>
          ) : (
            <span key={i}>{content}</span>
          )
        })}
      </p>
    )
  })
}

export function HighlightToolbar({
  space,
  book,
  chapterIndex,
  chapterText,
  chapterTitle,
  article,
  quote,
  onSaved,
  onClear,
}: {
  space: string
  book: Book
  chapterIndex: number
  chapterText: string
  chapterTitle?: string
  article: HTMLElement | null
  quote: string
  onSaved: (text: string) => void
  onClear: () => void
}) {
  const [note, setNote] = useState('')
  const [openNote, setOpenNote] = useState(false)
  const pending = useRef<{ start: number; end: number; text: string } | null>(null)
  if (article && quote) {
    const range = readSelection(article, chapterText)
    if (range) pending.current = range
  }
  async function apply(color: HighlightColor) {
    const range = (article && readSelection(article, chapterText)) || pending.current
    if (!range) return
    await saveHighlight(space, {
      id: uid(),
      bookId: book.id,
      index: chapterIndex,
      start: range.start,
      end: range.end,
      text: range.text,
      color,
      note: note.trim(),
      stamp: Date.now(),
    })
    window.getSelection()?.removeAllRanges()
    setNote('')
    setOpenNote(false)
    onSaved('已保存' + colorNames[color] + '划线')
    onClear()
  }
  async function clip() {
    if (current().space !== space) return
    await put(
      blank('memo', {
        body: '> ' + (pending.current?.text || quote).replaceAll('\n', '\n> ') + '\n\n——《' + book.title + '》',
        tags: ['读书摘录'],
      }),
    )
    window.getSelection()?.removeAllRanges()
    onSaved(current().storageError ? '本机保存失败，请先导出备份' : '摘录已存入收件箱')
    onClear()
  }
  if (!quote && !openNote) return null
  return (
    <div className="highlight-toolbar" onMouseDown={(e) => e.preventDefault()}>
      <div className="highlight-colors" role="group" aria-label="划线颜色">
        {highlightColors.map((color: HighlightColor) => (
          <button
            key={color}
            className={'hl-swatch hl-' + color}
            aria-label={colorNames[color] + '划线'}
            onClick={() => void apply(color)}
          />
        ))}
      </div>
      <button className="soft" aria-label="批注" onClick={() => setOpenNote((value) => !value)}>
        <StickyNote />
        批注
      </button>
      <button className="primary" aria-label="摘录到笔记" onClick={() => void clip()}>
        <BookMarked />
        摘录到笔记
      </button>
      <HighlightLoopActions
        space={space}
        text={pending.current?.text || quote}
        note={note}
        bookId={book.id}
        bookTitle={book.title}
        chapter={chapterTitle || '当前章节'}
      />
      {openNote && (
        <label className="highlight-note-field">
          写下想法
          <textarea
            value={note}
            maxLength={2000}
            rows={2}
            onMouseDown={(e) => e.stopPropagation()}
            onChange={(e) => setNote(e.target.value)}
            placeholder="这段文字让你想到了什么"
          />
        </label>
      )}
    </div>
  )
}

export function HighlightsDrawer({
  space,
  book,
  chapters,
  highlights,
  onClose,
  onJump,
  onChanged,
  onNotice,
}: {
  space: string
  book: Book
  chapters: Chapter[]
  highlights: Highlight[]
  onClose: () => void
  onJump: (index: number, start: number) => void
  onChanged: () => Promise<void>
  onNotice: (text: string) => void
}) {
  const [editing, setEditing] = useState<string>()
  const [draft, setDraft] = useState('')
  async function exportNote() {
    if (!highlights.length) return onNotice('当前还没有划线或批注')
    if (current().space !== space) return
    await put(
      blank('doc', {
        title: '《' + book.title + '》划线与批注',
        body: highlightNoteBody(book.title, highlights, chapters),
        tags: ['读书摘录'],
      }),
    )
    onNotice(current().storageError ? '本机保存失败，请先导出备份' : '划线与批注已写入笔记')
  }
  return (
    <Modal title="划线与批注" onClose={onClose}>
      <div className="row between highlight-drawer-actions">
        <small>{highlights.length} 条记录</small>
        <button className="primary" onClick={() => void exportNote()}>
          写入笔记
        </button>
      </div>
      <div className="reader-list highlight-list">
        {!highlights.length ? (
          <p className="hint">选中正文后选择颜色，即可留下划线和想法。重新打开本书时会再次显示。</p>
        ) : (
          highlights.map((item) => (
            <article key={item.id} className="highlight-card">
              <button className="list-action grow" onClick={() => onJump(item.index, item.start)}>
                <span>
                  <i className={'hl-dot hl-' + item.color} />
                  {chapters[item.index]?.title}
                  <small>{item.text}</small>
                  {item.note && <small className="highlight-thought">{item.note}</small>}
                </span>
              </button>
              <div className="row">
                <button
                  className="icon"
                  aria-label="编辑批注"
                  onClick={() => {
                    setEditing(item.id)
                    setDraft(item.note)
                  }}
                >
                  <StickyNote />
                </button>
                <button
                  className="icon"
                  aria-label="删除划线"
                  onClick={() =>
                    void removeHighlight(space, item.id)
                      .then(onChanged)
                      .then(() => onNotice('已删除这条划线'))
                  }
                >
                  <Trash2 />
                </button>
              </div>
              <HighlightLoopActions
                space={space}
                text={item.text}
                note={item.note}
                bookId={book.id}
                bookTitle={book.title}
                chapter={chapters[item.index]?.title || '当前章节'}
                highlightId={item.id}
              />
              {editing === item.id && (
                <div className="stack">
                  <textarea value={draft} maxLength={2000} rows={3} onChange={(e) => setDraft(e.target.value)} />
                  <button
                    className="primary"
                    onClick={() =>
                      void saveHighlight(space, { ...item, note: draft.trim(), stamp: Date.now() })
                        .then(onChanged)
                        .then(() => {
                          setEditing(undefined)
                          onNotice('批注已保存')
                        })
                    }
                  >
                    保存批注
                  </button>
                </div>
              )}
            </article>
          ))
        )}
      </div>
    </Modal>
  )
}

export function TtsBar({
  chapterText,
  chapterIndex,
  chapterCount,
  onParagraph,
  onNextChapter,
  onNotice,
}: {
  chapterText: string
  chapterIndex: number
  chapterCount: number
  onParagraph: (index: number) => void
  onNextChapter: () => void
  onNotice: (text: string) => void
}) {
  const available = speechAvailable()
  const [open, setOpen] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [paused, setPaused] = useState(false)
  const [rate, setRate] = useState(1)
  const [voices, setVoices] = useState<TtsVoice[]>([])
  const [voiceId, setVoiceId] = useState('')
  const [paragraph, setParagraph] = useState(0)
  const live = useRef({ chapterText, chapterIndex, rate, voiceId, paragraph })
  const continueNext = useRef(false)
  live.current = { chapterText, chapterIndex, rate, voiceId, paragraph }

  useEffect(() => {
    if (!available) return
    const sync = () => {
      const next = listVoices()
      setVoices(next)
      setVoiceId((current) => preferredVoice(next, current || localStorage.getItem('cn-tts-voice')))
    }
    sync()
    speechSynthesis.addEventListener('voiceschanged', sync)
    return () => {
      speechSynthesis.removeEventListener('voiceschanged', sync)
      stopSpeech()
    }
  }, [available])

  useEffect(() => {
    stopSpeech()
    setPaused(false)
    const first = chapterParagraphs(chapterText)[0]?.index || 0
    setParagraph(first)
    if (continueNext.current) {
      continueNext.current = false
      speakFrom(first)
    } else setPlaying(false)
  }, [chapterText, chapterIndex])

  function speakFrom(index: number) {
    const paragraphs = chapterParagraphs(live.current.chapterText)
    const currentPara = paragraphs.find((item) => item.index >= index) || paragraphs[0]
    if (!currentPara) {
      if (live.current.chapterIndex < chapterCount - 1) {
        continueNext.current = true
        onNextChapter()
      } else {
        setPlaying(false)
        onNotice('全书朗读完毕')
      }
      return
    }
    setParagraph(currentPara.index)
    onParagraph(currentPara.index)
    speakParagraph(currentPara.text, {
      rate: live.current.rate,
      voiceId: live.current.voiceId,
      onend: () => {
        const following = nextParagraph(live.current.chapterText, currentPara.index)
        if (following) speakFrom(following.index)
        else if (live.current.chapterIndex < chapterCount - 1) {
          continueNext.current = true
          onNextChapter()
        } else {
          setPlaying(false)
          onNotice('全书朗读完毕')
        }
      },
      onerror: () => {
        setPlaying(false)
        onNotice('当前环境未能完成朗读，可继续阅读正文')
      },
    })
    setPlaying(true)
    setPaused(false)
  }

  if (!open) {
    return (
      <button className="tts-fab" aria-label="听书" onClick={() => setOpen(true)}>
        <Headphones />
        听书
      </button>
    )
  }

  return (
    <div className="tts-bar" role="region" aria-label="语音听书">
      {!available ? (
        <p>当前环境暂不支持语音朗读，可继续阅读正文。</p>
      ) : (
        <>
          <button
            className="icon"
            aria-label={playing && !paused ? '暂停朗读' : '开始朗读'}
            onClick={() => {
              if (!playing) speakFrom(paragraph)
              else if (paused) {
                resumeSpeech()
                setPaused(false)
              } else {
                pauseSpeech()
                setPaused(true)
              }
            }}
          >
            {playing && !paused ? <Pause /> : <Play />}
          </button>
          <button
            className="icon"
            aria-label="停止朗读"
            onClick={() => {
              stopSpeech()
              setPlaying(false)
              setPaused(false)
            }}
          >
            <Square />
          </button>
          <label>
            语速
            <select
              aria-label="朗读语速"
              value={rate}
              onChange={(e) => {
                const next = Number(e.target.value)
                setRate(next)
                if (playing && !paused) speakFrom(paragraph)
              }}
            >
              {ttsRates.map((item) => (
                <option key={item} value={item}>
                  {item.toFixed(2).replace(/0$/, '')}x
                </option>
              ))}
            </select>
          </label>
          <label>
            声音
            <select
              aria-label="朗读声音"
              value={voiceId}
              onChange={(e) => {
                setVoiceId(e.target.value)
                localStorage.setItem('cn-tts-voice', e.target.value)
                if (playing && !paused) speakFrom(paragraph)
              }}
            >
              {voices.length ? (
                voices.map((voice) => (
                  <option key={voice.id} value={voice.id}>
                    {voice.name}
                  </option>
                ))
              ) : (
                <option value="">系统默认</option>
              )}
            </select>
          </label>
        </>
      )}
      <button className="text-btn" onClick={() => setOpen(false)}>
        收起
      </button>
    </div>
  )
}

export function ReadingStatsPanel({
  space,
  books,
  compact,
}: {
  space: string
  books: Book[]
  compact?: boolean
}) {
  const [stats, setStats] = useState<ReadingStats>({ days: [], books: [] })
  useEffect(() => {
    let live = true
    const refresh = () =>
      void loadStats(space)
        .then((next) => live && setStats(next))
        .catch(() => live && setStats({ days: [], books: [] }))
    refresh()
    const timer = window.setInterval(refresh, 5000)
    return () => {
      live = false
      window.clearInterval(timer)
    }
  }, [space, books])
  const finished = books.filter((book) => book.progress === 100).length
  const summary = useMemo(() => summarizeStats(stats, finished), [stats, finished])
  const peak = Math.max(1, ...summary.week.map((item) => item.ms))
  const recent = books[0]
  return (
    <section className={'reading-stats' + (compact ? ' compact' : '')} aria-label="阅读统计">
      <header>
        <BarChart3 />
        <h2>阅读统计</h2>
      </header>
      <div className="reading-stats-grid">
        <div>
          <small>今日阅读</small>
          <strong>{formatDuration(summary.todayMs)}</strong>
        </div>
        <div>
          <small>连续阅读</small>
          <strong>{summary.streak} 天</strong>
        </div>
        <div>
          <small>已读完</small>
          <strong>{summary.finishedBooks} 本</strong>
        </div>
        <div>
          <small>本周合计</small>
          <strong>{formatDuration(summary.weekMs)}</strong>
        </div>
      </div>
      <div className="reading-week" aria-label="近七日阅读时长">
        {summary.week.map((item) => (
          <div key={item.date}>
            <i style={{ height: Math.max(6, Math.round((item.ms / peak) * 56)) + 'px' }} />
            <small>{item.date.slice(5)}</small>
          </div>
        ))}
      </div>
      {recent && (
        <p className="hint">
          《{recent.title}》已读 {recent.progress}%
          {stats.books.find((item) => item.bookId === recent.id)
            ? ' · 累计 ' + formatDuration(stats.books.find((item) => item.bookId === recent.id)!.ms)
            : ''}
        </p>
      )}
    </section>
  )
}

export function useBookHighlights(space: string, bookId: string) {
  const [highlights, setHighlights] = useState<Highlight[]>([])
  async function reload() {
    setHighlights(await listHighlights(space, bookId))
  }
  useEffect(() => {
    void reload().catch(() => setHighlights([]))
  }, [space, bookId])
  return { highlights, reload }
}

export function useReadingClock(space: string, bookId: string, progress: number, active: boolean) {
  const progressRef = useRef(progress)
  progressRef.current = progress
  useEffect(() => {
    if (!active) return
    let last = Date.now()
    let idleAt = Date.now()
    let hidden = document.hidden
    const bump = () => {
      idleAt = Date.now()
    }
    const tick = () => {
      const now = Date.now()
      const elapsed = now - last
      last = now
      if (hidden || now - idleAt > idleMs || elapsed <= 0 || elapsed > 15000) return
      void recordReading(space, bookId, elapsed, progressRef.current, now)
    }
    const onVis = () => {
      hidden = document.hidden
      last = Date.now()
      if (hidden) void recordProgress(space, bookId, progressRef.current)
    }
    const timer = window.setInterval(tick, 5000)
    window.addEventListener('pointerdown', bump)
    window.addEventListener('keydown', bump)
    window.addEventListener('scroll', bump, true)
    document.addEventListener('visibilitychange', onVis)
    void recordProgress(space, bookId, progress)
    return () => {
      tick()
      window.clearInterval(timer)
      window.removeEventListener('pointerdown', bump)
      window.removeEventListener('keydown', bump)
      window.removeEventListener('scroll', bump, true)
      document.removeEventListener('visibilitychange', onVis)
      void recordProgress(space, bookId, progressRef.current)
    }
  }, [space, bookId, active])
}

export function ReaderTools({
  onHighlights,
  onStats,
}: {
  onHighlights: () => void
  onStats: () => void
}) {
  return (
    <>
      <button className="icon" aria-label="划线与批注" onClick={onHighlights}>
        <Highlighter />
      </button>
      <button className="icon" aria-label="阅读统计" onClick={onStats}>
        <BarChart3 />
      </button>
    </>
  )
}

export function ReaderStatsModal({
  space,
  books,
  onClose,
}: {
  space: string
  books: Book[]
  onClose: () => void
}) {
  return (
    <Modal title="阅读统计" onClose={onClose}>
      <ReadingStatsPanel space={space} books={books} compact />
    </Modal>
  )
}

export function followParagraph(article: HTMLElement | null, index: number) {
  article?.querySelector('[data-para="' + index + '"]')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
}

export type { Highlight }

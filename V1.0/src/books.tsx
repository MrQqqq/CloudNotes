import { useMemo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { shelf, loadChapters, insertBook, removeBook, saveBook, type Book, type Point } from './bookShelf'
import {
  BookOpen,
  Bookmark,
  BookmarkCheck,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Search,
  Type,
  List,
  Trash2,
  Upload,
  Plus,
  BookMarked,
  Check,
  BookOpenText,
} from 'lucide-react'
import { readBook, type Novel, type Chapter } from './bookFormat'
import { uid, current, blank, put } from './data'
import { Modal, errorMsg } from './ui'
import { Artwork } from './desk'
import './books.css'

const example: Novel = {
  title: '灯塔来信',
  author: 'CloudNotes 原创短篇',
  kind: '短篇',
  chapters: [
    {
      title: '第一章　迟到的信',
      text: '岛上的邮局只开到下午三点。阿南推门进去时，老钟正在敲第四下。\n柜台后面没人，桌上却有一封信，收信人是他。邮票上那座红顶灯塔，和窗外的一模一样。不同的是，邮票上的灯亮着，而窗外那盏，去年夏天就熄了。\n信封里只有半张海图，和一行歪歪扭扭的字。\n“明天退潮时，去找另一半。”\n阿南摸了摸纸角被海水泡皱的地方。那是他小时候的笔迹。',
    },
    {
      title: '第二章　低潮线',
      text: '清晨，潮水从堤岸往后退，一排平日里见不着的黑石头露了出来。阿南换上旧胶鞋，一直走到最后一块石头前。\n他在石缝里找到一只蓝铁盒，盒盖上用白漆写着一个小小的南字。里面果然有另一半海图，还有一把铜钥匙。\n两张纸拼在一起，像两只手终于握住了彼此。图上的红线绕过海湾，一直通到灯塔背后的小屋。\n他记起了父亲给他讲过的那个故事。每到大雾的日子，岛上总有人得去点灯。',
    },
    {
      title: '第三章　窗边',
      text: '铜钥匙打开了小屋的门。窗台上放着一盏旧油灯，旁边压着一本厚厚的值班簿。\n最后一页是父亲留下的字。\n“阿南说，等他长大了，也要给回家的人留一盏灯。”\n他推开窗，用衣袖擦亮灯罩。远处的船已经装上了新的导航仪，再也不用靠这盏灯辨认航道。\n天黑下来，阿南还是把灯点着了。隔着一小片海湾，邮局的窗口也亮了起来。',
    },
  ],
}
const themes = [
  ['paper', '暖纸'],
  ['white', '明亮'],
  ['green', '护眼'],
  ['night', '夜读'],
] as const
type Theme = (typeof themes)[number][0]
function Cover({ book }: { book: Book }) {
  return (
    <span className={'novel-cover ink-' + (parseInt(book.id[0], 16) % 4)}>
      <small>{book.kind}</small>
      <b>{book.title}</b>
      <BookOpen />
    </span>
  )
}
export function Books({ space }: { space: string }) {
  const [books, set] = useState<Book[]>([]),
    [reading, open] = useState<{ book: Book; chapters: Chapter[] } | null>(null)
  const [loading, wait] = useState(''),
    [query, search] = useState(''),
    [issue, report] = useState('')
  const [filter, pick] = useState('全部')
  const [dragging, drag] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  async function refresh() {
    set(await shelf(space))
  }
  useEffect(() => {
    void refresh().catch(() => report('本机书架暂时无法打开'))
  }, [space])
  async function read(book: Book) {
    try {
      const chapters = await loadChapters(space, book.id)
      if (!chapters) {
        await refresh()
        return report('未找到正文，请重新导入')
      }
      report('')
      open({ book, chapters })
    } catch {
      report('本机书架暂时无法读取')
    }
  }
  async function add(file?: File) {
    if (loading) return
    wait(file ? '正在解析电子书…' : '正在打开…')
    report('')
    try {
      const novel = file ? await readBook(file) : example
      const known = books.find(
        (b) => b.title === novel.title && b.kind === novel.kind && b.author === novel.author,
      )
      if (known && (!file || !confirm('书架里已有同名书。确定导入另一份？取消将打开现有书籍。'))) {
        await read(known)
        return
      }
      const book = await insertBook(space, uid(), novel)
      await refresh()
      search('')
      pick('全部')
      open({ book, chapters: novel.chapters })
    } catch (e) {
      const msg = (e as Error).message
      report(
        e instanceof DOMException && e.name === 'QuotaExceededError'
          ? '本机存储空间不足'
          : /[\u4e00-\u9fff]/u.test(msg)
            ? msg
            : '无法打开这本书，请检查格式和文件完整性。',
      )
    } finally {
      wait('')
    }
  }
  async function remove(book: Book) {
    if (!confirm('从本机书架移除《' + book.title + '》和它的书签？原始文件不受影响。')) return
    await removeBook(space, book.id)
    await refresh()
  }
  const recent = books[0]
  const shown = books.filter(
    (b) =>
      (b.title + ' ' + b.author).toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === '全部' || (filter === '已读完' ? b.progress === 100 : b.progress < 100)),
  )
  const upload = (
    <button className="primary" disabled={!!loading} onClick={() => input.current?.click()}>
      <Upload />
      导入书籍
    </button>
  )
  return (
    <section
      className={dragging ? 'books-page drop-active' : 'books-page'}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        if (!loading && !reading) {
          drag(true)
          e.dataTransfer.dropEffect = 'copy'
        }
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) drag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        drag(false)
        if (loading || reading) return
        if (e.dataTransfer.files.length !== 1) return report('请每次拖入一本 EPUB 或 TXT 小说')
        void add(e.dataTransfer.files[0])
      }}
    >
      <div className="page-title row between">
        <h1>电子书</h1>
        {upload}
      </div>
      <input
        type="file"
        disabled={!!loading}
        hidden
        accept=".epub,.txt,application/epub+zip,text/plain"
        ref={input}
        onChange={(e) => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (f) void add(f)
        }}
      />
      {(issue || loading) && (
        <p role="status" className={issue ? 'error' : 'hint'}>
          {issue || loading}
        </p>
      )}
      {recent ? (
        <div className="reading-banner">
          <Cover book={recent} />
          <div className="grow">
            <small>
              {recent.progress === 100 ? '已读完' : '上次读到'} · {recent.progress}%
            </small>
            <h2>{recent.title}</h2>
            <p>{recent.chapter}</p>
            <button
              className="primary"
              onClick={() => void read(recent.progress === 100 ? { ...recent, index: 0, ratio: 0 } : recent)}
            >
              <BookOpenText />
              {recent.progress === 100 ? '重新阅读' : '继续阅读'}
            </button>
          </div>
        </div>
      ) : (
        <div className="reading-banner intro">
          <div className="grow">
            <span className="reading-kicker">
              <BookOpenText />
              我的随身书架
            </span>
            <h2>今天，读几页吧</h2>
            <p>导入 EPUB 或 TXT 小说，自动记住上次读到的地方。</p>
            <button className="primary" disabled={!!loading} onClick={() => void add()}>
              试读《灯塔来信》
              <ChevronRight />
            </button>
          </div>
          <Artwork n={1} />
        </div>
      )}
      <div className="section-title">
        <h2>
          我的书架 <small>{books.length} 本</small>
        </h2>
        {books.length > 0 && (
          <div className="search-input">
            <Search />
            <input
              aria-label="搜索书架"
              placeholder="书名或作者"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
        )}
      </div>
      {books.length > 0 && (
        <div className="tabs">
          {['全部', '在读', '已读完'].map((label) => (
            <button key={label} aria-pressed={filter === label} onClick={() => pick(label)}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="book-grid">
        {shown.map((book) => (
          <article key={book.id} className="surface">
            <button className="novel-card" onClick={() => void read(book)}>
              <Cover book={book} />
              <span className="grow">
                <strong>{book.title}</strong>
                <small>
                  {book.author || book.kind} · {book.count} 章
                </small>
                <span className="book-bar">
                  <i style={{ width: book.progress + '%' }} />
                </span>
                <small>
                  已读 {book.progress}% · {book.marks.length} 个书签
                </small>
              </span>
            </button>
            <button
              className="icon"
              aria-label={'移除 ' + book.title}
              onClick={() => void remove(book).catch(errorMsg)}
            >
              <Trash2 />
            </button>
          </article>
        ))}
        <button className="book-add" disabled={!!loading} onClick={() => input.current?.click()}>
          <Plus />
          <span className="phone">{books.length ? '导入新书' : '添加第一本书'}</span>
          <span className="desktop">点击或拖入 EPUB、TXT 文件</span>
        </button>
      </div>
      {books.length > 0 && !shown.length && <p className="hint">没有符合条件的书籍。</p>}
      <p className="shelf-note">
        支持未加密的文字版 EPUB 和 TXT，单本最多 32 MB。书籍、进度和书签仅保存在本机
        {space === 'guest' ? '访客空间' : '当前账号下'}，请保留原文件。
      </p>
      {reading && (
        <Reader
          {...reading}
          space={space}
          close={(b) => {
            set((prev) => [b, ...prev.filter((x) => x.id !== b.id)])
            open(null)
          }}
        />
      )}
    </section>
  )
}

function Reader({
  book,
  chapters,
  space,
  close,
}: {
  book: Book
  chapters: Chapter[]
  space: string
  close: (b: Book) => void
}) {
  const reader = useRef<HTMLDialogElement>(null),
    pane = useRef<HTMLElement>(null)
  const [point, go] = useState<Point & { hit?: string }>({ index: book.index, ratio: book.ratio })
  const [panel, show] = useState(''),
    [query, Q] = useState(''),
    [indexTab, tab] = useState('目录')
  const [size, font] = useState(Number(localStorage.getItem('cn-font-reader')) || 19)
  const [line, spacing] = useState(Number(localStorage.getItem('cn-line-reader')) || 1.95)
  const [theme, paper] = useState<Theme>(
    (localStorage.getItem('cn-paper') as Theme) ||
      (document.documentElement.dataset.theme === 'dark' ? 'night' : 'paper'),
  )
  const [state, update] = useState(book),
    [status, message] = useState('')
  const last = useRef(book),
    timer = useRef(0)
  const chapter = chapters[point.index]
  const paragraphs = useMemo(
    () =>
      chapter.text.split('\n').map((p, i) => {
        const pos = point.hit ? p.indexOf(point.hit) : -1
        return (
          <p key={i}>
            {pos < 0 ? (
              p
            ) : (
              <>
                {p.slice(0, pos)}
                <mark>{point.hit}</mark>
                {p.slice(pos + point.hit!.length)}
              </>
            )}
          </p>
        )
      }),
    [chapter, point.hit],
  )
  const start = useRef([0, 0])
  const [quote, select] = useState('')
  function save() {
    clearTimeout(timer.current)
    const copy = last.current
    void saveBook(space, copy).catch(() => message('进度保存失败，请检查本机空间'))
  }
  function sync(force = false, marks = last.current.marks) {
    const el = pane.current
    if (!el) return
    const range = el.scrollHeight - el.clientHeight
    const ratio = range <= 1 ? 0 : Math.max(0, Math.min(1, el.scrollTop / range))
    const reachedEnd = range <= 1 || el.scrollTop >= range - 1
    const progress = Math.min(
      100,
      Math.floor(((point.index + (reachedEnd ? 1 : ratio)) * 100) / chapters.length),
    )
    const next = {
      ...last.current,
      index: point.index,
      ratio,
      progress,
      stamp: Date.now(),
      chapter: chapter.title,
      marks,
    }
    last.current = next
    update(next)
    clearTimeout(timer.current)
    if (force) save()
    else timer.current = window.setTimeout(save, 240)
  }
  function exit() {
    save()
    close(last.current)
  }
  useLayoutEffect(() => {
    const el = reader.current!
    el.showModal()
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const hide = () => {
      if (document.hidden) save()
    }
    document.addEventListener('visibilitychange', hide)
    return () => {
      save()
      document.removeEventListener('visibilitychange', hide)
      el.close()
      document.body.style.overflow = old
    }
  }, [])
  useLayoutEffect(() => {
    const el = pane.current!
    const ratio = point.ratio
    el.scrollTop = ratio * (el.scrollHeight - el.clientHeight)
    if (point.hit) el.querySelector('mark')?.scrollIntoView({ block: 'center' })
    sync(true)
    select('')
  }, [point])
  // Keep the reader near the same passage after changing the type size or rotating the phone.
  useLayoutEffect(() => {
    const el = pane.current!
    function realign() {
      el.scrollTop = last.current.ratio * (el.scrollHeight - el.clientHeight)
      sync()
    }
    realign()
    window.addEventListener('resize', realign)
    return () => window.removeEventListener('resize', realign)
  }, [size, line, point])
  function jump(index: number, ratio = 0, hit?: string) {
    if (index < 0 || index >= chapters.length) return
    show('')
    go({ index, ratio, hit })
  }
  function flip(n: number) {
    const el = pane.current!
    if (n > 0 && el.scrollTop + el.clientHeight >= el.scrollHeight - 3) {
      if (point.index === chapters.length - 1) message('已读完本书')
      else jump(point.index + 1)
    } else if (n < 0 && el.scrollTop <= 2) jump(point.index - 1, 1)
    else el.scrollBy({ top: n * Math.max(60, el.clientHeight - line * size), behavior: 'instant' })
  }
  function toggleMark() {
    const marks = state.marks
    const existing = marks.find((m) => m.index === state.index && Math.abs(m.ratio - state.ratio) < 0.012)
    const el = pane.current!
    const snippet =
      Array.from(el.querySelectorAll('p'))
        .find((p) => p.getBoundingClientRect().bottom > el.getBoundingClientRect().top + 8)
        ?.textContent?.slice(0, 45) || chapter.title
    sync(
      true,
      existing
        ? marks.filter((m) => m.id !== existing.id)
        : [...marks, { index: state.index, ratio: state.ratio, snippet, id: uid() }],
    )
    message(existing ? '已移除书签' : '已添加书签')
  }
  useEffect(() => {
    if (!status) return
    const t = setTimeout(() => message(''), 2300)
    return () => clearTimeout(t)
  }, [status])
  useEffect(() => {
    function pick() {
      const selected = window.getSelection()
      select(
        selected && pane.current?.contains(selected.anchorNode)
          ? selected.toString().trim().slice(0, 5000)
          : '',
      )
    }
    document.addEventListener('selectionchange', pick)
    return () => document.removeEventListener('selectionchange', pick)
  }, [])
  const mark = state.marks.some((m) => m.index === state.index && Math.abs(m.ratio - state.ratio) < 0.012)
  const found = useMemo(() => {
    if (panel !== 'index' || indexTab !== '目录') return []
    const term = query.trim()
    return chapters
      .map((c, i) => ({ title: c.title, i }))
      .filter((c) => c.title.includes(term) || chapters[c.i].text.includes(term))
  }, [chapters, panel, indexTab, query])
  return (
    <dialog
      className={'reader paper-' + theme}
      ref={reader}
      aria-label={book.title}
      onCancel={(e) => {
        e.preventDefault()
        if (panel) show('')
        else exit()
      }}
      onKeyDown={(e) => {
        if (panel || e.target instanceof HTMLInputElement) return
        if (['ArrowRight', 'ArrowLeft', 'PageUp', 'PageDown'].includes(e.key)) {
          e.preventDefault()
          flip(['ArrowRight', 'PageDown'].includes(e.key) ? 1 : -1)
        }
      }}
    >
      <header>
        <button className="icon" aria-label="返回书架" onClick={exit}>
          <ArrowLeft />
        </button>
        <strong>{book.title}</strong>
        <button
          className="icon"
          aria-label="目录与书签"
          onClick={() => {
            Q('')
            tab('目录')
            show('index')
          }}
        >
          <List />
        </button>
        <button
          className="icon"
          aria-label={mark ? '移除书签' : '添加书签'}
          aria-pressed={mark}
          onClick={toggleMark}
        >
          {mark ? <BookmarkCheck /> : <Bookmark />}
        </button>
        <button className="icon" aria-label="阅读设置" onClick={() => show('font')}>
          <Type />
        </button>
      </header>
      <span className="book-bar">
        <i style={{ width: state.progress + '%' }} />
      </span>
      <section
        className="reader-scroll"
        tabIndex={0}
        ref={pane}
        onScroll={() => sync()}
        style={{ '--reading-size': size + 'px', '--reading-line': line } as CSSProperties}
        onTouchStart={(e) => {
          start.current = [e.touches[0].clientX, e.touches[0].clientY]
        }}
        onTouchEnd={(e) => {
          if (e.changedTouches.length !== 1 || window.getSelection()?.toString()) return
          const dx = e.changedTouches[0].clientX - start.current[0],
            dy = e.changedTouches[0].clientY - start.current[1]
          if (Math.abs(dx) > 75 && Math.abs(dx) > 2 * Math.abs(dy)) flip(dx > 0 ? -1 : 1)
        }}
      >
        <article key={point.index}>
          <h1>{chapter.title}</h1>
          {paragraphs}
          <button
            className="next-chapter"
            onClick={() => {
              if (point.index !== chapters.length - 1) return jump(point.index + 1)
              last.current = { ...last.current, progress: 100, ratio: 1, stamp: Date.now() }
              exit()
            }}
          >
            {point.index === chapters.length - 1
              ? '全书完 · 返回书架'
              : '下一章 · ' + chapters[point.index + 1]?.title}
            <ChevronRight />
          </button>
        </article>
      </section>
      <footer>
        <button disabled={point.index === 0} onClick={() => jump(point.index - 1)}>
          <ChevronLeft />
          上一章
        </button>
        <button
          onClick={() => {
            Q('')
            tab('目录')
            show('index')
          }}
        >
          {point.index + 1} / {chapters.length} 章 · {state.progress}%
        </button>
        <button disabled={point.index === chapters.length - 1} onClick={() => jump(point.index + 1)}>
          下一章
          <ChevronRight />
        </button>
      </footer>
      {status && (
        <span role="status" className="toast">
          {status}
        </span>
      )}
      {quote && (
        <button
          className="primary clip-quote"
          onMouseDown={(e) => e.preventDefault()}
          onClick={async () => {
            const selection = quote
            if (current().space !== space) return
            await put(
              blank('memo', {
                body:
                  '> ' +
                  selection.replaceAll('\n', '\n> ') +
                  '\n\n——《' +
                  book.title +
                  '》 · ' +
                  chapter.title,
                tags: ['读书摘录'],
              }),
            )
            window.getSelection()?.removeAllRanges()
            select('')
            message(current().storageError ? '本机保存失败，请先导出备份' : '摘录已存入收件箱')
          }}
        >
          <BookMarked />
          摘录到笔记
        </button>
      )}
      {panel === 'index' && (
        <Modal title="目录与书签" onClose={() => show('')}>
          <div className="switch full">
            {['目录', '书签'].map((t) => (
              <button key={t} aria-pressed={t === indexTab} onClick={() => tab(t)}>
                {t}
              </button>
            ))}
          </div>
          {indexTab === '目录' && (
            <div className="search-input">
              <Search />
              <input
                aria-label="查找章节和正文"
                value={query}
                onChange={(e) => Q(e.target.value)}
                placeholder="查找章节和正文"
              />
            </div>
          )}
          <div className="reader-list">
            {indexTab === '目录' ? (
              found.length ? (
                found.map((c) => (
                  <button
                    key={c.i}
                    className="list-action"
                    aria-current={point.index === c.i}
                    onClick={() => jump(c.i, 0, query.trim())}
                  >
                    <span className="grow">{c.title}</span>
                    {point.index === c.i && <Check />}
                  </button>
                ))
              ) : (
                <p>未找到相关章节</p>
              )
            ) : !state.marks.length ? (
              <p className="hint">点阅读页右上角的书签图标，记下当前阅读位置。</p>
            ) : (
              state.marks.map((m) => (
                <div className="row" key={m.id}>
                  <button className="list-action grow" onClick={() => jump(m.index, m.ratio)}>
                    <span>
                      {chapters[m.index].title}
                      <small>{m.snippet}</small>
                    </span>
                  </button>
                  <button
                    className="icon"
                    aria-label="删除书签"
                    onClick={() =>
                      sync(
                        true,
                        state.marks.filter((k) => k.id !== m.id),
                      )
                    }
                  >
                    <Trash2 />
                  </button>
                </div>
              ))
            )}
          </div>
        </Modal>
      )}
      {panel === 'font' && (
        <Modal title="阅读设置" onClose={() => show('')}>
          <div className="stack">
            <label>
              字号 · {size}
              <input
                aria-label="阅读字号"
                type="range"
                min="15"
                max="32"
                value={size}
                onChange={(e) => {
                  font(+e.target.value)
                  localStorage.setItem('cn-font-reader', e.target.value)
                }}
              />
            </label>
            <label>
              行距 · {line}
              <input
                aria-label="阅读行距"
                type="range"
                min="1.5"
                max="2.5"
                step=".05"
                value={line}
                onChange={(e) => {
                  spacing(+e.target.value)
                  localStorage.setItem('cn-line-reader', e.target.value)
                }}
              />
            </label>
            <div className="paper-options">
              {themes.map(([id, label]) => (
                <button
                  key={id}
                  className={'paper-' + id}
                  aria-pressed={theme === id}
                  onClick={() => {
                    paper(id)
                    localStorage.setItem('cn-paper', id)
                  }}
                >
                  {label}
                </button>
              ))}
            </div>
            <button className="primary" onClick={() => show('')}>
              完成
            </button>
          </div>
        </Modal>
      )}
    </dialog>
  )
}

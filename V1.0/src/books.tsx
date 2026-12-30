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
import { useTurnSettings, TurnSettings } from './TurnSettings'
import { usePageTurn } from './usePageTurn'
import { indexText, columnOf, pageAtRatio, stepPage, type Step, type View } from './pageTurn'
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
        <h1>
          <BookOpen />
          电子书
        </h1>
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
            <progress className="reading-meter" aria-label="上次阅读进度" max={100} value={recent.progress} />
            <button
              className="primary"
              onClick={() =>
                void read(recent.progress === 100 ? { ...recent, index: 0, ratio: 0, anchor: 0 } : recent)
              }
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
          <img className="reading-art" src="/reading.svg" alt="" />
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
        阅读时轻点正文中央可显示或收起工具栏。支持未加密的文字版 EPUB 和 TXT，单本最多 32
        MB。书籍、进度和书签仅保存在本机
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
  const [point, go] = useState<Point & { hit?: string }>({
    index: book.index,
    ratio: book.ratio,
    anchor: book.anchor,
  })
  const [panel, show] = useState(''),
    [query, Q] = useState(''),
    [indexTab, tab] = useState('目录')
  const [tools, setTools] = useState(false)
  const [keyboardTools, setKeyboardTools] = useState(false)
  const [size, font] = useState(Number(localStorage.getItem('cn-font-reader')) || 18)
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

  const [quote, select] = useState('')
  const settings = useTurnSettings()
  const paged = settings.mode !== 'scroll'
  const { transition, reset, events } = usePageTurn(
    pane,
    settings.mode,
    settings.effect,
    settings.alsoTap,
    flip,
    toggleTools,
  )
  const [view, setView] = useState<View>({ page: 0, pages: 1 })
  const pageRef = useRef(view)
  const restoredScroll = useRef<number | null>(null)
  const [markedId, setMarkedId] = useState<string>()
  const body = useRef<HTMLElement>(null)
  const text = useRef<ReturnType<typeof indexText> | null>(null)
  function toggleTools() {
    if (!panel && !window.getSelection()?.toString()) setTools((visible) => !visible)
  }
  function openIndex() {
    Q('')
    tab('目录')
    show('index')
  }
  useEffect(() => {
    if (!tools || panel || keyboardTools) return
    const hide = window.setTimeout(() => setTools(false), 3000)
    return () => clearTimeout(hide)
  }, [tools, panel, keyboardTools, markedId])
  function save() {
    clearTimeout(timer.current)
    const copy = last.current
    void saveBook(space, copy).catch(() => message('进度保存失败，请检查本机空间'))
  }
  function sync(force = false, marks = last.current.marks, keepAnchor?: number) {
    const el = pane.current
    if (!el || !text.current) return
    const { page, pages } = pageRef.current
    const range = el.scrollHeight - el.clientHeight
    const ratio = paged
      ? page / Math.max(1, pages - 1)
      : range <= 1
        ? 0
        : Math.max(0, Math.min(1, el.scrollTop / range))
    const fraction = paged ? (page + 1) / pages : range <= 1 || el.scrollTop >= range - 1 ? 1 : ratio
    const progress = Math.min(100, Math.floor(((point.index + fraction) * 100) / chapters.length))
    const anchor = keepAnchor ?? text.current.firstVisible(el, paged)
    const marked = marks.find((m) => {
      if (m.index !== point.index) return false
      if (!paged) return m.anchor === anchor || Math.abs(m.ratio - ratio) < 0.012
      if (m.anchor == null) return pageAtRatio(m.ratio, pages) === page
      return columnOf(body.current!, text.current!.rectAt(m.anchor), pages) === page
    })
    setMarkedId(marked?.id)
    const next = {
      ...last.current,
      index: point.index,
      ratio,
      anchor,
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
    pane.current!.focus({ preventScroll: true })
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
  function showPage(page: number, pages: number) {
    const article = body.current!
    article.style.transform = paged ? 'translate3d(' + -page * 100 + '%,0,0)' : ''
    pageRef.current = { page, pages }
    setView(pageRef.current)
  }
  function layout(place: Point, hit?: string) {
    const el = pane.current!,
      article = body.current!
    const mark = hit ? article.querySelector('mark')?.getClientRects()[0] : null
    const target = mark ?? (place.anchor != null ? text.current!.rectAt(place.anchor) : null)
    if (paged) {
      restoredScroll.current = null
      el.scrollTop = 0
      const pages = Math.max(
        1,
        Math.round(article.scrollWidth / Math.max(1, article.getBoundingClientRect().width)),
      )
      showPage(target ? columnOf(article, target, pages) : pageAtRatio(place.ratio, pages), pages)
    } else {
      showPage(0, 1)
      el.scrollTop =
        target && (mark || place.anchor !== 0)
          ? el.scrollTop + target.top - el.getBoundingClientRect().top - (mark ? el.clientHeight * 0.38 : 0)
          : place.ratio * (el.scrollHeight - el.clientHeight)
      // A clamped programmatic scroll at the end of a chapter must not replace the chosen word.
      restoredScroll.current = el.scrollTop
    }
    sync(true, last.current.marks, mark ? undefined : place.anchor)
  }
  const laidOut = useRef<typeof point | null>(null)
  useLayoutEffect(() => {
    const changed = point !== laidOut.current
    if (changed) {
      text.current = indexText(body.current!, chapter.title.length)
      laidOut.current = point
      select('')
    }
    layout(changed ? point : last.current, changed ? point.hit : undefined)
    // Reflow at the saved word after rotation or a change in the available area.
    const paneEl = pane.current!
    let w = paneEl.clientWidth,
      h = paneEl.clientHeight
    const realign = () => {
      if (w === paneEl.clientWidth && h === paneEl.clientHeight) return
      w = paneEl.clientWidth
      h = paneEl.clientHeight
      reset()
      layout(last.current)
    }
    const observer = new ResizeObserver(realign)
    observer.observe(paneEl)
    const fontsLoaded = () => layout(last.current)
    document.fonts?.addEventListener('loadingdone', fontsLoaded)
    return () => {
      observer.disconnect()
      document.fonts?.removeEventListener('loadingdone', fontsLoaded)
    }
  }, [size, line, paged, point])
  function jump(index: number, ratio = 0, hit?: string, anchor?: number) {
    if (index < 0 || index >= chapters.length) return
    if (!panel && index !== point.index) transition(index > point.index ? 1 : -1)
    setTools(false)
    show('')
    go({ index, ratio, hit, anchor })
  }
  function flip(direction: Step) {
    if (panel || window.getSelection()?.toString()) return
    setTools(false)
    const el = pane.current!
    if (!paged) {
      if (
        (direction > 0 && el.scrollTop + el.clientHeight < el.scrollHeight - 2) ||
        (direction < 0 && el.scrollTop > 2)
      ) {
        const smooth =
          settings.effect !== 'none' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
        el.scrollBy({
          top: direction * Math.max(60, el.clientHeight - line * size),
          behavior: smooth ? 'smooth' : 'instant',
        })
        return
      }
    }
    const dest = stepPage(point.index, chapters.length, pageRef.current, direction)
    if (!dest) {
      message(direction === 1 ? '已读完本书' : '已经是第一页')
      return
    }
    if (dest.index !== point.index) {
      jump(dest.index, dest.page === -1 ? 1 : 0)
      return
    }
    transition(direction)
    showPage(dest.page, pageRef.current.pages)
    sync(true)
  }
  function toggleMark() {
    const marks = state.marks
    const existing = marks.find((m) => m.id === markedId)
    const anchor = paged ? text.current!.firstVisible(pane.current!, true) : (state.anchor ?? 0)
    const snippet = text.current!.excerpt(anchor) || chapter.title
    sync(
      true,
      existing
        ? marks.filter((m) => m.id !== existing.id)
        : [...marks, { index: state.index, ratio: state.ratio, anchor, snippet, id: uid() }],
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
  const mark = !!markedId
  const found = useMemo(() => {
    if (panel !== 'index' || indexTab !== '目录') return []
    const term = query.trim()
    return chapters
      .map((c, i) => ({ title: c.title, i }))
      .filter((c) => c.title.includes(term) || chapters[c.i].text.includes(term))
  }, [chapters, panel, indexTab, query])
  return (
    <dialog
      className={'reader paper-' + theme + (tools ? ' tools-open' : '')}
      ref={reader}
      aria-label={book.title}
      onCancel={(e) => {
        e.preventDefault()
        if (panel) show('')
        else exit()
      }}
      onKeyDown={(e) => {
        if (
          panel ||
          e.target instanceof HTMLInputElement ||
          e.altKey ||
          e.ctrlKey ||
          e.metaKey ||
          e.shiftKey ||
          window.getSelection()?.toString()
        )
          return
        if (e.key === 'Enter' && e.target === pane.current) {
          e.preventDefault()
          toggleTools()
          return
        }
        if (
          ['ArrowRight', 'ArrowLeft', 'PageUp', 'PageDown'].includes(e.key) ||
          (paged && ['ArrowUp', 'ArrowDown'].includes(e.key))
        ) {
          e.preventDefault()
          flip(['ArrowRight', 'ArrowDown', 'PageDown'].includes(e.key) ? 1 : -1)
        }
      }}
    >
      <h1 className="reader-chapter" inert={tools}>
        <button onClick={toggleTools} aria-label={chapter.title + '，显示阅读工具栏'} title="显示阅读工具栏">
          {chapter.title}
        </button>
      </h1>
      <header
        inert={!tools}
        onFocus={(e) => setKeyboardTools(e.target.matches(':focus-visible'))}
        onBlur={() => setKeyboardTools(false)}
      >
        <button className="icon" aria-label="返回书架" onClick={exit}>
          <ArrowLeft />
        </button>
        <strong>{book.title}</strong>
        <button className="icon" aria-label="目录与书签" onClick={openIndex}>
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
      <div className="reader-stage">
        <section
          className={'reader-scroll' + (paged ? ' paged' : '')}
          tabIndex={0}
          ref={pane}
          aria-label="阅读正文"
          aria-description="轻点正文中央或按回车键显示或收起工具栏"
          {...events}
          onScroll={
            paged
              ? undefined
              : (e) => {
                  if (restoredScroll.current === e.currentTarget.scrollTop) return
                  restoredScroll.current = null
                  setTools(false)
                  sync()
                }
          }
          style={{ '--reading-size': size + 'px', '--reading-line': line } as CSSProperties}
        >
          <div className="reader-leaf">
            <div className="reader-window">
              <article ref={body} key={point.index}>
                {paragraphs}
                {!paged && (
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
                )}
              </article>
            </div>
          </div>
        </section>
      </div>
      <footer>
        <span className="reader-detail" aria-hidden={!tools}>
          {point.index + 1} / {chapters.length} 章
          {paged && ' · ' + (view.page + 1) + ' / ' + view.pages + ' 页'}
        </span>
        <button
          className="reader-progress"
          aria-label={'阅读进度 ' + state.progress + '%，打开目录与书签'}
          onClick={openIndex}
        >
          {state.progress}%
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
          <div className="chapter-links">
            <button disabled={point.index === 0} onClick={() => jump(point.index - 1)}>
              <ChevronLeft />
              上一章
            </button>
            <span>
              {point.index + 1} / {chapters.length} 章
            </span>
            <button disabled={point.index === chapters.length - 1} onClick={() => jump(point.index + 1)}>
              下一章
              <ChevronRight />
            </button>
          </div>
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
              <p className="hint">轻点正文中央，再点右上角的书签图标，记下当前阅读位置。</p>
            ) : (
              state.marks.map((m) => (
                <div className="row" key={m.id}>
                  <button
                    className="list-action grow"
                    onClick={() => jump(m.index, m.ratio, undefined, m.anchor)}
                  >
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
        <Modal title="阅读设置" onClose={() => show('')} className="reading-preferences">
          <div className="stack reader-settings">
            <div className="stack turn-settings">
              <TurnSettings settings={settings} />
            </div>
            <div className="stack type-settings">
              <div
                className={'reading-sample paper-' + theme}
                role="group"
                aria-label="排版预览"
                style={{ fontSize: size, lineHeight: line }}
              >
                <span>{chapter.text.trim().slice(0, 120)}</span>
              </div>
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
              <div role="group" aria-label="阅读纸张" className="paper-options">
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

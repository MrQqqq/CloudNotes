import { useMemo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  shelf,
  trashShelf,
  loadChapters,
  loadIllustrations,
  insertBook,
  removeBook,
  trashBook,
  restoreBook,
  saveBook,
  type Book,
  type Point,
} from './bookShelf'
import {
  BookOpen,
  CloudUpload,
  CloudCheck,
  RefreshCw,
  LibraryBig,
  HardDrive,
  Globe,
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
  Check,
  BookOpenText,
  FolderSearch,
  Files,
} from 'lucide-react'
import {
  HighlightToolbar,
  HighlightsDrawer,
  ReadingStatsPanel,
  ReaderStatsModal,
  ReaderTools,
  TtsBar,
  followParagraph,
  renderChapterText,
  useBookHighlights,
  useReadingClock,
} from './ebookUi'
import { dropBookHighlights } from './ebookHighlights'
import { forgetBookStats } from './ebookStats'
import {
  bookPickerAccept,
  bookFormatList,
  bookFileSupported,
  maxBook,
  readBook,
  chapterMatches,
  type Novel,
  type Chapter,
} from './bookFormat'
import { uid, NetworkError } from './data'
import { platform, readNativeBooks, restoreAppChrome, scanNativeFolder, setNativeChrome } from './native'
import { Modal, errorMsg } from './ui'
import { useTurnSettings, TurnSettings } from './TurnSettings'
import { readingFaceCss, readingFaceIds, readingFaces, readReadingFace, type ReadingFace } from './readerFonts'
import { usePageTurn } from './usePageTurn'
import {
  indexText,
  columnOf,
  pageAtRatio,
  stepPage,
  watchReadingArea,
  type Step,
  type View,
} from './pageTurn'
import './books.css'
import { CloudShelf } from './cloudShelf'
import { pickProgress, syncProgress, uploadBook } from './libraryClient'
import { applyChapterMarks, renderChapterHtml, type Illustrations } from './ebookIllustrations'
import { ShelfSyncBar, useShelfAutoSync } from './ebookAutoSync.tsx'
import './ebookIllustrations.css'
import { LocalTrash } from './bookTrash'
import './bookTrash.css'
import './styles/polish.css'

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
export function Books({
  space,
  login,
  focusId,
}: {
  space: string
  login: () => void
  focusId?: string
}) {
  const [tab, view] = useState('本机书架')
  const working = useRef(false)
  const [notice, say] = useState('')
  const [updateKey, bump] = useState(0)
  const statusRef = useRef<HTMLParagraphElement>(null)
  async function perform(task: (show: (s: string) => void) => Promise<void>) {
    if (working.current) return
    working.current = true
    wait('正在连接书库…')
    report('')
    say('')
    try {
      await task(wait)
    } catch (e) {
      report(
        e instanceof DOMException && e.name === 'QuotaExceededError'
          ? '本机空间不足，无法缓存电子书'
          : (e as Error).message || '操作未完成，请重试',
      )
    } finally {
      working.current = false
      wait('')
    }
  }
  function backup(b: Book) {
    if (
      !b.cloudId &&
      !confirm('将《' + b.title + '》的章节正文、进度和书签上传到当前账号的私人书库？请保留原始文件。')
    )
      return
    void perform(async (show) => {
      if (b.cloudId) {
        const book = await syncProgress(space, b, true)
        say(
          book.pending
            ? '仍保留两端进度，下次可再次同步'
            : book.cloudId
              ? '已同步进度和书签'
              : '云端书籍已移除，已保留本机副本',
        )
      } else say(await uploadBook(space, b, show))
      await refresh()
    })
  }
  const [books, set] = useState<Book[]>([]),
    [trashed, setTrashed] = useState<Book[]>([]),
    [reading, open] = useState<{ book: Book; chapters: Chapter[]; illustrations?: Illustrations } | null>(null)
  const autoSync = useShelfAutoSync(space, !reading, () => void refresh())
  const [loading, wait] = useState(''),
    [query, search] = useState(''),
    [issue, report] = useState('')
  const [filter, pick] = useState('全部')
  const [dragging, drag] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const [candidates, chooseFiles] = useState<File[]>([])
  const [pickedFiles, pickFiles] = useState<Set<number>>(new Set())
  useEffect(() => {
    if (!reading && (issue || loading)) statusRef.current?.scrollIntoView({ block: 'nearest' })
  }, [issue, !!loading, !!reading])
  async function refresh() {
    set(await shelf(space))
    setTrashed(await trashShelf(space))
  }
  useEffect(() => {
    let live = true
    async function retry() {
      if (reading || working.current) return
      const local = await shelf(space)
      if (!live) return
      set(local)
      setTrashed(await trashShelf(space))
      const pending = local.filter((b) => b.pending && b.cloudId)
      if (!pending.length || space === 'guest') return
      if (!navigator.onLine) {
        say('已保存到本机，联网后会尝试同步')
        return
      }
      let failed = false,
        conflict = false
      for (const book of pending) {
        if (!live || working.current) return
        try {
          await syncProgress(space, book, false)
        } catch (e) {
          failed = true
          if (e instanceof NetworkError && e.status === 409) conflict = true
          if (e instanceof NetworkError && !e.status) break
        }
      }
      if (!live || working.current) return
      set(await shelf(space))
      bump((v) => v + 1)
      say(
        conflict
          ? '另一台设备已有新进度，请到本机书架点击「进度待同步」选择保留哪一份'
          : failed
            ? '进度已保存在本机，可在本机书架重试同步'
            : '本机阅读记录已更新',
      )
    }
    const load = () => void retry().catch(() => report('本机书架暂时无法打开'))
    load()
    window.addEventListener('online', load)
    return () => {
      live = false
      window.removeEventListener('online', load)
    }
  }, [space, !!reading])
  async function read(book: Book, restart = false) {
    try {
      if (book.cloudId && navigator.onLine) {
        try {
          book = await syncProgress(space, book, true)
        } catch {
          say('暂时无法同步，已打开本机副本')
        }
      }
      if (restart) book = { ...book, index: 0, ratio: 0, anchor: 0 }
      const chapters = await loadChapters(space, book.id)
      if (!chapters) {
        await refresh()
        return report('未找到正文，请重新导入')
      }
      report('')
      open({ book, chapters, illustrations: await loadIllustrations(space, book.id) })
    } catch {
      report('本机书架暂时无法读取')
    }
  }
  useEffect(() => {
    if (!focusId) return
    let live = true
    void shelf(space).then((list) => {
      const book = list.find((item) => item.id === focusId)
      if (live && book) void read(book)
    })
    return () => {
      live = false
    }
  }, [focusId, space])
  function queueFiles(list: FileList | File[]) {
    const files = Array.from(list)
    const valid = files.filter((file) => bookFileSupported(file) && file.size <= maxBook)
    const tooLarge = files.filter((file) => file.size > maxBook).length
    const unsupported = files.length - valid.length - tooLarge
    if (!valid.length) {
      report(
        tooLarge
          ? '没有可导入的文件。单个电子书不能超过 200 MB。'
          : '没有找到可导入的电子书文件。',
      )
      return
    }
    if (tooLarge || unsupported)
      say(
        '已筛选 ' +
          valid.length +
          ' 个文件' +
          (tooLarge ? `，跳过 ${tooLarge} 个超过 200 MB 的文件` : '') +
          (unsupported ? `，跳过 ${unsupported} 个不支持的文件` : ''),
      )
    chooseFiles(valid)
    pickFiles(new Set(valid.map((_, index) => index)))
  }
  async function importFiles(files: File[]) {
    if (loading || !files.length) return
    view('本机书架')
    chooseFiles([])
    pickFiles(new Set())
    say('')
    report('')
    wait(`正在准备导入 ${files.length} 本电子书…`)
    const imported: { book: Book; chapters: Chapter[]; illustrations?: Illustrations }[] = []
    const failed: string[] = []
    let existing = await shelf(space)
    try {
      for (const [index, file] of files.entries()) {
        wait(`正在解析第 ${index + 1}/${files.length} 本电子书…`)
        try {
          const novel = await readBook(file)
          const known = existing.find(
            (book) => book.title === novel.title && book.kind === novel.kind && book.author === novel.author,
          )
          if (known) {
            if (files.length === 1 && confirm('书架里已有同名书。确定后会保留旧书并导入一份副本，取消则打开旧书。')) {
              // Continue below and create a separate copy.
            } else {
              if (files.length === 1) {
                await read(known)
                return
              }
              failed.push(file.name + '（书架已有同名书）')
              continue
            }
          }
          const book = await insertBook(space, uid(), novel)
          existing = [book, ...existing]
          imported.push({ book, chapters: novel.chapters, illustrations: novel.illustrations })
          await new Promise((ok) => setTimeout(ok, 0))
        } catch (error) {
          const message = error instanceof Error ? error.message : '格式无法识别'
          failed.push(file.name + '（' + message + '）')
        }
      }
      await refresh()
      search('')
      pick('全部')
      if (imported.length) open(imported[0])
      if (failed.length)
        report(
          `已导入 ${imported.length} 本` +
            `，${failed.length} 个文件未导入：` +
            failed.slice(0, 3).join('、') +
            (failed.length > 3 ? ' 等' : ''),
        )
      else say(`已导入 ${imported.length} 本电子书`)
    } catch (error) {
      report(error instanceof Error ? error.message : '批量导入未完成')
    } finally {
      wait('')
    }
  }
  async function add(file?: File) {
    if (!file) {
      await importFiles([])
      view('本机书架')
      const novel = example
      const book = await insertBook(space, uid(), novel)
      await refresh()
      open({ book, chapters: novel.chapters, illustrations: novel.illustrations })
      return
    }
    await importFiles([file])
  }
  async function remove(book: Book) {
    if (book.pending && !confirm('这本书尚有未同步的进度或书签。继续移入回收站将丢弃本机更改。是否继续？')) return
    if (!confirm('将《' + book.title + '》移入回收站？进度和书签会保留 30 天，原始文件不受影响。')) return
    await trashBook(space, book.id)
    await refresh()
  }
  async function restore(book: Book) {
    await restoreBook(space, book.id)
    await refresh()
    say('已恢复《' + book.title + '》')
  }
  async function purge(book: Book) {
    if (!confirm('永久删除《' + book.title + '》？此操作无法恢复，需要重新导入原文件。')) return
    await removeBook(space, book.id)
    await dropBookHighlights(space, book.id)
    await forgetBookStats(space, book.id)
    await refresh()
  }
  const recent = books[0]
  const shown = books.filter(
    (b) =>
      (b.title + ' ' + b.author).toLowerCase().includes(query.trim().toLowerCase()) &&
      (filter === '全部' || (filter === '已读完' ? b.progress === 100 : b.progress < 100)),
  )
  const upload = (
    <div className="row wrap book-import-actions">
      <button className="primary" disabled={!!loading} onClick={() => input.current?.click()}>
        <Upload />
        选择电子书
      </button>
      <button
        className="soft"
        disabled={!!loading}
        onClick={() => {
          if (platform === 'Android') {
            void perform(async (show) => {
              show('正在读取文件夹…')
              const files = await scanNativeFolder()
              if (!files) return
              if (files.length) queueFiles(files)
              else report('这个文件夹里没有可导入的电子书。')
            })
            return
          }
          folderInput.current?.click()
        }}
      >
        <FolderSearch />
        扫描文件夹
      </button>
    </div>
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
        queueFiles(e.dataTransfer.files)
      }}
    >
      <div className="page-title row between">
        <h1>
          <BookOpen />
          电子书
        </h1>
        {upload}
      </div>
      {space !== 'guest' && <ShelfSyncBar space={space} status={autoSync} />}
      <input
        type="file"
        disabled={!!loading}
        hidden
        accept={bookPickerAccept}
        multiple
        ref={input}
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          e.target.value = ''
          void (async () => {
            const copied = platform === 'Android' ? await readNativeBooks().catch(() => []) : []
            if (copied.length) queueFiles(copied)
            else if (files.length) queueFiles(files)
            else if (platform === 'Android') report('没有读到所选文件，请改从「下载」目录重新选择。')
          })()
        }}
      />
      <input
        type="file"
        hidden
        multiple
        accept={bookPickerAccept}
        ref={folderInput}
        {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
        onChange={(e) => {
          const files = Array.from(e.target.files || [])
          e.target.value = ''
          if (files.length) queueFiles(files)
        }}
      />
      <nav className="shelf-nav" aria-label="电子书视图">
        {(
          [
            ['本机书架', HardDrive],
            ['回收站', Trash2],
            ['在线找书', Globe],
            ['私人书库', LibraryBig],
          ] as const
        ).map(([name, Icon]) => (
          <button
            key={name}
            aria-pressed={tab === name}
            disabled={!!loading}
            onClick={() => {
              view(name)
              report('')
              say('')
            }}
          >
            <Icon aria-hidden="true" />
            {name}
          </button>
        ))}
      </nav>
      {(issue || loading || notice) && (
        <p ref={statusRef} role="status" className={'shelf-status' + (issue ? ' error' : '')}>
          {issue || loading || notice}
        </p>
      )}
      {tab === '回收站' ? (
        <LocalTrash
          books={trashed}
          busy={!!loading}
          restore={(book) => void restore(book).catch(errorMsg)}
          purge={(book) => void purge(book).catch(errorMsg)}
        />
      ) : tab !== '本机书架' ? (
        <CloudShelf
          key={tab}
          updateKey={updateKey}
          online={tab === '在线找书'}
          space={space}
          read={read}
          busy={!!loading}
          login={login}
          local={books}
          refresh={refresh}
          perform={perform}
          importFile={() => input.current?.click()}
        />
      ) : (
        <>
          {recent ? (
            <div className="reading-banner">
              <Cover book={recent} />
              <div className="grow">
                <small>
                  {recent.progress === 100 ? '已读完' : '上次读到'} · {recent.progress}%
                </small>
                <h2>{recent.title}</h2>
                <p>{recent.chapter}</p>
                <progress
                  className="reading-meter"
                  aria-label="上次阅读进度"
                  max={100}
                  value={recent.progress}
                />
                <button
                  className="primary"
                  disabled={!!loading}
                  onClick={() => void perform(async () => read(recent, recent.progress === 100))}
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
                <p>导入 MOBI、EPUB、PDF 等电子书，自动记住上次读到的地方。</p>
                <button className="primary" disabled={!!loading} onClick={() => void add()}>
                  试读《灯塔来信》
                  <ChevronRight />
                </button>
              </div>
              <img className="reading-art" src="/reading.svg" alt="" />
            </div>
          )}
          <ReadingStatsPanel space={space} books={books} />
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
              <article key={book.id} className={space === 'guest' ? 'surface' : 'surface cloud-linked'}>
                <button
                  className="novel-card"
                  disabled={!!loading}
                  onClick={() => void perform(async () => read(book))}
                >
                  <Cover book={book} />
                  <span className="grow">
                    <strong>{book.title}</strong>
                    <small>
                      {book.author || book.kind} · {book.count} {book.kind === 'PDF' ? '段' : '章'}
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
                  disabled={!!loading}
                  aria-label={'移除 ' + book.title}
                  onClick={() => void remove(book).catch(errorMsg)}
                >
                  <Trash2 />
                </button>
                {space !== 'guest' && (
                  <button
                    className={'book-backup' + (book.pending ? ' awaiting' : '')}
                    disabled={!!loading}
                    title={book.pending ? '点击合并进度。右键可选择保留本机或云端副本。' : undefined}
                    onClick={() => backup(book)}
                    onContextMenu={(e) => {
                      if (!book.cloudId || !book.pending) return
                      e.preventDefault()
                      const local = confirm('保留本机进度和书签并同步到云端？取消后可再选择云端副本。')
                      void perform(async () => {
                        if (local) await pickProgress(space, book, 'local')
                        else if (confirm('改用云端进度和书签？')) await pickProgress(space, book, 'cloud')
                        await refresh()
                      })
                    }}
                  >
                    {book.cloudId ? book.pending ? <RefreshCw /> : <CloudCheck /> : <CloudUpload />}
                    {book.cloudId
                      ? book.pending
                        ? '进度待同步 · 点击合并'
                        : '已存入 · 同步进度'
                      : '存入私人书库'}
                  </button>
                )}
              </article>
            ))}
            <button className="book-add" disabled={!!loading} onClick={() => input.current?.click()}>
              <Plus />
              <span className="phone">{books.length ? '导入新书' : '添加第一本书'}</span>
              <span className="desktop">点击或拖入电子书</span>
            </button>
          </div>
          {books.length > 0 && !shown.length && <p className="hint">没有符合条件的书籍。</p>}
          <p className="shelf-note">
            阅读时轻点正文中央可显示或收起工具栏。支持 {bookFormatList}，单本最多 200
            MB。EPUB 与 HTML 会保留插图、标题、引用、列表和强调。PDF 按原页码分段，扫描页需先识别文字。
            {space === 'guest'
              ? '当前书架仅在本机。登录后可在自己的账号中导入并上传电子书。'
              : '导入的书籍仅在本机，点击「存入私人书库」后才会上传。'}
            请保留原文件。
            {platform === 'Android'
              ? ' 系统选书器的「文档」分类可能不列出 .mobi。请用「选择电子书」打开「下载」后直接点选；扫描文件夹时请选择下载目录以外的普通文件夹。'
              : ''}
          </p>
        </>
      )}
      {reading && (
        <Reader
          {...reading}
          space={space}
          close={(b) => {
            set((prev) => [b, ...prev.filter((x) => x.id !== b.id)])
            open(null)
            if (b.pending) say('已保存到本机，等待同步')
          }}
        />
      )}
      {candidates.length > 0 && (
        <Modal
          title="选择要导入的电子书"
          wide
          className="book-import-dialog"
          onClose={() => {
            chooseFiles([])
            pickFiles(new Set())
          }}
        >
          <p className="hint">
            已找到 {candidates.length} 个可导入文件，可多选后一次导入。单本文件上限 200 MB。
          </p>
          <div className="book-import-list">
            {candidates.map((file, index) => (
              <label className="book-import-row" key={file.name + file.lastModified + index}>
                <input
                  type="checkbox"
                  checked={pickedFiles.has(index)}
                  onChange={() =>
                    pickFiles((current) => {
                      const next = new Set(current)
                      if (next.has(index)) next.delete(index)
                      else next.add(index)
                      return next
                    })
                  }
                />
                <span className="grow">
                  <strong title={file.webkitRelativePath || file.name}>{file.webkitRelativePath || file.name}</strong>
                  <small>{(file.size / 1024 / 1024).toFixed(1)} MB</small>
                </span>
              </label>
            ))}
          </div>
          <div className="form-actions">
            <span className="hint">已选择 {pickedFiles.size} 个文件</span>
            <button
              className="primary"
              disabled={!pickedFiles.size}
              onClick={() => void importFiles(candidates.filter((_, index) => pickedFiles.has(index)))}
            >
              <Files />
              导入选中文件
            </button>
          </div>
        </Modal>
      )}
    </section>
  )
}

function Reader({
  book,
  chapters,
  illustrations,
  space,
  close,
}: {
  book: Book
  chapters: Chapter[]
  illustrations?: Illustrations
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
  const [face, setFace] = useState<ReadingFace>(readReadingFace(localStorage.getItem('cn-face-reader')))
  const [theme, paper] = useState<Theme>(
    (localStorage.getItem('cn-paper') as Theme) ||
      (document.documentElement.dataset.theme === 'dark' ? 'night' : 'paper'),
  )
  const [state, update] = useState(book),
    [status, message] = useState('')
  const last = useRef(book),
    timer = useRef(0)
  const chapter = chapters[point.index]
  const sectionLabel = book.kind === 'PDF' ? chapter.title : `${point.index + 1} / ${chapters.length} 章`
  const { highlights, reload: reloadHighlights } = useBookHighlights(space, book.id)
  const [speaking, setSpeaking] = useState<number>()
  useReadingClock(space, book.id, state.progress, true)
  const formatted = chapter.html ? renderChapterHtml(chapter.html, illustrations, chapter.title) : ''
  const paragraphs = useMemo(
    () => (formatted ? null : renderChapterText(chapter.text, highlights, point.index, point.hit, speaking)),
    [chapter, formatted, highlights, point.hit, point.index, speaking],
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
  useLayoutEffect(() => {
    if (!formatted || !body.current) return
    const marks: { start: number; end: number; className: string; id?: string }[] = highlights
      .filter((item) => item.index === point.index)
      .map((item) => ({ start: item.start, end: item.end, className: 'hl-' + item.color, id: item.id }))
    if (point.hit) {
      const at = chapter.text.indexOf(point.hit)
      if (at >= 0) marks.push({ start: at, end: at + point.hit.length, className: 'search-hit' })
    }
    applyChapterMarks(body.current, chapter.text, marks)
  }, [formatted, highlights, point.hit, point.index, chapter.text])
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
    if (!el?.clientHeight || !el.clientWidth || !text.current || laidOut.current !== point) return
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
      pending: !!last.current.cloudId,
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
  const leaving = useRef(false)
  async function exit() {
    if (leaving.current) return
    leaving.current = true
    clearTimeout(timer.current)
    try {
      const copy = last.current
      const ok = await saveBook(space, copy)
      if (!ok) message('本机书架已更新，请重新打开这本书')
      close(copy)
    } catch {
      leaving.current = false
      message('无法保存进度，请检查本机空间')
    }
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
      if (!leaving.current) save()
      document.removeEventListener('visibilitychange', hide)
      el.close()
      document.body.style.overflow = old
      restoreAppChrome()
    }
  }, [])
  useLayoutEffect(() => {
    const dialog = reader.current
    if (!dialog) return
    const color = getComputedStyle(dialog).getPropertyValue('--sheet').trim() || '#faf3e4'
    const meta = document.querySelector('meta[name=theme-color]')
    if (meta) meta.setAttribute('content', color)
    setNativeChrome(color, theme === 'night')
  }, [theme])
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
  const layoutKey = useRef('')
  useLayoutEffect(() => {
    const paneEl = pane.current!
    let timer = 0
    let primed = false
    function apply() {
      if (!paneEl.clientHeight || !paneEl.clientWidth) return
      // A chapter opened while the view is hidden still needs its own target
      // when it gets a real viewport, not the previous chapter's position.
      const changed = point !== laidOut.current
      const key = [point.index, size, line, face, paged, paneEl.clientWidth, paneEl.clientHeight].join(':')
      if (!changed && key === layoutKey.current) return
      layoutKey.current = key
      if (changed) {
        text.current = indexText(body.current!, chapter.title.length)
        laidOut.current = point
        select('')
      } else reset()
      layout(changed ? point : last.current, changed ? point.hit : undefined)
    }
    function reflow() {
      if (!primed) {
        primed = true
        apply()
        return
      }
      clearTimeout(timer)
      timer = window.setTimeout(apply, 90)
    }
    const stopWatching = watchReadingArea(reader.current!, paneEl, reflow)
    const fontsLoaded = () => reflow()
    document.fonts?.addEventListener('loadingdone', fontsLoaded)
    return () => {
      stopWatching()
      clearTimeout(timer)
      document.fonts?.removeEventListener('loadingdone', fontsLoaded)
    }
  }, [size, line, face, paged, point])
  function jump(index: number, ratio = 0, hit?: string, anchor?: number) {
    if (index < 0 || index >= chapters.length) return
    if (panel) reset()
    else if (index !== point.index) transition(index > point.index ? 1 : -1)
    setTools(false)
    show('')
    go({ index, ratio, hit, anchor })
  }
  function flip(direction: Step) {
    if (
      panel ||
      window.getSelection()?.toString() ||
      !pane.current?.clientHeight ||
      !pane.current.clientWidth
    )
      return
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
      const text =
        selected && pane.current?.contains(selected.anchorNode)
          ? selected.toString().trim().slice(0, 5000)
          : ''
      if (text) select(text)
      else if (!(document.activeElement instanceof HTMLElement && document.activeElement.closest('.highlight-toolbar')))
        select('')
    }
    document.addEventListener('selectionchange', pick)
    return () => document.removeEventListener('selectionchange', pick)
  }, [])
  const mark = !!markedId
  const found = useMemo(() => {
    if (panel !== 'index' || indexTab !== '目录') return []
    const term = query.trim()
    return chapterMatches(chapters, term)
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
        <ReaderTools onHighlights={() => show('highlights')} onStats={() => show('stats')} />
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
          style={
            {
              '--reading-size': size + 'px',
              '--reading-line': line,
              '--reading-face': readingFaceCss(face),
            } as CSSProperties
          }
        >
          <div className="reader-leaf">
            <div className="reader-window">
              <article ref={body} key={point.index}>
                {formatted ? <div className="reader-html" dangerouslySetInnerHTML={{ __html: formatted }} /> : paragraphs}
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
                      : (book.kind === 'PDF' ? '下一段 · ' : '下一章 · ') + chapters[point.index + 1]?.title}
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
          {sectionLabel}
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
      <HighlightToolbar
        space={space}
        book={book}
        chapterIndex={point.index}
        chapterText={chapter.text}
        chapterTitle={chapter.title}
        article={body.current}
        quote={quote}
        onSaved={(text) => {
          message(text)
          void reloadHighlights()
        }}
        onClear={() => select('')}
      />
      <TtsBar
        chapterText={chapter.text}
        chapterIndex={point.index}
        chapterCount={chapters.length}
        onParagraph={(index) => {
          setSpeaking(index)
          const paragraph = body.current?.querySelector('[data-para="' + index + '"]')
          if (paged && paragraph && body.current) {
            const pages = pageRef.current.pages
            showPage(columnOf(body.current, paragraph.getBoundingClientRect(), pages), pages)
            sync(true)
          } else followParagraph(body.current, index)
        }}
        onNextChapter={() => jump(point.index + 1)}
        onNotice={message}
      />
      {panel === 'index' && (
        <Modal title="目录与书签" onClose={() => show('')}>
          <div className="chapter-links">
            <button disabled={point.index === 0} onClick={() => jump(point.index - 1)}>
              <ChevronLeft />
              {book.kind === 'PDF' ? '上一段' : '上一章'}
            </button>
            <span>{sectionLabel}</span>
            <button disabled={point.index === chapters.length - 1} onClick={() => jump(point.index + 1)}>
              {book.kind === 'PDF' ? '下一段' : '下一章'}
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
                    onClick={() => jump(c.i, 0, c.hit)}
                  >
                    <span className="grow">
                      {c.title}
                      {c.hit && <small>正文匹配</small>}
                    </span>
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
      {panel === 'highlights' && (
        <HighlightsDrawer
          space={space}
          book={book}
          chapters={chapters}
          highlights={highlights}
          onClose={() => show('')}
          onJump={(index, start) => {
            const item = highlights.find((entry) => entry.index === index && entry.start === start)
            jump(index, 0, item?.text.slice(0, 40))
          }}
          onChanged={reloadHighlights}
          onNotice={message}
        />
      )}
      {panel === 'stats' && <ReaderStatsModal space={space} books={[state]} onClose={() => show('')} />}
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
                style={{ fontSize: size, lineHeight: line, ['--reading-face' as string]: readingFaceCss(face) }}
              >
                <span>{chapter.text.trim().slice(0, 120)}</span>
              </div>
              <div role="group" aria-label="阅读字体" className="face-options">
                {readingFaceIds.map((id) => (
                  <button
                    key={id}
                    aria-pressed={face === id}
                    style={{ fontFamily: readingFaces[id].css }}
                    onClick={() => {
                      setFace(id)
                      localStorage.setItem('cn-face-reader', id)
                    }}
                  >
                    {readingFaces[id].label}
                  </button>
                ))}
              </div>
              <small>楷体使用应用内的霞鹜文楷。缺少所选字体时会使用替代字体。</small>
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

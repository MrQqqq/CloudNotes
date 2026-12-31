import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  BookOpen,
  Cloud,
  CloudDownload,
  CloudUpload,
  ExternalLink,
  FileUp,
  LoaderCircle,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react'
import {
  cacheBook,
  getBook,
  library,
  onlineBook,
  onlineSearch,
  trashCloud,
  restoreCloud,
  purgeCloud,
  type Library,
  type Listing,
  type RecordInfo,
  type Results,
} from './libraryClient'
import { CloudTrash } from './bookTrash'
import './bookTrash.css'
import { native } from './native'
import { type Book } from './bookShelf'
import './cloudShelf.css'

const size = (n: number) => (n < 1048576 ? Math.ceil(n / 1024) + ' KiB' : (n / 1048576).toFixed(1) + ' MiB')
type Props = {
  space: string
  updateKey: number
  online: boolean
  local: Book[]
  busy: boolean
  refresh: () => Promise<void>
  read: (b: Book) => Promise<void>
  perform: (task: (report: (s: string) => void) => Promise<void>) => Promise<void>
  login: () => void
  importFile: () => void
}
function External({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target={native ? undefined : '_blank'} rel="noopener noreferrer">
      {children}
      <ArrowUpRight aria-hidden="true" />
    </a>
  )
}
function Jacket({ id, kind, title }: { id: number; kind: string; title: string }) {
  return (
    <span aria-hidden="true" className={'novel-cover ink-' + (id % 4)}>
      <small>{kind}</small>
      <b>{title}</b>
      <BookOpen />
    </span>
  )
}
export function CloudShelf({
  space,
  online,
  updateKey,
  local,
  busy,
  login,
  refresh,
  read,
  perform,
  importFile,
}: Props) {
  const [list, set] = useState<Library>()
  const [error, fail] = useState('')
  const [term, query] = useState('')
  const [found, results] = useState<Results>()
  const [page, go] = useState(1)
  const retryPage = useRef(1)
  const [loading, wait] = useState(false)
  const [searching, lookup] = useState(false)
  const [notice, hint] = useState('')
  const [lang, filter] = useState('全部')
  const searchSeq = useRef(0),
    requestId = useRef(0)
  const guest = space === 'guest'
  const clean = term.trim()
  const target = 'https://zh.z-library.sk/'
  const books = list?.books ?? []
  const isLocal = (id: string) => local.find((b) => b.cloudId === id)
  const used = books.reduce((n, b) => n + b.bytes, 0)
  async function reload() {
    if (guest) return
    const i = ++requestId.current
    wait(true)
    fail('')
    try {
      const value = await library(space)
      if (requestId.current === i) set(value)
    } catch (e) {
      if (requestId.current === i)
        fail(
          (e as Error).message === '未找到接口'
            ? '请把 CloudNotes 服务端升级到 2.3 后再使用书库。'
            : (e as Error).message,
        )
    } finally {
      if (requestId.current === i) wait(false)
    }
  }
  useEffect(() => {
    void reload()
    const active = () => {
      if (!document.hidden) void reload()
    }
    window.addEventListener('online', active)
    document.addEventListener('visibilitychange', active)
    return () => {
      requestId.current++
      searchSeq.current++
      window.removeEventListener('online', active)
      document.removeEventListener('visibilitychange', active)
    }
  }, [space, online ? 0 : updateKey])
  async function find(n: number) {
    if (!clean || guest || !online || busy || searching) return
    const i = ++searchSeq.current
    retryPage.current = n
    lookup(true)
    hint('')
    try {
      const result = await onlineSearch(space, clean, n)
      if (i !== searchSeq.current) return
      results(result)
      go(n)
    } catch (e) {
      if (i === searchSeq.current) hint((e as Error).message)
    } finally {
      if (i === searchSeq.current) lookup(false)
    }
  }
  function reset(v: string) {
    searchSeq.current++
    lookup(false)
    query(v)
    results(undefined)
    hint('')
    go(1)
  }
  function match(...values: string[]) {
    return values.join(' ').toLocaleLowerCase().includes(clean.toLocaleLowerCase())
  }
  const curated = (list?.featured || []).filter((b) => match(b.title, b.author, b.alias || ''))
  const publicBooks = [
    ...new Map([...(page === 1 ? curated : []), ...(found?.books ?? [])].map((x) => [x.id, x])).values(),
  ]
  const visible = publicBooks.filter(
    (b) => lang === '全部' || (lang === '中文' ? b.lang === 'zh' : b.lang === 'en'),
  )
  const privateBooks = books.filter((b) => match(b.title, b.author))
  async function download(remote?: RecordInfo, pick?: Listing) {
    await perform(async (report) => {
      const record = remote ? await getBook(space, remote.id) : await onlineBook(space, pick!.id, report)
      try {
        const localBook = await cacheBook(space, record, report)
        await refresh()
        await read(localBook)
      } finally {
        void reload()
      }
    })
  }
  function remove(book: RecordInfo) {
    if (!confirm('将《' + book.title + '》移入私人书库回收站？已下载的本机副本仍会保留。')) return
    void perform(async (report) => {
      report('正在移入回收站…')
      await trashCloud(space, book)
      await refresh()
      await reload()
    })
  }
  function restore(book: RecordInfo) {
    void perform(async (report) => {
      report('正在恢复…')
      await restoreCloud(space, book)
      await reload()
    })
  }
  function purge(book: RecordInfo) {
    if (!confirm('永久删除《' + book.title + '》的云端正文和进度？此操作无法恢复。')) return
    void perform(async () => {
      await purgeCloud(space, book)
      await reload()
    })
  }
  function action(b?: RecordInfo, pick?: Listing) {
    const cached = b && isLocal(b.id)
    return (
      <button
        className={cached ? 'soft' : 'primary'}
        disabled={busy}
        onClick={() => (cached ? void perform(async () => read(cached)) : void download(b, pick))}
      >
        {cached ? <BookOpen /> : <CloudDownload />}
        {cached ? '打开阅读' : b ? '下载到本机' : '下载并阅读'}
      </button>
    )
  }
  return (
    <div className="cloud-shelf">
      <div className="cloud-hero">
        <div className="cloud-intro">
          <div>
            <h2>{online ? '找一本好书' : '我的私人书库'}</h2>
            <p>
              {online
                ? guest
                  ? '输入书名或作者，可跳转到外部网站搜索。登录后还能一键下载公开书源的电子书。'
                  : '精选书目可按书名或作者筛选。下载后保存到私人书库，并在本机提供离线阅读。'
                : '登录同一账号的设备可以按需下载，退出阅读时同步进度和书签。'}
            </p>
          </div>
          {!guest && (
            <button
              className="icon"
              aria-label="刷新书库"
              title="刷新书库"
              disabled={busy || loading}
              onClick={() => void reload()}
            >
              <RefreshCw />
            </button>
          )}
        </div>
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            void find(1)
          }}
        >
          <label className="cloud-query">
            <Search aria-hidden="true" />
            <input
              aria-label={online ? '搜索公开书源' : '搜索私人书库'}
              placeholder={online ? '输入书名或作者，如 西游记、鲁迅' : '书名或作者'}
              type="search"
              value={term}
              maxLength={100}
              onChange={(e) => reset(e.target.value)}
            />
          </label>
          {online && !guest && (
            <button className="primary" disabled={!clean || searching || busy}>
              {searching ? <LoaderCircle className="shelf-wait" /> : <Search />}在线搜索
            </button>
          )}
        </form>
        {online
          ? !guest && (
              <small>点击在线搜索会将关键词发送给 Gutendex。中文书名可尝试繁体，外文作者可用英文。</small>
            )
          : list && (
              <div className="cloud-quota">
                <Cloud />
                <span>
                  {books.length} 本 · {size(used)} / {size(list.limit)}
                </span>
                <progress aria-label="书库空间" value={used} max={list.limit} />
              </div>
            )}
      </div>
      {online && (
        <div className="source-row surface">
          <ExternalLink aria-hidden="true" />
          <div className="grow">
            <strong>Z-Library 网页入口</strong>
            <p>将有权使用的 MOBI、EPUB、PDF 等电子书下载到本机后导入。站点可能暂时无法访问。</p>
          </div>
          <div className="source-actions">
            <External href={target}>打开网站</External>
            {clean && <External href={target + 's/' + encodeURIComponent(clean)}>站外搜索</External>}
            <button className="soft" disabled={busy} onClick={importFile}>
              <FileUp />
              导入文件
            </button>
          </div>
        </div>
      )}
      {guest ? (
        <div className="cloud-empty surface">
          <Cloud />
          <h3>登录后使用私人书库和公开书源</h3>
          <p>访客书架里的书籍会留在本机。请在登录后导入希望跨端阅读的书籍。</p>
          <button className="primary" onClick={login}>
            登录或注册
          </button>
        </div>
      ) : (
        <>
          {(error || notice) && (
            <div className="cloud-warning" role="alert">
              {error || notice}
              {!error && notice && clean && (
                <External
                  href={'https://www.gutenberg.org/ebooks/search/?query=' + encodeURIComponent(clean)}
                >
                  在 Project Gutenberg 搜索
                </External>
              )}
              <button
                className="text-btn"
                onClick={() => (error ? void reload() : void find(retryPage.current))}
                disabled={loading || searching}
              >
                重试
              </button>
            </div>
          )}
          {(loading || searching) && (
            <p className="hint" role="status">
              {loading ? '正在刷新书库…' : '正在检索更多书目…'}
            </p>
          )}
          {online && list && (
            <>
              <div className="source-title">
                <h3>
                  {found ? '搜索结果' : clean ? '精选匹配' : '精选书目'} · {visible.length}
                </h3>
                <div className="source-filters">
                  {['全部', '中文', '英文'].map((x) => (
                    <button
                      key={x}
                      className={lang === x ? 'soft' : ''}
                      aria-pressed={lang === x}
                      onClick={() => filter(x)}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </div>
              <div className="cloud-grid">
                {visible.map((pick) => {
                  const existing = books.find((b) => b.source === pick.id)
                  return (
                    <article key={pick.id} className="surface">
                      <Jacket id={pick.id} kind={pick.lang.toUpperCase() + ' · TXT'} title={pick.title} />
                      <div className="grow">
                        <h3>{pick.title}</h3>
                        <p>{pick.author || '作者不详'}</p>
                        <External href={'https://www.gutenberg.org/ebooks/' + pick.id}>
                          Project Gutenberg
                        </External>
                        {action(existing, pick)}
                      </div>
                    </article>
                  )
                })}
              </div>
              {!visible.length && !searching && (
                <p className="cloud-empty">
                  {!found && clean
                    ? '精选里没有匹配的书。点击「在线搜索」查找更多书目。'
                    : '没有匹配的书目，请切换语言或换一个关键词。'}
                </p>
              )}
              {found && (
                <div className="catalog-pages">
                  <button
                    className="soft"
                    disabled={page === 1 || searching}
                    onClick={() => void find(page - 1)}
                  >
                    上一页
                  </button>
                  <span>第 {page} 页</span>
                  <button
                    className="soft"
                    disabled={!found.more || searching}
                    onClick={() => void find(page + 1)}
                  >
                    下一页
                  </button>
                </div>
              )}
              <p className="shelf-note">
                书目来自 Gutendex 与 Project
                Gutenberg。请按所在地适用的授权范围使用，书籍保留原来源及许可说明。
              </p>
            </>
          )}
          {!online && list && (
            <>
              {!privateBooks.length ? (
                <div className="cloud-empty surface">
                  <CloudUpload />
                  <h3>{clean ? '未找到这本书' : '把想跨端阅读的书放在这里'}</h3>
                  <p>
                    {clean
                      ? '试试书名中的几个字，或清空搜索。'
                      : '在「本机书架」点击书籍下方的「存入私人书库」，也可直接从「在线找书」下载。'}
                  </p>
                </div>
              ) : (
                <div className="cloud-grid">
                  {privateBooks.map((b) => (
                    <article className="surface" key={b.id}>
                      <Jacket id={parseInt(b.id[0], 16)} title={b.title} kind={b.kind} />
                      <div className="grow">
                        <h3>{b.title}</h3>
                        <p>
                          {b.author || '作者不详'} · {b.chapters} 章
                        </p>
                        <small>
                          {size(b.bytes)} · 云端已读 {b.progress}%
                        </small>
                        <div className="cloud-actions">
                          {action(b)}
                          <button
                            className="icon"
                            aria-label={'从私人书库移除 ' + b.title}
                            disabled={busy}
                            onClick={() => remove(b)}
                          >
                            <Trash2 />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
              <CloudTrash books={list?.trash ?? []} busy={busy} restore={restore} purge={purge} />
              <p className="shelf-note">
                仅保存可阅读的正文、章节、进度和书签。请自行保留原始文件。移入回收站不会删除设备上的离线副本。
              </p>
            </>
          )}
        </>
      )}
    </div>
  )
}

import { useState, useEffect } from 'react'
import { Copy, ArrowLeft, ExternalLink, Eye, Clock3 } from 'lucide-react'
import QRCode from 'qrcode'
import { serviceOrigin } from './native'
import {
  api,
  call,
  flush,
  current,
  when,
  notify,
  visibleTitle,
  type Share,
  type Item,
  type Version,
  versions,
  put,
} from './data'
import { makeSnapshot } from '../shared/model.mjs'
import { Modal, Preview, Submit, Empty, errorMsg } from './ui'
const linkOf = (token: string) => serviceOrigin + '/s/' + token
export function PublicPage({ token }: { token: string }) {
  const [data, set] = useState<any>(),
    [error, msg] = useState('')
  useEffect(() => {
    let live = true
    const load = () =>
      call('read/' + encodeURIComponent(token))
        .then((s) => {
          if (live) {
            set(s)
            msg('')
            document.title = s.body.title + ' · CloudNotes'
          }
        })
        .catch((e) => {
          if (live) {
            set(null)
            msg(e.message)
          }
        })
    load()
    const timer = setInterval(load, 30000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [token])
  return (
    <main className="published">
      <div className="paper">
        <div className="row between">
          <a href="/" className="brand">
            <img src="/logo.svg" alt="" />
            CloudNotes
          </a>
          <span className="badge">
            <Eye />
            只读分享
          </span>
        </div>
        {data ? (
          <article>
            <h1>{data.body.title}</h1>
            <p className="muted published-meta">
              <Clock3 />
              发布于 {when(data.stamp)} · 有效至 {when(data.expires)}
            </p>
            <hr />
            <Preview {...data.body} />
          </article>
        ) : (
          <Empty title={error || '正在读取分享…'} />
        )}
      </div>
    </main>
  )
}
export function ShareLink({ value }: { value: Share }) {
  const [qr, set] = useState('')
  const url = linkOf(value.token)
  useEffect(() => {
    QRCode.toDataURL(url, { width: 140, margin: 1 }).then(set)
  }, [url])
  return (
    <div className="share-link">
      <div className="row">
        <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label="分享链接" />
        <button
          className="soft"
          onClick={() =>
            navigator.clipboard
              ? navigator.clipboard
                  .writeText(url)
                  .then(() => notify('已复制链接'))
                  .catch(() => notify('请选中链接手动复制'))
              : notify('请选中链接手动复制')
          }
        >
          <Copy />
          复制
        </button>
        <a className="icon" target="_blank" href={url} rel="noreferrer" aria-label="打开链接">
          <ExternalLink />
        </a>
      </div>
      {['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname) ? (
        <p className="warning">当前链接仅限本机打开。其他设备需要可访问的服务地址。</p>
      ) : (
        <div className="row">
          {qr && <img src={qr} width={112} alt="分享二维码" />}
          <span>扫码阅读 · 无需注册</span>
        </div>
      )}
    </div>
  )
}
export function ShareDialog({ item, close }: { item: Item; close: () => void }) {
  const [days, setDays] = useState(7),
    [hide, setHide] = useState(false),
    [share, setShare] = useState<Share>(),
    [ready, setReady] = useState(false)
  const preview = makeSnapshot(item, hide)
  useEffect(() => {
    api<Share[]>('shares')
      .then((list) => {
        const s = list.find((x) => x.id === item.id)
        setShare(s)
        setHide(!!s?.hidden)
        setReady(true)
      })
      .catch(errorMsg)
  }, [item.id])
  async function send() {
    await flush()
    const entry = current().entries[item.id]
    if (!entry || entry.item.body !== item.body || entry.item.title !== item.title)
      throw Error('原稿刚发生变化，请关闭后重新预览')
    const published = await api<Share>('share', { id: item.id, seq: entry.seq, days, hide })
    setShare(published)
    notify('已发布只读版本')
  }
  return (
    <Modal title="只读分享" onClose={close} wide>
      {share && (
        <div className="share-info">
          <div className="between row">
            <span>已发布 · {when(share.expires)} 到期</span>
            <button
              className="danger text-btn"
              onClick={async () => {
                if (confirm('撤回后，原链接将无法再次访问。'))
                  try {
                    await api('revoke', { token: share.token })
                    setShare(undefined)
                    notify('已撤回分享')
                  } catch (e) {
                    errorMsg(e)
                  }
              }}
            >
              撤回分享
            </button>
          </div>
          <ShareLink value={share} />
        </div>
      )}
      <p className="hint">
        任何拿到链接的人都能阅读。后续修改仅自己可见，直到你再次发布。撤回无法取回对方已保存的内容。
      </p>
      <div className="between row wrap">
        <label className="check">
          <input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />
          隐藏清单行
        </label>
        <select aria-label="有效期" value={days} onChange={(e) => setDays(+e.target.value)}>
          {[1, 7, 30].map((x) => (
            <option key={x} value={x}>
              {x} 天有效
            </option>
          ))}
        </select>
      </div>
      <div className="snapshot">
        <small>本次发布预览</small>
        <h2>{preview.title}</h2>
        <Preview {...preview} />
      </div>
      {ready ? (
        <Submit label={share ? '更新当前链接的内容' : '发布并生成链接'} action={send} />
      ) : (
        <p className="hint">请保持联网，正在读取分享记录…</p>
      )}
    </Modal>
  )
}
export function History({ item, close }: { item: Item; close: () => void }) {
  const [list, set] = useState<Version[]>([]),
    [selected, select] = useState<Item>(),
    [err, msg] = useState('')
  const cloud = !!current().account
  useEffect(() => {
    if (cloud)
      api<Version[]>('history/' + item.id)
        .then(set)
        .catch((e) => msg(e.message))
    else versions(item.id).then((v) => set(v.map((i, n) => ({ seq: n, stamp: i.time, device: '本机' }))))
  }, [item.id, cloud])
  return (
    <Modal title="历史版本" onClose={close} wide>
      {selected ? (
        <>
          <div className="between row">
            <button className="soft" onClick={() => select(undefined)}>
              <ArrowLeft />
              返回版本列表
            </button>
            <button
              className="primary"
              onClick={() => {
                if (confirm('恢复后将保留当前版本，关联提醒需重新设置。')) {
                  void put(
                    { ...selected, deleted: 0, tasks: selected.tasks.map((t) => ({ ...t, at: 0 })) },
                    true,
                  )
                  notify('已恢复为新的当前版本')
                  close()
                }
              }}
            >
              恢复此版本
            </button>
          </div>
          <div className="snapshot">
            <h2>{visibleTitle(selected)}</h2>
            <Preview {...selected} />
          </div>
        </>
      ) : (
        <>
          <p className="hint">
            {cloud
              ? '保留近 30 天内最近 100 个已同步版本。'
              : '本机按编辑时间保留近 30 天最多 15 份修改前快照。'}
          </p>
          {list.length ? (
            list.map((v, i) => (
              <button
                key={v.seq}
                className="list-action"
                onClick={async () => {
                  try {
                    select(
                      cloud
                        ? await api('history/' + item.id + '/' + v.seq)
                        : (await versions(item.id))[v.seq],
                    )
                  } catch (e) {
                    errorMsg(e)
                  }
                }}
              >
                <span>
                  {when(v.stamp)} · {v.device}
                </span>
                {cloud && i === 0 ? '最近同步' : '查看'}
              </button>
            ))
          ) : (
            <Empty title={err || '暂无历史版本'} />
          )}
        </>
      )}
    </Modal>
  )
}

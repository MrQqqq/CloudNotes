import { useEffect, useState, useId, type InputHTMLAttributes } from 'react'
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Palette,
  Cloud,
  Download,
  Upload,
  Smartphone,
  Share2,
  LockKeyhole,
  LogOut,
  Mail,
  ChevronRight,
  Globe,
} from 'lucide-react'
import {
  current,
  useWorkspace,
  when,
  api,
  call,
  signIn,
  signOut,
  notify,
  visibleTitle,
  localEntries,
  importGuest,
  decline,
  type Share,
  flush,
  pending,
} from './data'
import { Modal, Submit, Empty } from './ui'
import { backup, chooseFile, inspectBackup, restoreItems, type BackupPreview } from './files'
import { formatBytes, restoreShelfBackup } from './ebookBackup'
import type { BackupItem } from './importDoc'
import type { ShelfBackup } from './ebookTypes'
import { ShareLink } from './share'
import QRCode from 'qrcode'
import { native, platform, serviceOrigin, serviceHost, selectServer } from './native'

function PasswordInput({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId()
  const [show, reveal] = useState(false)
  return (
    <div className="password-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <input {...props} id={id} type={show ? 'text' : 'password'} />
        <button
          type="button"
          className="icon"
          aria-label={show ? '隐藏密码' : '显示密码'}
          aria-controls={id}
          onClick={() => reveal(!show)}
        >
          {show ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  )
}
function ServerForm() {
  const [url, U] = useState(serviceOrigin)
  const s = useWorkspace()
  if (s.account)
    return (
      <div className="stack">
        <strong>{serviceHost}</strong>
        <p>同步完成后退出账号，即可更换服务地址。</p>
      </div>
    )
  return (
    <Submit
      label="连接并重新打开"
      action={async () => {
        if (s.saving || s.storageError) throw Error('请先保存本机修改')
        if (pending().length && !confirm('还有 ' + pending().length + ' 条未同步修改。更换服务前请先导出备份。继续？'))
          return
        if (
          /^http:\/\//i.test(url.trim()) &&
          !confirm('此局域网使用明文传输，密码和内容可能被看到。确认使用可信 Wi-Fi 上的测试账号？')
        )
          return
        await selectServer(url)
        location.reload()
      }}
    >
      <p>不登录也能在本机写笔记。需要跨端同步时，填写自己的 CloudNotes 服务地址。</p>
      <label>
        同步服务地址
        <input
          required
          value={url}
          type="url"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => U(e.target.value)}
          placeholder="https://notes.example.com"
        />
      </label>
      <p className="hint">
        电脑登录后，在「设置 → 连接手机」开启临时连接。连接同一
        Wi-Fi，输入二维码下方的完整地址。也可使用已部署的 HTTPS 地址。
      </p>
      {platform === 'macOS' && <p className="hint">在本机运行服务时，可填写 http://127.0.0.1:4178</p>}
      <p className="hint">连接后重新打开应用，再登录账号。本机记录会保留，是否移入账号由你决定。</p>
    </Submit>
  )
}

function CodeInput({ email, code, update }: { email: string; code: string; update: (v: string) => void }) {
  const [label, set] = useState('发送验证码')
  return (
    <div className="stack">
      <div className="row">
        <input
          placeholder="6 位邮件验证码"
          aria-label="验证码"
          autoComplete="one-time-code"
          inputMode="numeric"
          required
          maxLength={6}
          value={code}
          onChange={(e) => update(e.target.value)}
        />
        <button
          className="soft"
          type="button"
          onClick={async () => {
            try {
              await call('code', { email })
              set('已发送')
            } catch (e) {
              set((e as Error).message)
            }
          }}
        >
          获取验证码
        </button>
      </div>
      <small>{label}</small>
    </div>
  )
}
export function Auth({ close }: { close: () => void }) {
  const s = useWorkspace()
  const [mode, change] = useState<'login' | 'register' | 'reset'>('login')
  const [email, E] = useState(s.account?.email || ''),
    [password, P] = useState(''),
    [code, C] = useState(''),
    [access, A] = useState('')
  const [choose, configure] = useState(false)
  if (native && (!serviceOrigin || choose))
    return (
      <Modal title="连接同步服务" className="access-dialog" onClose={close}>
        <div className="auth-art">
          <img src="/logo.svg" alt="" />
          <div>
            <b>CloudNotes</b>
            <p>连接电脑或云端</p>
          </div>
        </div>
        <ServerForm />
      </Modal>
    )
  return (
    <Modal title={mode === 'reset' ? '重设密码' : '登录与注册'} className="access-dialog" onClose={close}>
      <div className="auth-art">
        <img src="/logo.svg" alt="" />
        <div>
          <b>CloudNotes</b>
          <p>在同一服务的手机与电脑间同步</p>
        </div>
      </div>
      {s.temporaryLan && <p className="warning">临时局域网连接未加密。请用电脑上创建的测试账号登录。</p>}
      {!s.temporaryLan && mode !== 'reset' && (
        <div className="switch full">
          <button aria-pressed={mode === 'login'} onClick={() => change('login')}>
            登录
          </button>
          <button aria-pressed={mode === 'register'} onClick={() => change('register')}>
            注册
          </button>
        </div>
      )}
      <Submit
        label={mode === 'login' ? '登录' : mode === 'reset' ? '设置新密码并登录' : '创建账号'}
        action={async () => {
          await signIn({ mode, email, password, code, access })
          close()
          notify('已登录 ' + email)
        }}
      >
        <label>
          邮箱
          <input
            autoComplete="email"
            type="email"
            placeholder="name@example.com"
            required
            value={email}
            onChange={(e) => E(e.target.value)}
          />
        </label>
        <PasswordInput
          key={mode}
          label={mode === 'reset' ? '新密码' : '密码'}
          minLength={8}
          maxLength={128}
          required
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
          placeholder="至少 8 位"
          value={password}
          onChange={(e) => P(e.target.value)}
        />
        {mode === 'register' && s.invite && (
          <label>
            邀请码
            <input required value={access} onChange={(e) => A(e.target.value)} />
          </label>
        )}
        {s.verify && mode !== 'login' && <CodeInput email={email} code={code} update={C} />}
        {!s.verify && mode === 'register' && (
          <p className="hint">此服务未启用邮件验证。邮箱仅用作账号名，请妥善保存密码，当前无法用邮件找回。</p>
        )}
      </Submit>
      {!s.temporaryLan && s.verify && mode !== 'register' && (
        <button className="text-btn" onClick={() => change(mode === 'reset' ? 'login' : 'reset')}>
          {mode === 'reset' ? '返回登录' : '忘记密码'}
        </button>
      )}
      <small className="hint">当前服务 · {serviceHost}</small>
      {native && !s.account && (
        <button className="text-btn" onClick={() => configure(true)}>
          更换服务地址
        </button>
      )}
    </Modal>
  )
}
export function Merge() {
  const s = useWorkspace()
  const [count, set] = useState('计算中')
  useEffect(() => {
    localEntries('guest').then((list) =>
      set(
        list.length +
          ' 条记录，约 ' +
          (new Blob([JSON.stringify(list)]).size / 1024 / 1024).toFixed(2) +
          ' MB',
      ),
    )
  }, [])
  return (
    <Modal title="同步本机内容" onClose={decline}>
      <p className="hint">
        本机空间有 {count}。确认后将移入 {s.account?.email}，服务端确认前保留原件。
      </p>
      <Submit
        label="确认移入账号"
        action={async () => {
          await importGuest()
          notify('迁移完成')
        }}
      />
      <button className="list-action" onClick={decline}>
        暂留本机，退出账号后可查看
      </button>
    </Modal>
  )
}
type Device = { id: string; device: string; last: number; push: number }
type LanState = { choices: { ip: string; name: string }[]; active: null | { url: string; expires: number } }
function ConnectPhone() {
  const [info, update] = useState<LanState>(),
    [ip, choose] = useState(''),
    [qr, setQr] = useState(''),
    [error, msg] = useState('')
  useEffect(() => {
    let live = true
    const load = () =>
      api<LanState>('lan')
        .then((data) => {
          if (live) {
            update(data)
            choose((ip) => ip || data.choices[0]?.ip || '')
          }
        })
        .catch((e) => msg(e.message))
    void load()
    const timer = setInterval(load, 10000)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [])
  const active = info?.active
  useEffect(() => {
    if (active) QRCode.toDataURL(active.url, { width: 200, margin: 2 }).then(setQr)
    else setQr('')
  }, [active?.url])
  return (
    <div className="stack">
      <p>让手机与这台电脑连接同一个可信的家庭 Wi-Fi。电脑保持运行，手机用同一个账号登录。</p>
      <p className="warning">
        临时连接使用明文
        HTTP，同网段设备可访问登录页，网络中的其他人可能看到密码和内容。仅用于测试，请使用独立测试密码和非敏感文档。
      </p>
      {error && <div className="error">{error}</div>}
      {!info ? null : active ? (
        <>
          <div style={{ textAlign: 'center' }}>
            {qr && <img alt="手机打开 CloudNotes" width={184} src={qr} />}
            <p>
              <strong>{active.url}</strong>
            </p>
            <small>用手机浏览器扫码 · {when(active.expires)} 自动关闭</small>
            <p className="hint">已安装 CloudNotes 客户端时，请在「连接电脑或云端」填写上面的地址。</p>
          </div>
          <Submit
            label="立即关闭临时连接"
            className="soft"
            action={async () => {
              update(await api('lan', { ip: null }))
            }}
          />
        </>
      ) : info.choices.length ? (
        <Submit
          label="开启 1 小时临时连接"
          action={async () => {
            if (confirm('确定在所选局域网开放 1 小时？此连接未加密。')) update(await api('lan', { ip }))
          }}
        >
          <label>
            选择电脑的无线或有线网络
            <select value={ip} onChange={(e) => choose(e.target.value)}>
              {info.choices.map((c) => (
                <option value={c.ip} key={c.ip}>
                  {c.name} · {c.ip}
                </option>
              ))}
            </select>
          </label>
        </Submit>
      ) : (
        <p>未找到可用的局域网，请先连接家庭 Wi-Fi。</p>
      )}
      <small>系统防火墙或路由器隔离可能阻止手机访问。完整安装和离线启动请使用部署包配置 HTTPS。</small>
    </div>
  )
}
export async function enablePush() {
  if (!('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window))
    throw Error('此环境仅支持应用内提醒。请用 HTTPS 安装到主屏幕后再试。')
  if ((await Notification.requestPermission()) !== 'granted') throw Error('没有通知权限，保留应用内提醒')
  const reg = await navigator.serviceWorker.ready
  const key = current().vapid
  if (!key) throw Error('未连接到提醒服务')
  const bytes = Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
  const sub =
    (await reg.pushManager.getSubscription()) ||
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes }))
  await api('notifications', { subscription: sub.toJSON() })
}
export function Settings({
  close,
  login,
  design,
}: {
  close: () => void
  login: () => void
  design: () => void
}) {
  const s = useWorkspace()
  const [tab, set] = useState('账户与设置'),
    [devices, D] = useState<Device[]>([]),
    [shares, S] = useState<Share[]>([]),
    [error, msg] = useState('')
  const [password, P] = useState(''),
    [next, N] = useState(''),
    [code, C] = useState(''),
    [email, E] = useState(''),
    [guest, G] = useState(0)
  const [preview, setPreview] = useState<{ items: BackupItem[]; preview: BackupPreview; shelf?: ShelfBackup } | null>(
    null,
  )
  const [ownedRooms, setOwnedRooms] = useState<{ title: string; people: number }[]>([])
  const root = '账户与设置'
  const go = (name: string) => {
    set(name)
    msg('')
    P('')
    N('')
    C('')
    if (name === root) setPreview(null)
  }
  const load = () => {
    if (s.account)
      Promise.all([
        api<Device[]>('devices'),
        api<Share[]>('shares'),
        api<{ rooms: { title: string; role: string; people: number }[] }>('team'),
      ])
        .then(([dev, sh, team]) => {
          D(dev)
          S(sh)
          setOwnedRooms(team.rooms.filter((room) => room.role === 'owner'))
        })
        .catch((e) => msg(e.message))
    localEntries('guest').then((list) => G(list.length))
  }
  useEffect(load, [])
  const btn = (title: string, icon: React.ReactNode, fn?: () => void) => (
    <button className="list-action" onClick={() => (fn ? fn() : go(title))}>
      {icon}
      <span className="grow">{title}</span>
      <ChevronRight />
    </button>
  )
  const askErase = async () => {
    if (
      !confirm(
        (pending().length ? '还有 ' + pending().length + ' 条未同步修改会一起失去。' : '') +
          '永久删除此账号、私人书库、全部同步文档和外链？此操作无法恢复。' +
          (ownedRooms.length
            ? ' 你创建的 ' +
              ownedRooms.length +
              ' 篇协作文档会交给其他成员继续保留；没有其他成员的文档会一起删除。'
            : ''),
      )
    )
      return
    await signOut(password)
    close()
  }
  return (
    <Modal title={tab} className={tab === root ? 'settings-home' : 'settings-detail'} onClose={close}>
      {tab !== root && (
        <button className="text-btn" onClick={() => go(root)}>
          <ArrowLeft />
          返回设置
        </button>
      )}
      {tab === root && (
        <>
          <div className="auth-art">
            <img src="/logo.svg" alt="" />
            <div className="grow">
              <b>{s.account?.email || '本机空间'}</b>
              <p>
                {s.account
                  ? '此服务 · ' + serviceHost
                  : native
                    ? '内容保存在本机，卸载前请导出备份'
                    : '内容保存在当前浏览器，清除网站数据会丢失'}{' '}
              </p>
            </div>
          </div>
          {(!s.account || s.expired) && (
            <button className="primary fill" onClick={login}>
              {native && !serviceOrigin ? '连接电脑或云端' : '登录或注册'}
            </button>
          )}
          <h3 className="settings-label">工作空间</h3>
          {btn('外观与首页封面', <Palette />, design)}
          {s.account && !s.expired && (
            <>
              {guest > 0 &&
                btn('导入本机的 ' + guest + ' 条记录', <Cloud />, async () => {
                  if (confirm('将本机空间移入当前账号？'))
                    try {
                      await importGuest()
                      load()
                    } catch (e) {
                      msg((e as Error).message)
                    }
                })}
              {s.desktop && btn('连接手机', <Smartphone />)}
              {btn('设备与提醒', <Smartphone />)}
              {btn('我的分享', <Share2 />)}
              {!s.temporaryLan && (
                <>
                  {btn('修改密码', <LockKeyhole />)}
                  {btn('更换邮箱', <Mail />)}
                </>
              )}
            </>
          )}
          <h3 className="settings-label">数据与设备</h3>
          {btn('导出完整备份', <Download />, () => void backup())}
          <small>个人备份包含笔记、书架目录、划线批注和阅读统计。章节正文仍保存在本机书架或私人书库。</small>
          {btn('从备份导入', <Upload />, async () => {
            try {
              setPreview(await inspectBackup(await chooseFile('.json')))
              go('导入预检')
            } catch (e) {
              msg((e as Error).message)
            }
          })}
          {native
            ? s.account || serviceOrigin
              ? btn('同步服务地址', <Globe />)
              : null
            : btn('安装到主屏幕', <Globe />)}
          {s.account && (
            <>
              <h3 className="settings-label">账号操作</h3>
              {btn('退出登录', <LogOut />, async () => {
                try {
                  if (
                    confirm(
                      (pending().length ? '还有 ' + pending().length + ' 条未同步修改。退出后这些本机更改会被清除。' : '') +
                        '退出后清除此设备上的已同步副本，云端保留。',
                    )
                  ) {
                    await signOut()
                    close()
                  }
                } catch (e) {
                  msg((e as Error).message)
                }
              })}
              {!s.expired && !s.temporaryLan && (
                <button className="danger text-btn" onClick={() => go('注销账号')}>
                  注销账号
                </button>
              )}
            </>
          )}
          <p className="hint">CloudNotes 2.5.0 · 当前空间 {Object.keys(s.entries).length} 条记录</p>
        </>
      )}
      {tab === '导入预检' && preview && (
        <div className="stack">
          <p>
            将新增 {preview.preview.count} 条记录，其中文档 {preview.preview.docs}、备忘 {preview.preview.memos}、文件夹{' '}
            {preview.preview.folders}、计划 {preview.preview.tasks}、图片 {preview.preview.images}。
          </p>
          <p>
            文件大小 {formatBytes(preview.preview.bytes)}。书架目录 {preview.preview.books} 本，划线与批注{' '}
            {preview.preview.highlights} 条，阅读统计 {preview.preview.statsDays} 天
            {preview.preview.shelfBytes ? '，书架部分 ' + formatBytes(preview.preview.shelfBytes) : ''}。
          </p>
          <p className="hint">已有内容保留。不会恢复外链或开启旧提醒。重复导入会再生成副本。书架进度会写回本机已有的同名书籍。</p>
          {preview.preview.titles.length ? (
            <ul>
              {preview.preview.titles.map((title) => (
                <li key={title}>{title}</li>
              ))}
            </ul>
          ) : (
            <p className="hint">这份备份没有文档或备忘标题。</p>
          )}
          <button
            className="primary"
            onClick={async () => {
              try {
                const n = await restoreItems(preview.items)
                if (preview.shelf) await restoreShelfBackup(current().space, preview.shelf)
                close()
                notify('已导入 ' + n + ' 条记录')
              } catch (e) {
                msg((e as Error).message)
              }
            }}
          >
            确认导入
          </button>
        </div>
      )}
      {tab === '同步服务地址' && <ServerForm />}
      {tab === '连接手机' && <ConnectPhone />}
      {tab === '安装到主屏幕' && (
        <div className="stack">
          <h3>手机与电脑共用一个服务</h3>
          <p>
            iPhone 用 Safari 打开，点分享菜单中的「添加到主屏幕」。安卓用 Chrome
            的「安装应用」或「添加到主屏幕」。
          </p>
          <p className="hint">
            完整安装、离线启动和系统推送需要 HTTPS 或本机 localhost。手机不能用电脑的 localhost 地址。
          </p>
          <strong>{location.origin}</strong>
          {s.apk && (
            <a className="primary" download href="/downloads/CloudNotes.apk">
              下载 Android 安装包
            </a>
          )}
        </div>
      )}
      {tab === '设备与提醒' && (
        <>
          <p className="hint">
            {native
              ? platform + ' 版本支持应用内提醒，系统推送可在已安装的 HTTPS 网页版中开启。'
              : '只向一台主设备发送系统推送。选择此设备将替换原设备。未开启时，应用打开期间仍会显示到点提醒。'}
          </p>
          {devices.map((d) => (
            <div className="list-action" key={d.id}>
              <div className="grow">
                <b>
                  {d.device} {d.id === s.account?.sid ? ' · 本机' : ''}
                </b>
                <small>
                  {when(d.last)} {d.push ? ' · 主提醒设备' : ''}
                </small>
              </div>
              {d.id !== s.account?.sid ? (
                <button
                  className="soft"
                  onClick={async () => {
                    try {
                      await api('drop', { id: d.id })
                      load()
                    } catch (e) {
                      msg((e as Error).message)
                    }
                  }}
                >
                  退出
                </button>
              ) : native ? null : (
                <button
                  className="soft"
                  onClick={async () => {
                    try {
                      if (d.push) await api('notifications', { subscription: null })
                      else await enablePush()
                      load()
                    } catch (e) {
                      msg((e as Error).message)
                    }
                  }}
                >
                  {d.push ? '关闭推送' : '启用推送'}
                </button>
              )}
            </div>
          ))}
        </>
      )}
      {tab === '我的分享' &&
        (shares.length ? (
          shares.map((sh) => (
            <div className="share-info" key={sh.token}>
              <div className="row between">
                <b>{s.entries[sh.id] ? visibleTitle(s.entries[sh.id].item) : '分享文档'}</b>
                <button
                  className="danger text-btn"
                  onClick={async () => {
                    if (confirm('撤回此链接？')) {
                      try {
                        await api('revoke', { token: sh.token })
                        load()
                      } catch (e) {
                        msg((e as Error).message)
                      }
                    }
                  }}
                >
                  撤回
                </button>
              </div>
              <ShareLink value={sh} />
              <small>{when(sh.expires)} 到期</small>
            </div>
          ))
        ) : (
          <Empty title="还没有有效的分享链接" />
        ))}
      {['修改密码', '更换邮箱', '注销账号'].includes(tab) && (
        <Submit
          label={tab}
          className={tab === '注销账号' ? 'primary destructive' : 'primary'}
          action={async () => {
            if (tab === '注销账号') return askErase()
            await flush()
            await api('account', {
              action: tab === '修改密码' ? 'change' : 'email',
              password,
              next,
              email,
              code,
            })
            location.reload()
          }}
        >
          {tab === '注销账号' && (
            <p className="warning">
              {pending().length ? '还有 ' + pending().length + ' 条未同步修改。' : ''}
              注销后将永久删除所有同步资料。请先导出备份。
              {ownedRooms.length > 0 && (
                <>
                  {' '}
                  你创建的协作文档会先移交给其他已加入成员，任务、评论和历史会保留。
                  <ul>
                    {ownedRooms.map((room) => (
                      <li key={room.title + room.people}>
                        {room.title} · {room.people} 人
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </p>
          )}
          <PasswordInput
            label="当前密码"
            required
            autoComplete="current-password"
            value={password}
            onChange={(e) => P(e.target.value)}
          />
          {tab === '修改密码' && (
            <PasswordInput
              label="新密码"
              required
              minLength={8}
              autoComplete="new-password"
              value={next}
              onChange={(e) => N(e.target.value)}
            />
          )}
          {tab === '更换邮箱' && (
            <>
              <label>
                新邮箱
                <input type="email" required value={email} onChange={(e) => E(e.target.value)} />
              </label>
              {s.verify && <CodeInput email={email} code={code} update={C} />}
            </>
          )}
        </Submit>
      )}
      {error && <p className="error">{error}</p>}
    </Modal>
  )
}

import { useState, useEffect } from 'react'
import {
  Users,
  ArrowRight,
  Plus,
  FolderOpen,
  CalendarDays,
  ChevronRight,
  Check,
  UserPlus,
  FilePenLine,
  MessageCircle,
  ClipboardCheck,
  ArchiveRestore,
  Search,
  Circle,
  CircleCheck,
  CircleDashed,
  UserRoundCheck,
  X,
  Cloud,
} from 'lucide-react'
import { api, current, flush, relative, visibleTitle, localDB, type Item } from './data'
import { download } from './files'
import {
  roomDrafts,
  canWrite,
  roles,
  steps,
  late,
  manage,
  type Team,
  type OpenRoom,
  type Work,
} from './teamClient'
import { Modal, Submit, errorMsg } from './ui'
import { Artwork } from './desk'

export function CreateRoom({ source, close, open }: { source?: Item; close: () => void; open: OpenRoom }) {
  const [title, T] = useState(source ? visibleTitle(source) : '')
  return (
    <Modal title={source ? '创建协作副本' : '新建协作文档'} onClose={close}>
      <Submit
        label={source ? '创建独立副本' : '创建并打开'}
        action={async () => {
          if (source) {
            await flush()
            if (!current().entries[source.id]?.seq) throw Error('请先保存原文')
          }
          const result = await api('team', {
            action: 'create',
            title: title.trim(),
            source: source?.id,
            seq: source ? current().entries[source.id].seq : undefined,
          })
          close()
          open({ id: result.id, section: 'people' })
        }}
      >
        <label>
          协作文档名称
          <input
            autoFocus
            maxLength={600}
            value={title}
            onChange={(e) => T(e.target.value)}
            placeholder="例如 春季课程共创计划"
            required
          />
        </label>
        <p className="hint">
          {source
            ? '只复制当前正文和正文引用的图片。个人标签、提醒和历史版本留在原文。后续两份内容独立保存。'
            : '创建后只有你能看到。可以邀请同一服务上的其他账号，共同编辑、评论或查看。'}
        </p>
      </Submit>
    </Modal>
  )
}
export function Progress({ tasks }: { tasks: Work[] }) {
  const done = tasks.filter((t) => t.status === 'done').length
  const total = tasks.length
  const percent = total ? Math.round((100 * done) / total) : 0
  return (
    <div className="team-progress">
      <div className="between">
        <small>{total ? '完成 ' + done + ' / ' + total + ' 项' : '尚未安排任务'}</small>
        <b>{percent}%</b>
      </div>
      <div className="track">
        <div style={{ width: percent + '%' }} />
      </div>
    </div>
  )
}
export function WorkIcon({ work }: { work: Work }) {
  const Icon = work.status === 'todo' ? Circle : work.status === 'doing' ? CircleDashed : CircleCheck
  return <Icon className={'work-status ' + work.status} />
}
export function Assigned({ team, open, compact = false }: { team: Team; open: OpenRoom; compact?: boolean }) {
  const [more, M] = useState(false)
  const tasks = team.mine.filter((t) => t.status !== 'done')
  if (!tasks.length) return null
  return (
    <section className={'surface assigned ' + (compact ? 'compact' : '')}>
      <div className="section-title">
        <h3>
          <UserRoundCheck />
          分配给我 <small>{tasks.length}</small>
        </h3>
        {tasks.length > 3 && (
          <button className="text-btn" onClick={() => M(!more)}>
            {more ? '收起' : '展开全部'}
          </button>
        )}
      </div>
      {tasks.slice(0, more ? undefined : 3).map((w) => (
        <button
          key={w.id}
          className="assigned-line"
          onClick={() => open({ id: w.room, section: 'tasks', task: w.id })}
        >
          <WorkIcon work={w} />
          <div className="grow">
            <b>{w.text}</b>
            <small>
              {team.rooms.find((r) => r.id === w.room)?.title || '未命名'} · {steps[w.status]}
            </small>
          </div>
          <small className={late(w) ? 'warning' : ''}>
            {late(w) ? '已逾期 ' : ''}
            {w.due || '未设日期'}
          </small>
        </button>
      ))}
    </section>
  )
}
function Recovery({ account, open }: { account: string; open: OpenRoom }) {
  const [rows, set] = useState<Awaited<ReturnType<typeof roomDrafts>>>([])
  useEffect(() => {
    void roomDrafts(account).then(set).catch(errorMsg)
  }, [account])
  if (!rows.length) return null
  return (
    <section className="invitations surface">
      <h3>本机未同步草稿</h3>
      <small>
        原窗口打开时会继续同步。如原窗口已关闭，可以先导出 Markdown，再核对云端版本。退出账号将清除本机缓存。
      </small>
      {rows.map(({ id, key, draft, own }) => (
        <div className="row" key={key}>
          <b className="grow">{draft?.title || '未命名'}</b>
          <button
            className="text-btn"
            onClick={() =>
              download('协作草稿.md', draft!.title + '\n\n' + draft!.body, 'text/markdown;charset=utf-8')
            }
          >
            导出
          </button>
          {own ? (
            <button className="soft" onClick={() => open({ id })}>
              继续同步
            </button>
          ) : (
            <button
              className="text-btn danger"
              onClick={async () => {
                if (!confirm('请确认原窗口已关闭且草稿已导出。删除这份本机草稿？')) return
                await (await localDB).delete('meta', key)
                set(await roomDrafts(account))
              }}
            >
              移除
            </button>
          )}
        </div>
      ))}
    </section>
  )
}
export function TeamHub({
  team,
  account,
  login,
  create,
  open,
}: {
  team: Team
  account?: string
  login: () => void
  create: () => void
  open: OpenRoom
}) {
  const [tab, T] = useState('全部'),
    [query, Q] = useState('')
  if (!account)
    return (
      <div className="team-onboard">
        <div className="team-hero">
          <div>
            <span className="team-kicker">
              <Users />
              CloudNotes · 协作空间
            </span>
            <h1>一起写作，一起完成计划</h1>
            <p>在同一篇文档里更新内容、讨论想法，给每一项任务指定负责人和截止日期。</p>
            <button className="primary" onClick={login}>
              登录或注册 <ArrowRight />
            </button>
          </div>
          <img className="team-art" src="/together.svg" alt="" />
        </div>
        <div className="team-features">
          {(
            [
              [FilePenLine, '共同编辑', '手机和电脑同时写，自动合并修改。'],
              [MessageCircle, '讨论与反馈', '引用原文提出问题，回复后标为已解决。'],
              [ClipboardCheck, '任务与进度', '指派成员、跟踪截止日期，在个人计划中查看分工。'],
            ] as const
          ).map(([Icon, label, hint]) => (
            <section className="surface" key={label}>
              <Icon />
              <h3>{label}</h3>
              <p>{hint}</p>
            </section>
          ))}
        </div>
        <div className="team-help">
          <Cloud />
          各成员需登录同一台 CloudNotes 服务。个人文档默认仅自己可见。
        </div>
      </div>
    )
  const mine = team.mine.filter((t) => t.status !== 'done')
  const rooms = team.rooms.filter((r) => !r.pending)
  const visible = rooms.filter(
    (r) =>
      (tab === '已归档'
        ? r.archived
        : !r.archived &&
          (tab === '全部' || (tab === '我创建的' ? r.role === 'owner' : r.role !== 'owner'))) &&
      (r.title + ' ' + r.owner).toLowerCase().includes(query.trim().toLowerCase()),
  )
  async function answer(id: string, accept: boolean) {
    try {
      await manage(id, 'answer', { accept })
      await team.refresh()
      if (accept) open({ id })
    } catch (e) {
      errorMsg(e)
    }
  }
  return (
    <div className="team-hub">
      <div className="page-title">
        <h1>
          <Users />
          协作空间
        </h1>
        <button className="primary" onClick={create}>
          <Plus />
          新建协作文档
        </button>
      </div>
      <div className="team-stats">
        {(
          [
            [FolderOpen, rooms.filter((r) => !r.archived).length, '协作文档'],
            [UserRoundCheck, mine.length, '我的待办'],
            [CalendarDays, mine.filter(late).length, '已逾期'],
            [ClipboardCheck, team.mine.length - mine.length, '我已完成'],
          ] as const
        ).map(([Icon, n, label]) => (
          <div className="surface" key={label}>
            <span>
              <Icon />
            </span>
            <div>
              <b>{n}</b>
              <small>{label}</small>
            </div>
          </div>
        ))}
      </div>
      {team.error && (
        <button className="alert-band" onClick={() => void team.refresh()}>
          {team.error} · 重试
        </button>
      )}
      <Recovery account={account} open={open} />
      {!!team.invitations.length && (
        <section className="surface invitations">
          <h3>
            <UserPlus />
            待接受邀请
          </h3>
          {team.invitations.map((r) => (
            <div className="row" key={r.id}>
              <div className="grow">
                <b>{r.title || '未命名'}</b>
                <small>
                  {r.owner} · {roles[r.role]}
                </small>
              </div>
              <button className="text-btn" onClick={() => answer(r.id, false)}>
                拒绝
              </button>
              <button className="soft" onClick={() => answer(r.id, true)}>
                <Check />
                接受
              </button>
            </div>
          ))}
        </section>
      )}
      <Assigned team={team} open={open} />
      <div className="team-tools">
        <div className="tabs">
          {['全部', '我创建的', '我参与的', '已归档'].map((v) => (
            <button key={v} aria-pressed={tab === v} onClick={() => T(v)}>
              {v}
            </button>
          ))}
        </div>
        <div className="search-input">
          <Search />
          <input
            aria-label="查找协作文档"
            placeholder="查找文档或创建人"
            value={query}
            onChange={(e) => Q(e.target.value)}
          />
          {query && (
            <button aria-label="清空" onClick={() => Q('')}>
              <X />
            </button>
          )}
        </div>
      </div>
      {!team.ready ? (
        <p className="hint">正在载入协作空间…</p>
      ) : !visible.length ? (
        <div className="empty surface">
          <Artwork n={4} />
          <h3>{query ? '没有匹配的协作文档' : tab === '全部' ? '创建第一份协作文档' : '这里还没有文档'}</h3>
          <p>
            {tab === '全部' && !query
              ? '从空白文档开始，或在个人文档的「更多操作」里创建协作副本。'
              : '试试切换分类或搜索词。'}
          </p>
          {tab === '全部' && !query && (
            <button className="text-btn" onClick={create}>
              <Plus />
              开始协作
            </button>
          )}
        </div>
      ) : (
        <div className="team-grid">
          {visible.map((r) => (
            <button
              key={r.id}
              className="surface team-card"
              onClick={async () => {
                if (!r.archived) {
                  open({ id: r.id })
                  return
                }
                if (!confirm('恢复后，原成员可以继续访问。确认恢复？')) return
                try {
                  await manage(r.id, 'archive', { value: false })
                  await team.refresh()
                  T('全部')
                } catch (e) {
                  errorMsg(e)
                }
              }}
            >
              <div className="row between">
                <span className="team-kicker">
                  <Users />
                  {r.people} 位成员
                </span>
                <span className={canWrite(r.role) ? 'tag' : 'chip'}>{roles[r.role]}</span>
              </div>
              <h3>{r.title || '未命名协作文档'}</h3>
              <small>
                {r.owner} · {relative(r.stamp)}
              </small>
              {r.archived ? (
                <span className="text-btn">
                  <ArchiveRestore />
                  恢复文档
                </span>
              ) : (
                <>
                  <Progress tasks={team.tasks.filter((w) => w.room === r.id)} />
                  <span className="text-btn">
                    打开文档
                    <ChevronRight />
                  </span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

import { useState, useEffect } from 'react'
import {
  Plus,
  X,
  UserPlus,
  Trash2,
  CalendarDays,
  Check,
  RotateCcw,
  History,
  Reply,
  CheckCircle2,
  Flag,
  ArrowRight,
  Archive,
  LogOut,
  MessageCircle,
} from 'lucide-react'
import { iso, when, notify } from './data'
import { Modal, Submit, Preview, errorMsg } from './ui'
import { DueField } from './DateControls'
import type { Content } from './teamSync'
import { roles, canWrite, steps, late, orderWork, type Work, type Session, type Role } from './teamClient'
import { Progress, WorkIcon } from './teamHub'
import { TeamHandoff } from './teamHandoff'
import './bookTrash.css'

function TaskForm({ s, item, close }: { s: Session; item?: Work; close: () => void }) {
  const [text, T] = useState(item?.text || '')
  const [due, D] = useState(item?.due || '')
  const [assignee, A] = useState(item?.assignee || '')
  const [status, S] = useState<Work['status']>(item?.status || 'todo')
  const members = s.info.members.filter((m) => !m.pending && canWrite(m.role))
  return (
    <Modal title={item ? '编辑团队任务' : '新建团队任务'} onClose={close} className="team-task-dialog">
      <Submit
        label={item ? '保存任务' : '创建任务'}
        action={async () => {
          if (!text.trim()) throw Error('请填写任务内容')
          await s.command('task', {
            id: item?.id,
            version: item?.version,
            text,
            due,
            status,
            assignee: assignee || null,
          })
          close()
        }}
      >
        <label>
          任务内容
          <input
            autoFocus
            required
            aria-label="团队任务内容"
            maxLength={600}
            placeholder="要一起完成什么？"
            value={text}
            onChange={(e) => T(e.target.value)}
          />
        </label>
        <label>
          负责人
          <select aria-label="负责人" value={assignee} onChange={(e) => A(e.target.value)}>
            <option value="">暂不指派</option>
            {members.map((m) => (
              <option key={m.uid} value={m.uid}>
                {m.email}
                {m.uid === s.account ? '（我）' : ''}
              </option>
            ))}
          </select>
        </label>
        <DueField value={due} change={D} />
        <label>
          任务状态
          <select value={status} onChange={(e) => S(e.target.value as Work['status'])}>
            {Object.entries(steps).map(([v, label]) => (
              <option key={v} value={v}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <div className="row wrap">
          <button type="button" className="chip" onClick={() => A(s.account)}>
            分配给我
          </button>
          <button type="button" className="chip" onClick={() => D(iso())}>
            今天截止
          </button>
          {item && (
            <button
              type="button"
              className="text-btn danger"
              onClick={async () => {
                if (!confirm('删除这项团队任务？所有成员都将看不到它。')) return
                try {
                  await s.command('removeTask', { id: item.id, version: item.version })
                  close()
                } catch (e) {
                  errorMsg(e)
                  s.refresh()
                }
              }}
            >
              <Trash2 />
              删除
            </button>
          )}
        </div>
      </Submit>
    </Modal>
  )
}
export function Tasks({ s, selected }: { s: Session; selected?: string }) {
  const [edit, E] = useState<Work | 'new' | null>(null)
  const [filter, F] = useState('全部')
  const { tasks, members, role } = s.info
  const write = canWrite(role)
  const rows = tasks
    .filter(
      (t) =>
        filter === '全部' ||
        (filter === '分给我'
          ? t.assignee === s.account
          : filter === '已逾期'
            ? late(t)
            : steps[t.status] === filter),
    )
    .sort(orderWork)
  useEffect(() => {
    if (selected && write) E(tasks.find((t) => t.id === selected) || null)
  }, [selected])
  async function move(w: Work) {
    const status = w.status === 'todo' ? 'doing' : w.status === 'doing' ? 'done' : 'todo'
    try {
      await s.command('task', { ...w, status })
    } catch (e) {
      errorMsg(e)
      s.refresh()
    }
  }
  return (
    <div className="team-panel">
      <div className="between">
        <h3>团队任务</h3>
        {write && (
          <button className="text-btn" onClick={() => E('new')}>
            <Plus />
            新任务
          </button>
        )}
      </div>
      <Progress tasks={tasks} />
      <div className="work-filters" role="group" aria-label="筛选团队任务">
        {['全部', '分给我', '已逾期', ...Object.values(steps)].map((v) => (
          <button key={v} className="chip" aria-pressed={filter === v} onClick={() => F(v)}>
            {v}
          </button>
        ))}
      </div>
      {!rows.length && (
        <div className="team-blank">
          <Flag />
          <p>{tasks.length ? '这个分类暂无任务' : '还没有团队任务'}</p>
          {write && !tasks.length && (
            <button onClick={() => E('new')} className="soft">
              添加第一项任务
            </button>
          )}
        </div>
      )}
      {rows.map((w) => {
        const name = members.find((m) => m.uid === w.assignee)?.email
        return (
          <article className={'work-row ' + w.status} key={w.id}>
            <button className="work-title" disabled={!write} onClick={() => E(w)}>
              <WorkIcon work={w} />
              <b>{w.text}</b>
            </button>
            <div className="work-details">
              <small>{w.assignee === s.account ? '我' : name || '未指派'}</small>
              <small className={late(w) ? 'warning' : ''}>
                <CalendarDays />
                {w.due || '未设日期'}
                {late(w) ? ' · 逾期' : ''}
              </small>
            </div>
            <div className="between">
              <span className="status-label">{steps[w.status]}</span>
              {write && (
                <button className="text-btn" onClick={() => move(w)}>
                  {w.status === 'todo' ? '开始任务' : w.status === 'doing' ? '标记完成' : '重新打开'}
                  {w.status === 'doing' ? <Check /> : <ArrowRight />}
                </button>
              )}
            </div>
          </article>
        )
      })}
      {write && edit && <TaskForm s={s} item={edit === 'new' ? undefined : edit} close={() => E(null)} />}
    </div>
  )
}

export function People({ s, exit }: { s: Session; exit: () => void }) {
  const [email, V] = useState(''),
    [role, R] = useState<Role>('editor')
  const owner = s.info.role === 'owner'
  const options = (Object.keys(roles) as Role[])
    .filter((r) => r !== 'owner')
    .map((r) => (
      <option key={r} value={r}>
        {roles[r]}
      </option>
    ))
  async function update(user: string, permission: Role | null) {
    if (!permission && !confirm('确认移除此成员或撤销邀请？已指派的任务将变为未指派。')) return
    if (
      permission &&
      permission !== 'editor' &&
      s.info.tasks.some((w) => w.assignee === user) &&
      !confirm('更改后，这位成员的任务将变为未指派。继续？')
    )
      return
    try {
      await s.command('member', { user, role: permission })
    } catch (e) {
      errorMsg(e)
    }
  }
  return (
    <div className="team-panel">
      <h3>成员与权限</h3>
      {owner && (
        <div className="invite-form">
          <Submit
            label="发送站内邀请"
            action={async () => {
              await s.command('invite', { email: email.trim(), role })
              V('')
              notify('已发送邀请，对方可在协作空间接受')
            }}
          >
            <label>
              <span className="row">
                <UserPlus />
                邀请已有账号
              </span>
              <input
                type="email"
                required
                autoCapitalize="none"
                autoComplete="off"
                placeholder="对方的登录邮箱"
                value={email}
                onChange={(e) => V(e.target.value)}
              />
            </label>
            <select aria-label="邀请权限" value={role} onChange={(e) => R(e.target.value as Role)}>
              {options}
            </select>
            <small>请核对同一服务上的账号。加入后成员可查看彼此的登录邮箱和本文档的协作历史。</small>
          </Submit>
        </div>
      )}
      {s.info.members.map((m) => {
        const online = s.info.active.filter((p) => p.uid === m.uid)
        return (
          <div key={m.uid} className="member">
            <span className={'initial ' + (online.length ? 'online' : '')}>{m.email[0].toUpperCase()}</span>
            <div className="grow">
              <b>{m.email}</b>
              <small>
                {m.pending
                  ? '待接受'
                  : online.length
                    ? online.map((o) => o.device).join('、') + ' · 在线'
                    : '离线'}
              </small>
            </div>
            {owner && m.uid !== s.account ? (
              <>
                <select
                  value={m.role}
                  aria-label={m.email + ' 的权限'}
                  onChange={(e) => update(m.uid, e.target.value as Role)}
                >
                  {options}
                </select>
                <button
                  className="icon"
                  aria-label={m.pending ? '取消邀请' : '移除成员'}
                  onClick={() => update(m.uid, null)}
                >
                  <X />
                </button>
              </>
            ) : (
              <small>{roles[m.role]}</small>
            )}
          </div>
        )
      })}
      <TeamHandoff s={s} />
      <p className="hint">
        编辑者可以改正文和团队任务。评论者可以回复讨论。只读成员可以查看正文、评论和任务。
      </p>
      <button
        className="text-btn danger"
        disabled={s.dirty}
        onClick={async () => {
          if (
            !confirm(
              owner
                ? '归档后所有成员暂停访问，可在协作空间恢复。确认归档？'
                : '退出后需要重新邀请才能加入，已分配的任务会变为未指派。确认退出？',
            )
          )
            return
          try {
            await s.command(owner ? 'archive' : 'leave', { value: true })
            exit()
          } catch (e) {
            errorMsg(e)
          }
        }}
      >
        {owner ? <Archive /> : <LogOut />}
        {owner ? '归档协作文档' : '退出协作'}
      </button>
    </div>
  )
}
export function Talk({ s, quote, clear }: { s: Session; quote: string; clear: () => void }) {
  const [text, T] = useState(''),
    [parent, P] = useState<string>(),
    [done, D] = useState(false)
  const { comments, role } = s.info
  const rows = comments.filter((c) => !c.parent && !!c.done === done).reverse()
  const target = comments.find((c) => c.id === parent)
  return (
    <div className="team-panel">
      <h3>文档讨论</h3>
      {role !== 'viewer' && (
        <Submit
          label={parent ? '发送回复' : '发表评论'}
          action={async () => {
            if (!text.trim()) throw Error('请输入评论内容')
            await s.command('comment', { text, parent, quote: parent ? '' : quote })
            P(undefined)
            T('')
            clear()
            D(false)
          }}
        >
          {(target || quote) && (
            <div className="team-quote">
              <span>{target ? '回复 ' + target.text : quote}</span>
              <button
                type="button"
                aria-label="取消引用"
                onClick={() => {
                  clear()
                  P(undefined)
                }}
              >
                <X />
              </button>
            </div>
          )}
          <textarea
            rows={3}
            placeholder={parent ? '写下回复…' : '提出问题或建议…'}
            aria-label="评论内容"
            value={text}
            maxLength={3000}
            onChange={(e) => T(e.target.value)}
            required
          />
        </Submit>
      )}
      <div className="tabs">
        {[false, true].map((v) => (
          <button key={+v} aria-pressed={v === done} onClick={() => D(v)}>
            {v ? '已解决' : '讨论中'} · {comments.filter((c) => !c.parent && !!c.done === v).length}
          </button>
        ))}
      </div>
      {!rows.length && (
        <div className="team-blank">
          <MessageCircle />
          <p>{done ? '还没有已解决的讨论' : '还没有讨论'}</p>
        </div>
      )}
      {rows.map((c) => (
        <article className="thread" key={c.id}>
          <b>{c.email || '已注销成员'}</b>
          <small>{when(c.stamp)}</small>
          {c.quote && <div className="team-quote">{c.quote}</div>}
          <p>{c.text}</p>
          {comments
            .filter((r) => r.parent === c.id)
            .map((r) => (
              <div key={r.id} className="reply">
                <small>
                  {r.email || '已注销成员'} · {when(r.stamp)}
                </small>
                <p>{r.text}</p>
              </div>
            ))}
          <div className="row">
            {!done && role !== 'viewer' && (
              <button
                className="text-btn"
                onClick={() => {
                  P(c.id)
                  document.querySelector<HTMLTextAreaElement>('[aria-label="评论内容"]')?.focus()
                }}
              >
                <Reply />
                回复
              </button>
            )}
            {(canWrite(role) || (role === 'commenter' && c.author === s.account)) && (
              <button
                className="text-btn"
                onClick={async () => {
                  try {
                    await s.command('resolve', { id: c.id, done: !done })
                    if (parent === c.id) P(undefined)
                  } catch (e) {
                    errorMsg(e)
                  }
                }}
              >
                {done ? <RotateCcw /> : <CheckCircle2 />}
                {done ? '重新打开' : '解决'}
              </button>
            )}
          </div>
        </article>
      ))}
    </div>
  )
}
type Version = { email: string; seq: number; stamp: number }
export function Versions({ s }: { s: Session }) {
  const [list, L] = useState<Version[]>([])
  const [snapshot, V] = useState<(Content & { base: number }) | null>(null)
  async function reload() {
    try {
      L(await s.command('versions'))
    } catch (e) {
      errorMsg(e)
    }
  }
  useEffect(() => {
    void reload()
  }, [s.room])
  return (
    <div className="team-panel">
      <div className="between">
        <h3>协作历史</h3>
        <button className="icon" aria-label="刷新历史" onClick={reload}>
          <RotateCcw />
        </button>
      </div>
      <p className="hint">保留最近 50 个版本。恢复只更新标题和正文，团队任务与讨论保留。</p>
      {canWrite(s.info.role) && (
        <button
          className="soft"
          disabled={s.dirty}
          onClick={async () => {
            try {
              await s.command('checkpoint', { seq: s.info.seq })
              await reload()
              notify('已保留当前版本')
            } catch (e) {
              errorMsg(e)
            }
          }}
        >
          <History />
          保留当前版本
        </button>
      )}
      {list.map((v) => (
        <button
          className="list-action"
          key={v.seq}
          onClick={async () => {
            try {
              V({ ...(await s.command('readVersion', { seq: v.seq })), base: s.info.seq })
            } catch (e) {
              errorMsg(e)
            }
          }}
        >
          <div className="grow">
            <b>{when(v.stamp)}</b>
            <small>{v.email || '已注销成员'}</small>
          </div>
          <small>v{v.seq}</small>
        </button>
      ))}
      {snapshot && (
        <Modal title="查看历史版本" onClose={() => V(null)} wide>
          <h3>{snapshot.title || '未命名'}</h3>
          <div className="snapshot">
            <Preview body={snapshot.body} assets={s.assets} />
          </div>
          {canWrite(s.info.role) && (
            <button
              className="primary"
              disabled={s.dirty || s.info.seq !== snapshot.base}
              onClick={async () => {
                try {
                  await s.command('checkpoint', { seq: snapshot.base })
                  s.edit({ body: snapshot.body, title: snapshot.title })
                  V(null)
                } catch (e) {
                  errorMsg(e)
                }
              }}
            >
              {s.info.seq !== snapshot.base ? '正文已更新，请重新预览' : '恢复为新版本'}
            </button>
          )}
        </Modal>
      )}
    </div>
  )
}

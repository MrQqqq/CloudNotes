import { useState } from 'react'
import { notify } from './data'
import { errorMsg } from './ui'
import { roles, type Member, type Session } from './teamClient'

export function TeamHandoff({ s }: { s: Session }) {
  const owner = s.info.role === 'owner'
  const pending = s.info.handoff
  const candidates = s.info.members.filter((m) => !m.pending && m.uid !== s.account)
  const [target, setTarget] = useState(candidates[0]?.uid || '')
  const incoming = pending && pending.to === s.account
  async function run(action: string, values: object = {}) {
    try {
      await s.command(action, values)
    } catch (e) {
      errorMsg(e)
    }
  }
  if (incoming)
    return (
      <div className="handoff-box">
        <h4>所有权交接</h4>
        <p>创建者邀请你接任这份协作文档。确认后你将成为创建者，原创建者改为可编辑。</p>
        <div className="row wrap">
          <button className="primary" onClick={() => void run('answerHandoff', { accept: true })}>
            接受交接
          </button>
          <button
            className="soft"
            onClick={() => void run('answerHandoff', { accept: false }).then(() => notify('已拒绝交接'))}
          >
            暂不接任
          </button>
        </div>
      </div>
    )
  if (!owner) return pending ? <p className="hint">创建者正在办理所有权交接。</p> : null
  return (
    <div className="handoff-box">
      <h4>移交所有权</h4>
      {pending ? (
        <>
          <p>
            已邀请 {pending.email || '成员'} 接任创建者。对方确认前，你仍可管理文档，也可以撤回邀请。
          </p>
          <button className="soft" onClick={() => void run('cancelHandoff')}>
            撤回交接
          </button>
        </>
      ) : candidates.length ? (
        <>
          <p>选择已加入的成员接任。对方确认后，任务、评论和历史都会保留。</p>
          <label>
            接手成员
            <select aria-label="接手成员" value={target} onChange={(e) => setTarget(e.target.value)}>
              {candidates.map((m: Member) => (
                <option key={m.uid} value={m.uid}>
                  {m.email} · {roles[m.role]}
                </option>
              ))}
            </select>
          </label>
          <button
            className="primary"
            disabled={!target}
            onClick={() => {
              if (!confirm('发出交接邀请后，需要对方确认才会变更创建者。继续？')) return
              void run('handoff', { user: target }).then(() => notify('已发出所有权交接邀请'))
            }}
          >
            邀请接任
          </button>
        </>
      ) : (
        <p className="hint">请先邀请成员加入，再移交所有权。仅有创建者时，注销账号会删除这份协作文档。</p>
      )}
    </div>
  )
}

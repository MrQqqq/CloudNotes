import { ChangeSet } from '@codemirror/state'
import { applyChange, delta } from '../shared/changes.mjs'

export type Content = { title: string; body: string }
type Edit = { op: string; title: ChangeSet; body: ChangeSet }
export type Packet = { op: string; title: unknown; body: unknown }
export type Update = Packet & { seq: number; author: string }
export type Draft = Content & { seq: number; pending: Packet[] }

const encode = (change: Edit): Packet => ({
  op: change.op,
  title: change.title.toJSON(),
  body: change.body.toJSON(),
})
const decode = (p: Packet): Edit => ({
  op: p.op,
  title: ChangeSet.fromJSON(p.title),
  body: ChangeSet.fromJSON(p.body),
})
export class TeamBuffer {
  title: string
  body: string
  seq: number
  queue: Edit[]
  constructor(d: Draft) {
    this.seq = d.seq
    this.title = d.title
    this.body = d.body
    this.queue = d.pending.map(decode)
  }
  draft(): Draft {
    return { title: this.title, body: this.body, seq: this.seq, pending: this.queue.map(encode) }
  }
  next() {
    return this.queue[0] ? encode(this.queue[0]) : undefined
  }
  change(next: Content, op: string) {
    const title = delta(this.title, next.title)
    const body = delta(this.body, next.body)
    if (title.empty && body.empty) return
    this.title = next.title
    this.body = next.body
    // The first packet may already be in flight. Coalesce all later keystrokes separately.
    if (this.queue.length === 2) {
      const prev = this.queue[1]
      this.queue[1] = { op: prev.op, title: prev.title.compose(title), body: prev.body.compose(body) }
    } else this.queue.push({ op, title, body })
  }
  receive(updates: Update[], self: string) {
    const mapped: { title: ChangeSet; body: ChangeSet }[] = []
    for (const event of updates) {
      if (event.seq <= this.seq) continue
      if (event.seq !== this.seq + 1) throw Error('版本不连续，请重新连接')
      if (event.author === self && event.op === this.queue[0]?.op) {
        this.queue.shift()
      } else {
        const remote = decode(event)
        for (const local of this.queue) {
          for (const field of ['title', 'body'] as const) {
            const prior = local[field]
            local[field] = prior.map(remote[field])
            remote[field] = remote[field].map(prior, true)
          }
        }
        this.title = applyChange(this.title, remote.title)
        this.body = applyChange(this.body, remote.body)
        mapped.push(remote)
      }
      this.seq = event.seq
    }
    return mapped
  }
}

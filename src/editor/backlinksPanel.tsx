import { collectBacklinks, noteTitle, type NoteRef } from './wikiLink'

export function BacklinksPanel({
  note,
  notes,
  open,
}: {
  note: NoteRef
  notes: NoteRef[]
  open: (id: string) => void
}) {
  const links = collectBacklinks(note, notes)
  return (
    <section className="backlinks-panel" aria-label="反向链接">
      <div className="row between">
        <strong>反向链接</strong>
        <small>{links.length ? links.length + ' 篇笔记引用了本文' : '还没有其他笔记引用本文'}</small>
      </div>
      {links.length > 0 && (
        <div className="backlinks-list">
          {links.map((item) => (
            <button key={item.id} type="button" className="backlink-item" onClick={() => open(item.id)}>
              <span>{noteTitle(item)}</span>
              <small>{item.kind === 'memo' ? '收件箱' : '普通文档'}</small>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}

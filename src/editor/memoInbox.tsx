import { useMemo, useState } from 'react'
import { FilePlus2, FileText, FolderInput } from 'lucide-react'
import { Modal } from '../ui'
import { current, notify, put, visibleTitle, type Item } from '../data'
import { appendMemoToNote, archiveMemoAfterAppend, convertMemoToDoc } from './memoFlow'
import { noteTitle, searchNotes } from './wikiLink'

export function MemoInboxActions({
  item,
  open,
}: {
  item: Item
  open: (id: string) => void
}) {
  const [pick, setPick] = useState(false)
  if (item.kind !== 'memo') return null
  return (
    <div className="memo-inbox-actions">
      <button
        type="button"
        className="soft"
        onClick={() => {
          const next = convertMemoToDoc(item)
          void put(next)
          notify('已整理为普通文档')
        }}
      >
        <FileText />
        整理为新文档
      </button>
      <button type="button" className="soft" onClick={() => setPick(true)}>
        <FolderInput />
        追加到已有笔记
      </button>
      <button
        type="button"
        className="soft"
        onClick={() => {
          const next = convertMemoToDoc(item)
          void put(next)
          open(next.id)
          notify('已创建普通文档并打开')
        }}
      >
        <FilePlus2 />
        转为文档并继续写
      </button>
      {pick && <AppendNoteDialog memo={item} close={() => setPick(false)} open={open} />}
    </div>
  )
}

function AppendNoteDialog({ memo, close, open }: { memo: Item; close: () => void; open: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const notes = useMemo(
    () =>
      searchNotes(
        query,
        Object.values(current().entries).map((entry) => entry.item),
        memo.id,
      ).filter((note) => note.kind === 'doc'),
    [query, memo.id],
  )
  return (
    <Modal title="追加到已有笔记" onClose={close}>
      <div className="stack">
        <input
          data-initial-focus
          aria-label="搜索笔记"
          placeholder="搜索要追加的笔记"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {!notes.length && <p className="hint">没有找到可追加的普通文档。</p>}
        {notes.map((note) => (
          <button
            key={note.id}
            type="button"
            className="list-action"
            onClick={async () => {
              const latestMemo = current().entries[memo.id]?.item || memo
              const target = current().entries[note.id]?.item
              if (!target || target.deleted) {
                notify('目标笔记已不可用')
                return
              }
              await put(appendMemoToNote(target, latestMemo))
              await put(archiveMemoAfterAppend(latestMemo))
              close()
              open(target.id)
              notify('已追加到《' + visibleTitle(target) + '》，原速记已归档')
            }}
          >
            <span className="grow">{noteTitle(note)}</span>
            <small>追加</small>
          </button>
        ))}
      </div>
    </Modal>
  )
}

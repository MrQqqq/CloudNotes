import { RotateCcw, Trash2 } from 'lucide-react'
import type { Book } from './bookShelf'
import type { RecordInfo } from './libraryClient'

export function LocalTrash({
  books,
  busy,
  restore,
  purge,
}: {
  books: Book[]
  busy: boolean
  restore: (book: Book) => void
  purge: (book: Book) => void
}) {
  if (!books.length) return <p className="hint">回收站是空的。移入的书籍会保留 30 天。</p>
  return (
    <div className="book-trash">
      <p className="hint">回收站保留 30 天。恢复后进度和书签仍在，永久删除后需要重新导入原文件。</p>
      {books.map((book) => (
        <article key={book.id} className="surface trash-row">
          <div className="grow">
            <strong>{book.title}</strong>
            <small>
              {book.author || book.kind} · {book.count} 章
            </small>
          </div>
          <button className="soft" disabled={busy} onClick={() => restore(book)}>
            <RotateCcw />
            恢复
          </button>
          <button className="icon" disabled={busy} aria-label={'永久删除 ' + book.title} onClick={() => purge(book)}>
            <Trash2 />
          </button>
        </article>
      ))}
    </div>
  )
}

export function CloudTrash({
  books,
  busy,
  restore,
  purge,
}: {
  books: RecordInfo[]
  busy: boolean
  restore: (book: RecordInfo) => void
  purge: (book: RecordInfo) => void
}) {
  if (!books.length) return null
  return (
    <div className="book-trash">
      <h3>私人书库回收站</h3>
      <p className="hint">云端回收站保留 30 天。恢复后其他设备可以重新下载。</p>
      {books.map((book) => (
        <article key={book.id} className="surface trash-row">
          <div className="grow">
            <strong>{book.title}</strong>
            <small>
              {book.author || '作者不详'} · {book.chapters} 章
            </small>
          </div>
          <button className="soft" disabled={busy} onClick={() => restore(book)}>
            恢复
          </button>
          <button className="text-btn danger" disabled={busy} onClick={() => purge(book)}>
            永久删除
          </button>
        </article>
      ))}
    </div>
  )
}

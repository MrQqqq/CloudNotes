import type { Editor } from '@tiptap/core'

export type TableBatchOptions = {
  operation: 'insert' | 'delete'
  axis: 'row' | 'column'
  side?: 'before' | 'after'
  count: number
}

export function applyTableBatch(editor: Editor, options: TableBatchOptions) {
  const amount = Math.max(1, Math.min(20, Math.floor(options.count)))
  let changed = false
  for (let i = 0; i < amount; i++) {
    const chain = editor.chain().focus()
    if (options.axis === 'row') {
      if (options.operation === 'insert') options.side === 'before' ? chain.addRowBefore() : chain.addRowAfter()
      else chain.deleteRow()
    } else if (options.operation === 'insert') options.side === 'before' ? chain.addColumnBefore() : chain.addColumnAfter()
    else chain.deleteColumn()
    changed = chain.run() || changed
  }
  return changed
}

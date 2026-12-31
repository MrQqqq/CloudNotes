import type { z } from 'zod'
import {
  highlightColors,
  highlightSchema,
  statsSchema,
  shelfBackupSchema,
  uploadSessionSchema,
} from '../shared/ebook.mjs'

export type HighlightColor = (typeof highlightColors)[number]
export type Highlight = z.infer<typeof highlightSchema>
export type ReadingStats = z.infer<typeof statsSchema>
export type ShelfBackup = z.infer<typeof shelfBackupSchema>
export type UploadSession = z.infer<typeof uploadSessionSchema>
export type DayStat = ReadingStats['days'][number]
export type BookStat = ReadingStats['books'][number]

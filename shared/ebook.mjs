import { z } from 'zod'
import { key } from './model.mjs'

export const highlightColors = /** @type {const} */ (['yellow', 'green', 'blue', 'pink'])
export const highlightColorLabels = {
  yellow: '黄色',
  green: '绿色',
  blue: '蓝色',
  pink: '粉色',
}

export const highlightSchema = z.object({
  id: key,
  bookId: z.string().min(1).max(90),
  index: z.number().int().min(0).max(9999),
  start: z.number().int().min(0).max(200000),
  end: z.number().int().min(1).max(200000),
  text: z.string().min(1).max(5000),
  color: z.enum(['yellow', 'green', 'blue', 'pink']),
  note: z.string().max(2000),
  stamp: z.number().nonnegative(),
})

export const dayStatSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  ms: z.number().int().nonnegative().max(86400000),
})

export const bookStatSchema = z.object({
  bookId: z.string().min(1).max(90),
  ms: z.number().int().nonnegative(),
  lastRead: z.number().nonnegative(),
  progress: z.number().int().min(0).max(100),
  finished: z.boolean(),
})

export const statsSchema = z.object({
  days: z.array(dayStatSchema).max(4000),
  books: z.array(bookStatSchema).max(2000),
})

export const shelfBookSchema = z.object({
  id: z.string().min(1).max(90),
  title: z.string().max(300),
  author: z.string().max(240),
  kind: z.string().max(40),
  count: z.number().int().min(0).max(10000),
  chapter: z.string().max(200),
  index: z.number().int().min(0),
  ratio: z.number().min(0).max(1),
  anchor: z.number().int().min(0).optional(),
  progress: z.number().int().min(0).max(100),
  marks: z
    .array(
      z.object({
        id: key,
        index: z.number().int().min(0),
        ratio: z.number().min(0).max(1),
        anchor: z.number().int().min(0).optional(),
        snippet: z.string().max(180),
      }),
    )
    .max(3000),
  stamp: z.number().nonnegative(),
  cloudId: z.string().max(90).optional(),
})

export const shelfBackupSchema = z.object({
  books: z.array(shelfBookSchema).max(2000),
  highlights: z.array(highlightSchema).max(20000),
  stats: statsSchema,
})

export const uploadSessionSchema = z.object({
  bookId: z.string().min(1).max(90),
  upload: key,
  digest: z.string().regex(/^[a-f0-9]{64}$/),
  parts: z.number().int().min(1).max(128),
  bytes: z.number().int().min(1).max(64 * 1024 * 1024),
  stamp: z.number().nonnegative(),
})

import 'fake-indexeddb/auto'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addReviewFromHighlight,
  buildKnowledgeGraph,
  dueReviewCards,
  planFromHighlight,
  scheduleReview,
  freshCard,
} from '../src/knowledgeLoop.ts'

const note = (data) => ({
  id: data.id,
  kind: data.kind || 'doc',
  title: data.title || '',
  body: data.body || '',
  created: 1,
  time: 1,
  folder: '',
  tags: data.tags || [],
  star: false,
  deleted: 0,
  archived: false,
  mode: 'rich',
  tasks: data.tasks || [],
  assets: {},
})

test('关系图谱连接双链笔记、读书摘录、划线和关联计划', () => {
  const items = [
    note({ id: 'n1', title: '灯塔笔记', body: '参见 [[潮汐计划]]' }),
    note({ id: 'n2', title: '潮汐计划', body: '记录低潮线' }),
    note({
      id: 'n3',
      kind: 'memo',
      title: '',
      body: '> 明天退潮时，去找另一半。\n\n——《灯塔来信》',
      tags: ['读书摘录'],
    }),
    note({
      id: 'n4',
      title: '读书安排',
      body: '继续读',
      tasks: [{ id: 't1', text: '读完《灯塔来信》第三章', date: '2026-12-31', due: '', at: 0, done: false }],
    }),
  ]
  const graph = buildKnowledgeGraph(
    items,
    [{ id: 'b1', title: '灯塔来信' }],
    [
      {
        id: 'h1',
        bookId: 'b1',
        index: 0,
        start: 0,
        end: 4,
        text: '迟到的信',
        color: 'yellow',
        note: '',
        stamp: 1,
      },
    ],
  )
  const ids = graph.nodes.map((node) => node.id)
  assert.ok(ids.includes('note:n1'))
  assert.ok(ids.includes('note:n3'))
  assert.ok(ids.includes('book:b1'))
  assert.ok(ids.includes('highlight:h1'))
  assert.ok(ids.includes('plan:n4:t1'))
  assert.ok(graph.edges.some((edge) => edge.from === 'note:n1' && edge.to === 'note:n2' && edge.kind === 'wiki'))
  assert.ok(graph.edges.some((edge) => edge.from === 'note:n3' && edge.to === 'book:b1' && edge.kind === 'excerpt'))
  assert.ok(graph.edges.some((edge) => edge.from === 'highlight:h1' && edge.to === 'book:b1'))
  assert.ok(graph.edges.some((edge) => edge.from === 'plan:n4:t1' && edge.to === 'note:n4' && edge.kind === 'plan'))
  assert.ok(graph.edges.some((edge) => edge.from === 'plan:n4:t1' && edge.to === 'book:b1'))
})

test('划线可生成今日计划，复习卡片按 SM-2 安排间隔', async () => {
  const plan = planFromHighlight({
    text: '天黑下来，阿南还是把灯点着了。',
    bookTitle: '灯塔来信',
    chapter: '第三章　窗边',
    note: '给回家的人留一盏灯',
  })
  assert.equal(plan.kind, 'task')
  assert.equal(plan.tags[0], '划线转待办')
  assert.match(plan.body, /《灯塔来信》/)
  assert.equal(plan.tasks[0].date, plan.tasks[0].due)

  const card = freshCard('guest', {
    front: '天黑下来，阿南还是把灯点着了。',
    back: '《灯塔来信》 · 第三章　窗边',
    bookId: 'b1',
    bookTitle: '灯塔来信',
    chapter: '第三章　窗边',
    highlightId: 'h1',
  })
  const first = scheduleReview(card, 4, Date.parse('2026-12-31T08:00:00'))
  assert.equal(first.repetitions, 1)
  assert.equal(first.interval, 1)
  const second = scheduleReview(first, 5, Date.parse('2027-01-01T08:00:00'))
  assert.equal(second.repetitions, 2)
  assert.equal(second.interval, 6)
  const again = scheduleReview(second, 1, Date.parse('2027-01-07T08:00:00'))
  assert.equal(again.repetitions, 0)
  assert.equal(again.interval, 1)

  const saved = await addReviewFromHighlight('guest', {
    text: card.front,
    bookId: 'b1',
    bookTitle: '灯塔来信',
    chapter: '第三章　窗边',
    highlightId: 'h1',
  })
  const duplicate = await addReviewFromHighlight('guest', {
    text: card.front,
    bookId: 'b1',
    bookTitle: '灯塔来信',
    chapter: '第三章　窗边',
    highlightId: 'h1',
  })
  assert.equal(saved.id, duplicate.id)
  const due = await dueReviewCards('guest')
  assert.equal(due.length, 1)
  assert.equal(due[0].front, card.front)
})

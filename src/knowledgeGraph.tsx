import { useEffect, useMemo, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import { GitFork, Minus, Plus, RotateCcw } from 'lucide-react'
import { Empty } from './ui'
import { type Item } from './data'
import {
  findPlan,
  loadKnowledgeGraph,
  type GraphKind,
  type GraphNode,
  type KnowledgeGraphData,
} from './knowledgeLoop'
import { type EditTask, type ViewDoc } from './ui'
import './styles/polish.css'

const kinds: { id: GraphKind; label: string }[] = [
  { id: 'note', label: '笔记' },
  { id: 'excerpt', label: '摘录' },
  { id: 'highlight', label: '划线' },
  { id: 'book', label: '电子书' },
  { id: 'plan', label: '计划' },
]

const colors: Record<GraphKind, string> = {
  note: '#2a7d86',
  excerpt: '#3d6fb6',
  highlight: '#c9842a',
  book: '#3f8f62',
  plan: '#b85a4a',
}

type Point = { x: number; y: number }

function layoutNodes(data: KnowledgeGraphData, mode: 'force' | 'radial', width: number, height: number) {
  const points = new Map<string, Point>()
  const cx = width / 2
  const cy = height / 2
  if (!data.nodes.length) return points
  if (mode === 'radial') {
    const groups = kinds.map((kind) => data.nodes.filter((node) => node.kind === kind.id))
    groups.forEach((group, ring) => {
      const radius = 70 + ring * 58
      group.forEach((node, index) => {
        const angle = (Math.PI * 2 * index) / Math.max(group.length, 1) - Math.PI / 2
        points.set(node.id, { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius })
      })
    })
    return points
  }
  data.nodes.forEach((node, index) => {
    const angle = (Math.PI * 2 * index) / data.nodes.length - Math.PI / 2
    const radius = Math.min(width, height) * (data.nodes.length < 4 ? 0.22 : 0.32)
    points.set(node.id, { x: cx + Math.cos(angle) * radius, y: cy + Math.sin(angle) * radius })
  })
  const links = data.edges
  const minGap = data.nodes.length < 6 ? 150 : 118
  for (let step = 0; step < 120; step++) {
    const forces = new Map(data.nodes.map((node) => [node.id, { x: 0, y: 0 }]))
    for (let i = 0; i < data.nodes.length; i++) {
      for (let j = i + 1; j < data.nodes.length; j++) {
        const a = points.get(data.nodes[i].id)!
        const b = points.get(data.nodes[j].id)!
        let dx = a.x - b.x
        let dy = a.y - b.y
        const dist = Math.hypot(dx, dy) || 0.1
        const push = 4200 / (dist * dist) + (dist < minGap ? (minGap - dist) * 0.08 : 0)
        dx = (dx / dist) * push
        dy = (dy / dist) * push
        forces.get(data.nodes[i].id)!.x += dx
        forces.get(data.nodes[i].id)!.y += dy
        forces.get(data.nodes[j].id)!.x -= dx
        forces.get(data.nodes[j].id)!.y -= dy
      }
    }
    for (const edge of links) {
      const a = points.get(edge.from)
      const b = points.get(edge.to)
      if (!a || !b) continue
      const dx = b.x - a.x
      const dy = b.y - a.y
      const dist = Math.hypot(dx, dy) || 0.1
      const pull = (dist - minGap) * 0.035
      const fx = (dx / dist) * pull
      const fy = (dy / dist) * pull
      forces.get(edge.from)!.x += fx
      forces.get(edge.from)!.y += fy
      forces.get(edge.to)!.x -= fx
      forces.get(edge.to)!.y -= fy
    }
    for (const node of data.nodes) {
      const point = points.get(node.id)!
      const force = forces.get(node.id)!
      point.x += Math.max(-16, Math.min(16, force.x + (cx - point.x) * 0.008))
      point.y += Math.max(-16, Math.min(16, force.y + (cy - point.y) * 0.008))
      point.x = Math.max(56, Math.min(width - 56, point.x))
      point.y = Math.max(48, Math.min(height - 56, point.y))
    }
  }
  return points
}

export function KnowledgeGraph({
  space,
  items,
  open,
  edit,
  openBook,
}: {
  space: string
  items: Item[]
  open: ViewDoc
  edit: EditTask
  openBook: (id: string) => void
}) {
  const [data, setData] = useState<KnowledgeGraphData>({ nodes: [], edges: [] })
  const [enabled, setEnabled] = useState<Record<GraphKind, boolean>>({
    note: true,
    excerpt: true,
    highlight: true,
    book: true,
    plan: true,
  })
  const [mode, setMode] = useState<'force' | 'radial'>('force')
  const [scale, setScale] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [size, setSize] = useState({ width: 720, height: 520 })
  const frame = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; panX: number; panY: number; moved: boolean } | null>(null)
  const pinch = useRef<{ dist: number; scale: number } | null>(null)

  useEffect(() => {
    let live = true
    void loadKnowledgeGraph(space, items).then((graph) => {
      if (live) setData(graph)
    })
    return () => {
      live = false
    }
  }, [space, items])

  useEffect(() => {
    const el = frame.current
    if (!el) return
    const update = () => setSize({ width: Math.max(320, el.clientWidth), height: Math.max(360, el.clientHeight) })
    update()
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const visible = useMemo(() => {
    const nodes = data.nodes.filter((node) => enabled[node.kind])
    const ids = new Set(nodes.map((node) => node.id))
    return { nodes, edges: data.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)) }
  }, [data, enabled])

  const points = useMemo(() => layoutNodes(visible, mode, size.width, size.height), [visible, mode, size])

  function openNode(node: GraphNode) {
    if (node.kind === 'book' && node.bookId) return openBook(node.bookId)
    if (node.kind === 'highlight' && node.bookId) return openBook(node.bookId)
    if ((node.kind === 'note' || node.kind === 'excerpt') && node.noteId) return open(node.noteId)
    if (node.kind === 'plan' && node.itemId && node.taskId) {
      const found = findPlan(items, node.itemId, node.taskId)
      if (!found) return
      if (found.item.kind === 'task') edit(found.item, found.task)
      else open(found.item.id, found.task.id)
    }
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest('.graph-node')) return
    drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y, moved: false }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    const dx = event.clientX - drag.current.x
    const dy = event.clientY - drag.current.y
    if (Math.hypot(dx, dy) > 3) drag.current.moved = true
    setPan({ x: drag.current.panX + dx, y: drag.current.panY + dy })
  }
  function onPointerUp() {
    drag.current = null
  }
  function onWheel(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault()
    setScale((value) => Math.max(0.45, Math.min(2.4, value + (event.deltaY > 0 ? -0.08 : 0.08))))
  }

  return (
    <section className="knowledge-page">
      <div className="page-title row between">
        <h1>
          <GitFork />
          关系图谱
        </h1>
        <div className="row tight graph-tools">
          <button className="soft" aria-pressed={mode === 'force'} onClick={() => setMode('force')}>
            力导向
          </button>
          <button className="soft" aria-pressed={mode === 'radial'} onClick={() => setMode('radial')}>
            径向
          </button>
          <button className="icon" aria-label="缩小" onClick={() => setScale((value) => Math.max(0.45, value - 0.12))}>
            <Minus />
          </button>
          <button className="icon" aria-label="放大" onClick={() => setScale((value) => Math.min(2.4, value + 0.12))}>
            <Plus />
          </button>
          <button
            className="icon"
            aria-label="复位视图"
            onClick={() => {
              setScale(1)
              setPan({ x: 0, y: 0 })
            }}
          >
            <RotateCcw />
          </button>
        </div>
      </div>
      <p className="hint">点选节点即可打开对应笔记、电子书或计划。拖动画布可平移，滚轮或双指可缩放。</p>
      <div className="graph-filters" role="group" aria-label="节点类型">
        {kinds.map((kind) => (
          <button
            key={kind.id}
            className="chip"
            aria-pressed={enabled[kind.id]}
            onClick={() => setEnabled((current) => ({ ...current, [kind.id]: !current[kind.id] }))}
          >
            <i style={{ background: colors[kind.id] }} />
            {kind.label}
          </button>
        ))}
      </div>
      <div
        className="graph-stage surface"
        ref={frame}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onWheel={onWheel}
        onTouchStart={(event) => {
          if (event.touches.length === 2) {
            const [a, b] = [event.touches[0], event.touches[1]]
            pinch.current = { dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), scale }
          }
        }}
        onTouchMove={(event) => {
          if (event.touches.length === 2 && pinch.current) {
            const [a, b] = [event.touches[0], event.touches[1]]
            const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
            setScale(Math.max(0.45, Math.min(2.4, pinch.current.scale * (dist / pinch.current.dist))))
          }
        }}
        onTouchEnd={() => {
          pinch.current = null
        }}
      >
        {!visible.nodes.length ? (
          <Empty title="图谱里还没有可展示的关联" hint="在笔记中写入内部链接，或为电子书留下划线、摘录和计划后，这里会连成一张图。">
            <p className="hint">也可以先打开一篇笔记，输入 [[ 插入指向其他笔记的链接。</p>
          </Empty>
        ) : (
          <svg
            className="graph-svg"
            viewBox={'0 0 ' + size.width + ' ' + size.height}
            role="img"
            aria-label="知识关系图谱"
          >
            <g
              transform={
                'translate(' +
                pan.x +
                ' ' +
                pan.y +
                ') translate(' +
                size.width / 2 +
                ' ' +
                size.height / 2 +
                ') scale(' +
                scale +
                ') translate(' +
                -size.width / 2 +
                ' ' +
                -size.height / 2 +
                ')'
              }
            >
              {visible.edges.map((edge) => {
                const from = points.get(edge.from)
                const to = points.get(edge.to)
                if (!from || !to) return null
                return (
                  <line
                    key={edge.from + edge.to + edge.kind}
                    x1={from.x}
                    y1={from.y}
                    x2={to.x}
                    y2={to.y}
                    className={'graph-edge graph-edge-' + edge.kind}
                  />
                )
              })}
              {visible.nodes.map((node) => {
                const point = points.get(node.id)
                if (!point) return null
                return (
                  <g
                    key={node.id}
                    className="graph-node"
                    transform={'translate(' + point.x + ' ' + point.y + ')'}
                    onClick={() => openNode(node)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        openNode(node)
                      }
                    }}
                    role="button"
                    tabIndex={0}
                    aria-label={(node.hint || '') + ' ' + node.label}
                  >
                    <circle r={node.kind === 'book' ? 16 : 13} fill={colors[node.kind]} />
                    <text y={32} textAnchor="middle">
                      {node.label}
                    </text>
                  </g>
                )
              })}
            </g>
          </svg>
        )}
      </div>
      <p className="hint graph-legend">
        当前显示 {visible.nodes.length} 个节点、{visible.edges.length} 条关联。
      </p>
    </section>
  )
}

import { useEffect, useId, useRef } from 'react'
import type { Edge, GraphNode } from './api'
import { nodeColor } from './graph'

export function GraphView({ scope, children, edges, selected, onSelect }: {
  scope: GraphNode; children: GraphNode[]; edges: Edge[]; selected: string | null
  onSelect: (id: string) => void
}) {
  const selectedRef = useRef<SVGGElement>(null)
  const arrow = useId()
  const columns = children.length > 14 ? 3 : children.length > 7 ? 2 : 1
  const rows = Math.max(1, Math.ceil(children.length / columns))
  const width = 255 + columns * 202
  const height = Math.max(375, rows * 53 + 94)
  const root = { node: scope, x: 30, y: height / 2 - 17 }
  const items = children.map((node, index) => ({
    node,
    x: 236 + Math.floor(index / rows) * 202,
    y: height / 2 - (rows - 1) * 26.5 - 17 + (index % rows) * 53,
  }))
  const mapped = new Map(items.map((item) => [item.node.id, item]))
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected])
  return <div className="graph-scroll" aria-label="2D repository graph">
    <svg viewBox={`0 0 ${width} ${height}`} style={{ minWidth: width, minHeight: height }}
      aria-label="Repository hierarchy and dependency connections">
      <defs>
        <marker id={arrow} viewBox="0 0 7 6" refX="6" refY="3" markerWidth="5" markerHeight="5" orient="auto">
          <path d="M 0 0 L 7 3 L 0 6 Z" fill="#b99be8" />
        </marker>
      </defs>
      {items.map(({ node, x, y }) =>
        <path key={node.id} className="graph-hierarchy" d={`M 182 ${root.y + 17} C 217 ${root.y + 17}, 195 ${y + 17}, ${x} ${y + 17}`} />
      )}
      {edges.map(({ source, target }) => {
        const a = mapped.get(source)
        const b = mapped.get(target)
        if (!a || !b) return null
        const active = source === selected || target === selected
        const rightOfSource = b.x >= a.x
        const start = a.x + (rightOfSource ? 152 : 0)
        const end = b.x + (b.x === a.x ? 154 : rightOfSource ? -2 : 154)
        const middle = a.x === b.x ? end + 37 : (start + end) / 2
        return <path key={JSON.stringify([source, target])} className={`graph-edge ${active ? 'active' : ''}`}
          markerEnd={`url(#${arrow})`}
          d={`M ${start} ${a.y + 17} C ${middle} ${a.y + 17}, ${middle} ${b.y + 17}, ${end} ${b.y + 17}`} />
      })}
      {[root, ...items].map(({ node, x, y }) => {
        const active = node.id === selected
        return <g className={`graph-node ${active ? 'active' : ''}`} key={node.id}
          transform={`translate(${x},${y})`} ref={active ? selectedRef : undefined}
          role="button" tabIndex={0} aria-label={node.path || node.name}
          onClick={() => onSelect(node.id)} onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              onSelect(node.id)
            }
          }}>
          <title>{node.path || node.name}</title>
          <rect width="152" height="34" rx="7" />
          <circle cx="13" cy="17" r={node.kind === 'file' ? 3 : 4.5} fill={nodeColor(node)} />
          <text x="24" y="21">{node.name.length > 17 ? node.name.slice(0, 15) + '…' : node.name}</text>
        </g>
      })}
    </svg>
  </div>
}

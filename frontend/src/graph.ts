import type { Edge, FileAnalysis, GraphNode } from './api'

export const PAGE_SIZE = 30

const palette: Record<string, string> = {
  Python: '#75c7fa', TypeScript: '#92a1ff', JavaScript: '#f6cf80',
  JSON: '#8fe1bd', Markdown: '#b4b7d2', CSS: '#f1a4e4', HTML: '#f8a189',
  YAML: '#8be4db', TOML: '#deace1', Shell: '#b0dd91', Go: '#79dcef',
  Rust: '#ff9e84', Java: '#ef9696', Ruby: '#f497bb', Other: '#a2a5c1',
}

export const languageColor = (language: string | null) => palette[language ?? 'Other'] ?? palette.Other

export function nodeColor(node: GraphNode) {
  if (node.kind === 'repository') return '#efe0ff'
  if (node.kind === 'directory') return ['#ac91ff', '#87aaff', '#be95f5'][hash(node.path) % 3]
  return languageColor(node.language)
}

export function hash(value: string) {
  let result = 2166136261
  for (let index = 0; index < value.length; index++) {
    result = Math.imul(result ^ value.charCodeAt(index), 16777619)
  }
  return result >>> 0
}

export function indexGraph(nodes: GraphNode[]) {
  const byId = new Map<string, GraphNode>()
  const children = new Map<string, GraphNode[]>()
  const languages = new Map<string, number>()
  const branchLanguages = new Map<string, Set<string>>()
  let fileCount = 0
  for (const node of nodes) {
    byId.set(node.id, node)
    if (node.parent_id !== null) {
      const siblings = children.get(node.parent_id) ?? []
      siblings.push(node)
      children.set(node.parent_id, siblings)
    }
    if (node.kind === 'file') fileCount++
    if (node.language) {
      languages.set(node.language, (languages.get(node.language) ?? 0) + 1)
      const parts = node.path.split('/')
      parts.pop()
      for (let length = 0; length <= parts.length; length++) {
        const scope = parts.slice(0, length).join('/')
        const present = branchLanguages.get(scope) ?? new Set<string>()
        present.add(node.language)
        branchLanguages.set(scope, present)
      }
    }
  }
  for (const siblings of children.values()) {
    siblings.sort((a, b) => Number(a.kind === 'file') - Number(b.kind === 'file') || a.name.localeCompare(b.name, 'en'))
  }
  return { byId, children, languages, branchLanguages, fileCount }
}

export type GraphIndex = ReturnType<typeof indexGraph>

export function scopedChildren(index: GraphIndex, scope: string, language: string) {
  const children = index.children.get(scope) ?? []
  if (!language) return children
  return children.filter((node) => node.kind === 'file'
    ? node.language === language
    : index.branchLanguages.get(node.id)?.has(language))
}

export function locateFile(index: GraphIndex, file: GraphNode, language: string) {
  const scope = file.parent_id ?? ''
  const filter = language === file.language ? language : ''
  const siblings = scopedChildren(index, scope, filter)
  const position = siblings.findIndex((node) => node.id === file.id)
  return { scope, language: filter, page: Math.floor(Math.max(0, position) / PAGE_SIZE) }
}

export function searchNodes(nodes: GraphNode[], value: string) {
  const query = value.trim().toLowerCase()
  if (!query) return []
  return nodes.filter((node) => node.kind !== 'repository' && node.path.toLowerCase().includes(query))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(query)) - Number(!b.name.toLowerCase().startsWith(query))
      || a.path.length - b.path.length || a.path.localeCompare(b.path, 'en'))
    .slice(0, 12)
}

export function mergeEdges(edges: Edge[], scanned: Record<string, FileAnalysis>) {
  const result = edges.filter(({ source }) => !Object.hasOwn(scanned, source))
  for (const [source, analysis] of Object.entries(scanned)) {
    const targets = new Set(analysis.imports.flatMap(({ target }) => target !== null && target !== source ? [target] : []))
    for (const target of targets) result.push({ source, target })
  }
  return result
}

export function graphDegree(edges: Edge[]) {
  const counts = new Map<string, number>()
  for (const { source, target } of edges) {
    counts.set(source, (counts.get(source) ?? 0) + 1)
    counts.set(target, (counts.get(target) ?? 0) + 1)
  }
  return counts
}

export function edgesInScope(edges: Edge[], scope: string, children: GraphNode[]) {
  const visible = new Set(children.map(({ id }) => id))
  const seen = new Set<string>()
  const prefix = scope ? scope + '/' : ''
  const visibleAncestor = (path: string) => path.startsWith(prefix)
    ? prefix + path.slice(prefix.length).split('/', 1)[0]
    : ''
  return edges.flatMap((edge) => {
    const source = visibleAncestor(edge.source)
    const target = visibleAncestor(edge.target)
    if (source === target || !visible.has(source) || !visible.has(target)) return []
    const key = JSON.stringify([source, target])
    if (seen.has(key)) return []
    seen.add(key)
    return [{ source, target }]
  })
}

export function formatSize(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

export type Point = [number, number, number]

export interface Body {
  node: GraphNode
  position: Point
  radius: number
  ring: number
}

export function bodyLayout(scope: GraphNode, children: GraphNode[], offset = 0): Body[] {
  const bodies: Body[] = [{ node: scope, position: [0, 0, 0], radius: 1.6, ring: 0 }]
  const phase = (hash(scope.path) % 31) / 31
  for (const [index, node] of children.entries()) {
    const ringIndex = index < 6 ? 0 : index < 16 ? 1 : 2
    const start = [0, 6, 16][ringIndex]
    const capacity = Math.min([6, 10, 14][ringIndex], children.length - start)
    const angle = ((index - start) / capacity + phase + ringIndex * 0.077) * Math.PI * 2
    const ring = [6.3, 10.9, 15.7][ringIndex]
    const seed = hash(`${node.id}${offset}`)
    const size = Math.min(0.45, Math.log2(node.size + 1) * 0.027)
    const radius = (node.kind === 'directory' ? 0.7 : 0.29) + size
    bodies.push({
      node,
      radius,
      ring,
      position: [Math.cos(angle) * ring, (seed % 21 - 10) * 0.13, Math.sin(angle) * ring],
    })
  }
  return bodies
}

import { describe, expect, it } from 'vitest'
import { normalizeInput, type GraphNode } from './api'
import { bodyLayout, edgesInScope, indexGraph, locateFile, mergeEdges, scopedChildren, searchNodes } from './graph'
import { useNavigation } from './navigation'

const root: GraphNode = { id: '', parent_id: null, path: '', name: 'solar', kind: 'repository', size: 400, language: null, analysis: 'unsupported' }
const src: GraphNode = { ...root, id: 'src', path: 'src', parent_id: '', name: 'src', kind: 'directory' }
const code: GraphNode = { ...root, id: 'src/flight.ts', parent_id: 'src', path: 'src/flight.ts', name: 'flight.ts', kind: 'file', language: 'TypeScript', analysis: 'pending' }
const other: GraphNode = { ...code, id: 'readme.md', parent_id: '', path: 'readme.md', name: 'readme.md', language: 'Markdown', analysis: 'unsupported' }
const nodes = [root, src, code, other]

describe('graph navigation', () => {
  it('retains directory routes to files matching a language filter', () => {
    const index = indexGraph(nodes)
    expect(scopedChildren(index, '', 'TypeScript')).toEqual([src])
    expect(scopedChildren(index, 'src', 'TypeScript')).toEqual([code])
    expect(scopedChildren(index, 'src', 'Markdown')).toEqual([])
  })
  it('places a full page consistently with distinct positions', () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ ...code, id: String(i), size: i * 1024 }))
    const bodies = bodyLayout(root, items)
    expect(bodyLayout(root, items)).toEqual(bodies)
    expect(new Set(bodies.map(({ position }) => JSON.stringify(position))).size).toBe(31)
    expect(bodies[30].radius).toBeGreaterThan(bodies[1].radius)
  })
  it('searches paths and ranks filename matches first', () => {
    expect(searchNodes(nodes, ' FLIGHT ')).toEqual([code])
    expect(searchNodes(nodes, 'src').map(({ id }) => id)).toEqual(['src', code.id])
  })
  it('opens a deep-linked file on the correct directory page', () => {
    const files = Array.from({ length: 32 }, (_, index) => {
      const name = `file-${String(index).padStart(2, '0')}.ts`
      return { ...code, name, id: `src/${name}`, path: `src/${name}` }
    })
    const index = indexGraph([root, src, ...files])
    expect(locateFile(index, files[31], '')).toEqual({ scope: 'src', language: '', page: 1 })
    expect(locateFile(index, files[31], 'Markdown')).toEqual({ scope: 'src', language: '', page: 1 })
  })
  it('projects links onto visible directory ancestors without duplicates or self-loops', () => {
    expect(edgesInScope([
      { source: code.id, target: other.id },
      { source: 'src/second.ts', target: other.id },
      { source: code.id, target: 'src/second.ts' },
    ], '', [src, other])).toEqual([{ source: src.id, target: other.id }])
  })
  it('replaces scanned edges from a newly inspected file and deduplicates links', () => {
    const imported = { specifier: './readme', kind: 'internal', target: other.id, package: null, line: 1 } as const
    expect(mergeEdges([{ source: code.id, target: 'old' }], {
      [code.id]: { status: 'complete', symbols: [], imports: [imported, imported] },
    })).toEqual([{ source: code.id, target: other.id }])
  })
  it('resets the camera without dropping the selected file', () => {
    const store = useNavigation.getState()
    store.reset()
    store.open('src', code.id)
    store.resetCamera()
    expect(useNavigation.getState()).toMatchObject({ selected: code.id, focusCamera: false })
  })
})

it('accepts GitHub shortcuts without rewriting arbitrary URLs', () => {
  expect(normalizeInput(' pallets/click ')).toBe('https://github.com/pallets/click')
  expect(normalizeInput('github.com/pallets/click')).toBe('https://github.com/pallets/click')
  expect(normalizeInput('https://example.org/pallets/click')).toBe('https://example.org/pallets/click')
})

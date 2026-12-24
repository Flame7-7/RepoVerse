import { describe, expect, it, vi } from 'vitest'
import type { GraphNode } from './api'
import { analyzeBrowserSource } from './browserParser'

const assets = vi.hoisted(() => `${process.cwd()}/node_modules/@vscode/tree-sitter-wasm/wasm`)
vi.mock('@vscode/tree-sitter-wasm/wasm/tree-sitter.wasm?url', () => ({ default: `${assets}/tree-sitter.wasm` }))
vi.mock('@vscode/tree-sitter-wasm/wasm/tree-sitter-python.wasm?url', () => ({ default: `${assets}/tree-sitter-python.wasm` }))
vi.mock('@vscode/tree-sitter-wasm/wasm/tree-sitter-javascript.wasm?url', () => ({ default: `${assets}/tree-sitter-javascript.wasm` }))
vi.mock('@vscode/tree-sitter-wasm/wasm/tree-sitter-typescript.wasm?url', () => ({ default: `${assets}/tree-sitter-typescript.wasm` }))
vi.mock('@vscode/tree-sitter-wasm/wasm/tree-sitter-tsx.wasm?url', () => ({ default: `${assets}/tree-sitter-tsx.wasm` }))

function node(path: string, language: string): GraphNode {
  return { id: path, path, name: path.split('/').at(-1)!, kind: 'file', parent_id: '', language, size: 0, analysis: 'pending' }
}

describe('hosted static analysis', () => {
  it('uses Tree-sitter to find Python imports, aliases and declarations', async () => {
    const source = 'import os as system, requests\nfrom . import core as c\nfrom ..pkg import x\n# import fake\nclass Thing:\n    async def run(self): pass\n'
    const result = await analyzeBrowserSource(node('src/pkg/entry.py', 'Python'), source,
      new Set(['src/pkg/core.py', 'src/pkg/__init__.py']))
    expect(result.status).toBe('complete')
    expect(result.imports).toEqual([
      expect.objectContaining({ specifier: 'os', kind: 'standard', line: 1 }),
      expect.objectContaining({ specifier: 'requests', kind: 'external', package: 'requests' }),
      expect.objectContaining({ specifier: '.core', kind: 'internal', target: 'src/pkg/core.py' }),
      expect.objectContaining({ specifier: '..pkg.x', kind: 'internal', target: 'src/pkg/__init__.py' }),
    ])
    expect(result.symbols).toEqual([{ name: 'Thing', kind: 'class', line: 5 }, { name: 'run', kind: 'function', line: 6 }])
  })

  it('extracts TypeScript JSX imports and functions without treating comments as code', async () => {
    const source = 'import { x } from "./foo.js";\nexport { z } from "@scope/pkg/item";\nconst f = () => <div>{x}</div>;\n// require("ghost");\nconst p = import("./missing");\n'
    const result = await analyzeBrowserSource(node('src/view.tsx', 'TypeScript'), source, new Set(['src/foo.ts']))
    expect(result.status).toBe('complete')
    expect(result.imports).toEqual([
      expect.objectContaining({ kind: 'internal', target: 'src/foo.ts', line: 1 }),
      expect.objectContaining({ kind: 'external', package: '@scope/pkg', line: 2 }),
      expect.objectContaining({ kind: 'unresolved', specifier: './missing', line: 5 }),
    ])
    expect(result.symbols).toEqual([{ name: 'f', kind: 'function', line: 3 }])
  })

  it('detects CommonJS and reports malformed JavaScript as partial', async () => {
    const source = 'const fs = require("node:fs");\nconst child = require("./child");\nfunction broken(\n'
    const result = await analyzeBrowserSource(node('index.cjs', 'JavaScript'), source, new Set(['child/index.js']))
    expect(result.status).toBe('partial')
    expect(result.imports).toEqual([
      expect.objectContaining({ kind: 'standard', specifier: 'node:fs' }),
      expect.objectContaining({ kind: 'internal', target: 'child/index.js' }),
    ])
  })
})

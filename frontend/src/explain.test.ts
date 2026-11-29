import { describe, expect, it } from 'vitest'
import type { FileAnalysis } from './api'
import { explainCode } from './explain'

const analysis: FileAnalysis = {
  status: 'complete',
  imports: [
    { specifier: '.utils', kind: 'internal', target: 'src/utils.py', package: null, line: 2 },
    { specifier: 'requests', kind: 'external', target: null, package: 'requests', line: 3 },
    { specifier: 'math', kind: 'standard', target: null, package: null, line: 4 },
    { specifier: './missing', kind: 'unresolved', target: null, package: null, line: 5 },
  ],
  symbols: [
    { name: 'Orbit', kind: 'class', line: 7 },
    { name: 'launch', kind: 'function', line: 12 },
    { name: 'launch', kind: 'function', line: 18 },
  ],
}

describe('beginner explanations', () => {
  it('explains common terms and statements without a file analysis', () => {
    expect(explainCode({ text: ' AWAIT ' }, undefined, 'TypeScript')?.title).toBe('Async and await')
    expect(explainCode({ text: 'const name = "Ada"' }, undefined, 'JavaScript')?.title).toBe('Variable')
    expect(explainCode({ text: 'export const note = "import(foo)"' }, undefined, 'JavaScript')?.title).toBe('Variable')
    expect(explainCode({ text: 'print()' }, undefined, 'Python')?.title).toBe('Print or log a value')
  })

  it('returns a real definition line and prefers the selected occurrence', () => {
    expect(explainCode({ text: 'class Orbit:', line: 7 }, analysis, 'Python'))
      .toMatchObject({ title: 'Orbit · class', line: 7 })
    expect(explainCode({ text: 'launch()', line: 18 }, analysis, 'Python'))
      .toMatchObject({ title: 'launch · function', line: 18 })
  })

  it('links internal imports and describes external and standard modules separately', () => {
    expect(explainCode({ text: 'from .utils import draw', line: 2 }, analysis, 'Python'))
      .toMatchObject({ title: '.utils', line: 2, target: 'src/utils.py' })
    expect(explainCode({ text: 'requests' }, analysis, 'Python')?.how).toContain('outside this repository')
    expect(explainCode({ text: 'math' }, analysis, 'Python')?.how).toContain('shipped with the language')
    expect(explainCode({ text: './missing' }, analysis, 'Python')?.target).toBeUndefined()
  })

  it('leaves unfamiliar selections unanswered', () => {
    expect(explainCode({ text: 'mysteryHelper(bar)' }, analysis, 'Python')).toBeUndefined()
    expect(explainCode({ text: 'def orbit()', line: 3 }, undefined, 'Other')).toBeUndefined()
    expect(explainCode({ text: '// 2', line: 15 }, analysis, 'Python')).toBeUndefined()
  })
})

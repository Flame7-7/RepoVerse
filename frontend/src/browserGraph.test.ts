import { describe, expect, it } from 'vitest'
import { buildBrowserGraph, MAX_SOURCE_BYTES, type TreeEntry } from './browserGraph'
import { isClickExample, repositorySlug } from './repositoryUrl'

const sha = 'a'.repeat(40)
const repository = { name: 'test', full_name: 'dev/test', url: 'https://github.com/dev/test', revision: sha, default_branch: 'main' }
const entry = (path: string, size = 100, mode = '100644'): TreeEntry => ({ path, size, mode, type: 'blob', sha })

describe('browser repository snapshot', () => {
  it('uses strict GitHub repository URLs', () => {
    expect(repositorySlug('https://github.com/Some-Org/project.git/')).toBe('Some-Org/project')
    expect(isClickExample('https://GitHub.com/Pallets/Click')).toBe(true)
    for (const value of ['https://github.com@host/foo/bar', 'http://github.com/dev/test', 'https://github.com/dev/../test',
      'https://github.com/dev/test?token=x', 'https://github.com:443/dev/test', 'https://github.com/dev/..']) {
      expect(repositorySlug(value)).toBeNull()
    }
  })

  it('normalizes folders, skips generated files and reports limits', () => {
    const graph = buildBrowserGraph(repository, [entry('src/pkg/main.py'), entry('src/pkg/app.tsx'),
      entry('src/huge.js', MAX_SOURCE_BYTES + 1), entry('README.md'), entry('dist/app.js'),
      entry('src/.env'), entry('src/data.png'), entry('src/link.py', 100, '120000'), entry('src/../file.ts'),
      entry(`${'deep/'.repeat(25)}leaf.js`), entry('src/stdlib/_pkg.py')], true)
    const byPath = new Map(graph.nodes.map((node) => [node.path, node]))
    expect([...byPath.keys()].sort()).toEqual(['', 'README.md', 'src', 'src/huge.js', 'src/pkg', 'src/pkg/app.tsx',
      'src/pkg/main.py', 'src/stdlib', 'src/stdlib/_pkg.py'])
    expect(byPath.get('src/pkg')).toMatchObject({ size: 200, parent_id: 'src', kind: 'directory' })
    expect(byPath.get('src/pkg/app.tsx')).toMatchObject({ language: 'TypeScript', analysis: 'pending' })
    expect(byPath.get('src/huge.js')?.analysis).toBe('too_large')
    expect(graph.warnings.map((warning) => warning.code)).toEqual(['github_tree_limit', 'depth_limit'])
  })
})

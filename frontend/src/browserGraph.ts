import type { Graph, GraphNode, Repository } from './api'

export const MAX_SOURCE_BYTES = 160_000
const MAX_FILES = 3500
const MAX_DEPTH = 25

const languages: Record<string, string> = {
  py: 'Python', pyi: 'Python', js: 'JavaScript', jsx: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript',
  ts: 'TypeScript', tsx: 'TypeScript', mts: 'TypeScript', cts: 'TypeScript', json: 'JSON', jsonc: 'JSON',
  md: 'Markdown', mdx: 'Markdown', rst: 'Markdown', html: 'HTML', css: 'CSS', scss: 'CSS', yaml: 'YAML',
  yml: 'YAML', toml: 'TOML', sh: 'Shell', go: 'Go', rs: 'Rust', java: 'Java', rb: 'Ruby',
}
const supported = new Set(['Python', 'JavaScript', 'TypeScript'])
const skippedDirectories = new Set(
  '.git node_modules dist build coverage vendor __pycache__ target .cache .venv venv .next .nuxt .turbo .pytest_cache generated'.split(' '),
)
const skippedFiles = new Set(
  'package-lock.json pnpm-lock.yaml yarn.lock bun.lock uv.lock poetry.lock pipfile.lock cargo.lock composer.lock gemfile.lock go.sum'.split(' '),
)
const skippedExtensions = new Set(
  'png jpg jpeg gif webp ico avif bmp tif tiff pdf svg woff woff2 ttf otf zip gz tar bz2 xz 7z exe dll so dylib bin pyc pyo class jar wasm mp4 mp3 wav webm ogg db sqlite pack snap map pem der p12 onnx parquet'.split(' '),
)
const secondary = /(^|\/)(test|tests|__tests__|examples|docs|benchmark|benchmarks)\//i
const isSha = (value: string) => /^[0-9a-f]{40}$/.test(value)

export function comparePaths(a: string, b: string) {
  return Number(secondary.test(a)) - Number(secondary.test(b))
    || a.split('/').length - b.split('/').length || a.localeCompare(b, 'en')
}

export interface TreeEntry { mode: string; type: string; path: string; sha: string; size?: number }

export function buildBrowserGraph(repository: Repository, tree: TreeEntry[], truncated: boolean): Graph {
  const root: GraphNode = { id: '', path: '', name: repository.name, kind: 'repository', parent_id: null,
    language: null, size: 0, analysis: 'unsupported' }
  const nodes = new Map<string, GraphNode>([['', root]])
  const warnings: Graph['warnings'] = []
  const files = []
  let depthLimited = false
  let nodeLimited = false
  for (const entry of tree) {
    const { path, mode, type, size, sha } = entry
    if (type !== 'blob' || (mode !== '100644' && mode !== '100755') || !isSha(sha)
      || typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || path.length > 1000) continue
    const parts = path.split('/')
    const name = parts.at(-1)!
    const lower = name.toLowerCase()
    const suffix = lower.includes('.') ? lower.slice(lower.lastIndexOf('.') + 1) : ''
    if (parts.some((part) => !part || part === '.' || part === '..' || part.includes('\\'))
      || parts.slice(0, -1).some((part) => skippedDirectories.has(part.toLowerCase()))
      || lower.startsWith('.env') || skippedFiles.has(lower) || skippedExtensions.has(suffix)
      || /(?:\.min\.(?:js|css)|\.generated\.(?:ts|js))$/.test(lower)) continue
    if (parts.length > MAX_DEPTH) { depthLimited = true; continue }
    files.push({ path, parts, size, name, language: Object.hasOwn(languages, suffix) ? languages[suffix] : 'Other' })
  }
  for (const { path, parts, size, name, language } of files.sort((a, b) => comparePaths(a.path, b.path)).slice(0, MAX_FILES)) {
    const ancestors = parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'))
    const missing = ancestors.filter((directory) => !nodes.has(directory)).length
    if (nodes.size + missing + 1 > MAX_FILES * 3 + 1) { nodeLimited = true; continue }
    let parent = ''
    for (const [index, directory] of ancestors.entries()) {
      if (!nodes.has(directory)) nodes.set(directory, { ...root, id: directory, path: directory,
        name: parts[index], kind: 'directory', parent_id: parent })
      parent = directory
    }
    const analysis = size > MAX_SOURCE_BYTES ? 'too_large' : supported.has(language) ? 'pending' : 'unsupported'
    nodes.set(path, { id: path, path, name, kind: 'file', parent_id: parent, language, size, analysis })
  }
  const list = [...nodes.values()]
  for (let index = list.length - 1; index > 0; index--) {
    const node = list[index]
    nodes.get(node.parent_id!)!.size += node.size
  }
  if (truncated) warnings.push({ code: 'github_tree_limit', message: 'GitHub returned a partial file tree.' })
  if (files.length > MAX_FILES) warnings.push({ code: 'file_limit', message: 'Showing up to 3,500 files.' })
  if (depthLimited) warnings.push({ code: 'depth_limit', message: 'Very deeply nested files were skipped.' })
  if (nodeLimited) warnings.push({ code: 'node_limit', message: 'The file and directory count reached its limit.' })
  return { repository, nodes: list, warnings }
}

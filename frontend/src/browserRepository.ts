import type { Analysis, FileAnalysis, FileSource, Graph, GraphNode } from './api'
import { buildBrowserGraph, comparePaths, MAX_SOURCE_BYTES, type TreeEntry } from './browserGraph'
import { repositorySlug } from './repositoryUrl'

const github = 'https://api.github.com'
const rawGitHub = 'https://raw.githubusercontent.com'
const scanLimit = 24
const revisions = new Map<string, { graph: Graph; files: Map<string, GraphNode> }>()
const sourceCache = new Map<string, FileSource>()

function saveBounded<K, V>(cache: Map<K, V>, key: K, value: V, max: number) {
  if (cache.size >= max && !cache.has(key)) cache.delete(cache.keys().next().value!)
  cache.set(key, value)
}

function requireSlug(url: string) {
  const slug = repositorySlug(url)
  if (!slug) throw new Error('Enter a public repository URL like https://github.com/owner/repo.')
  return slug
}

const isSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)

async function githubRequest(url: string, signal: AbortSignal) {
  const timeout = AbortSignal.timeout(12_000)
  let response: Response
  try {
    response = await fetch(url, { signal: AbortSignal.any([signal, timeout]), credentials: 'omit', redirect: 'error' })
  } catch (error) {
    if (signal.aborted) throw error
    if (timeout.aborted) throw new Error('GitHub took too long to respond. Try again.')
    throw new Error('Could not reach GitHub. Try again or open the bundled Click example.')
  }
  if (response.status === 429 || (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0')) {
    const reset = Number(response.headers.get('x-ratelimit-reset'))
    const retry = Number(response.headers.get('retry-after')) || (reset ? reset - Date.now() / 1000 : 0)
    const when = retry > 0 ? ` Retry in about ${Math.ceil(retry / 60)} min.` : ''
    throw new Error(`GitHub's request limit was reached.${when} You can still open the bundled Click example.`)
  }
  if (response.status === 404) throw new Error('GitHub could not find this public repository or file.')
  if (response.status === 409) throw new Error('This GitHub repository does not have a commit yet.')
  if (!response.ok) throw new Error('GitHub could not complete this request. Try again.')
  return response
}

export async function openBrowserRepository(url: string, signal: AbortSignal) {
  const slug = requireSlug(url)
  const endpoint = `${github}/repos/${slug}`
  const metadata: { private: boolean; visibility: string; default_branch: string; full_name: string } =
    await (await githubRequest(endpoint, signal)).json()
  const canonical = repositorySlug(`https://github.com/${metadata.full_name}`)
  if (metadata.private !== false || metadata.visibility !== 'public' || !canonical || !metadata.default_branch) {
    throw new Error('Only public GitHub repositories can be explored.')
  }
  const data: { sha: string; commit: { tree: { sha: string } } } =
    await (await githubRequest(`${endpoint}/commits/${encodeURIComponent(metadata.default_branch)}`, signal)).json()
  const treeSha = data.commit?.tree?.sha
  if (!isSha(data.sha) || !isSha(treeSha)) throw new Error('GitHub returned an invalid commit.')
  const tree: { tree: TreeEntry[]; truncated: boolean } =
    await (await githubRequest(`${endpoint}/git/trees/${treeSha}?recursive=1`, signal)).json()
  if (!Array.isArray(tree.tree)) throw new Error('GitHub returned an invalid file tree.')
  const graph = buildBrowserGraph({ name: canonical.split('/')[1], full_name: canonical,
    default_branch: metadata.default_branch, revision: data.sha, url: `https://github.com/${canonical}` },
    tree.tree, tree.truncated)
  saveBounded(revisions, `${slug.toLowerCase()}@${data.sha}`, {
    graph, files: new Map(graph.nodes.filter((node) => node.kind === 'file').map((node) => [node.path, node])),
  }, 5)
  return graph
}

function snapshot(url: string, revision: string) {
  const key = `${requireSlug(url).toLowerCase()}@${revision}`
  const entry = revisions.get(key)
  if (!entry) throw new Error('This snapshot expired. Reopen the repository to refresh it.')
  return { key, ...entry }
}

function sourceText(bytes: ArrayBuffer) {
  const raw = new Uint8Array(bytes)
  const bom = raw[0] === 255 && raw[1] === 254 ? 'utf-16le' : raw[0] === 254 && raw[1] === 255 ? 'utf-16be' : 'utf-8'
  try {
    const text = new TextDecoder(bom, { fatal: true }).decode(raw)
    if (!text.includes('\0')) return text
  } catch { /* This encoding is outside the source viewer's supported formats. */ }
  throw new Error('This file is binary or uses an unsupported encoding.')
}

async function readSource(response: Response) {
  if (!response.body) throw new Error('GitHub returned an empty source response.')
  const read = response.body.getReader()
  const bytes = new Uint8Array(MAX_SOURCE_BYTES)
  let length = 0
  try {
    for (;;) {
      const { done, value } = await read.read()
      if (done) return sourceText(bytes.buffer.slice(0, length))
      if (length + value.byteLength > MAX_SOURCE_BYTES) {
        await read.cancel()
        throw new Error('This file exceeds the source preview limit.')
      }
      bytes.set(value, length)
      length += value.byteLength
    }
  } finally { read.releaseLock() }
}

async function loadFile(repo: ReturnType<typeof snapshot>, node: GraphNode, signal: AbortSignal,
  paths: ReadonlySet<string>): Promise<FileSource> {
  const key = `${repo.key}:${node.path}`
  const cached = sourceCache.get(key)
  if (cached) return cached
  if (node.size > MAX_SOURCE_BYTES) throw new Error('This file exceeds the source preview limit.')
  const repository = repo.graph.repository
  const path = node.path.split('/').map(encodeURIComponent).join('/')
  const source = await readSource(await githubRequest(`${rawGitHub}/${repository.full_name}/${repository.revision}/${path}`, signal))
  let analysis: FileAnalysis = { status: node.analysis, symbols: [], imports: [] }
  if (analysis.status === 'pending') {
    try {
      const { analyzeBrowserSource } = await import('./browserParser')
      signal.throwIfAborted()
      analysis = await analyzeBrowserSource(node, source, paths)
    } catch (error) {
      if (signal.aborted) throw error
      analysis.status = 'unavailable'
    }
  }
  signal.throwIfAborted()
  const file = { path: node.path, source, analysis, url: `${repository.url}/blob/${repository.revision}/${path}` }
  if (analysis.status !== 'unavailable') saveBounded(sourceCache, key, file, 64)
  return file
}

export function inspectBrowserFile(url: string, revision: string, path: string, signal: AbortSignal) {
  const repo = snapshot(url, revision)
  const node = repo.files.get(path)
  if (!node) throw new Error('This path is not a file in the current snapshot.')
  return loadFile(repo, node, signal, new Set(repo.files.keys()))
}

export async function scanBrowserRepository(url: string, revision: string, signal: AbortSignal): Promise<Analysis> {
  const repo = snapshot(url, revision)
  const paths = new Set(repo.files.keys())
  const ordered = [...repo.files.values()].filter((node) => node.analysis === 'pending')
    .sort((a, b) => comparePaths(a.path, b.path))
  const files = Object.create(null) as Analysis['files']
  const edges: Analysis['edges'] = []
  const packages = new Set<string>()
  const warnings: Analysis['warnings'] = []
  let unavailable = false
  let partial = false
  await Promise.all(Array.from({ length: 4 }, async (_, lane) => {
    for (let index = lane; index < Math.min(scanLimit, ordered.length); index += 4) {
      signal.throwIfAborted()
      const node = ordered[index]
      try {
        const { analysis } = await loadFile(repo, node, signal, paths)
        if (analysis.status === 'unavailable') { unavailable = true; continue }
        if (analysis.status === 'partial') partial = true
        files[node.path] = analysis
        for (const dependency of analysis.imports) {
          if (dependency.target && dependency.target !== node.path) edges.push({ source: node.path, target: dependency.target })
          if (dependency.package) packages.add(dependency.package)
        }
      } catch (error) {
        if (signal.aborted) throw error
        unavailable = true
      }
    }
  }))
  const count = Object.keys(files).length
  if (count < ordered.length) warnings.push({ code: 'analysis_limit',
    message: `Analyzed ${count.toLocaleString()} of ${ordered.length.toLocaleString()} eligible files. Open a file to analyze it individually.` })
  if (unavailable) warnings.push({ code: 'source_unavailable', message: 'Some files could not be read or parsed.' })
  if (partial) warnings.push({ code: 'partial_parse', message: 'Some files have incomplete parser results.' })
  const uniqueEdges = [...new Map(edges.map((edge) => [JSON.stringify([edge.source, edge.target]), edge])).values()]
  uniqueEdges.sort((a, b) => a.source.localeCompare(b.source, 'en') || a.target.localeCompare(b.target, 'en'))
  return { files, edges: uniqueEdges, external_packages: [...packages].sort(), warnings }
}

export type AnalysisStatus = 'pending' | 'unsupported' | 'too_large' | 'complete' | 'partial' | 'unavailable'

export interface Repository {
  name: string
  full_name: string
  default_branch: string
  revision: string
  url: string
}

export interface GraphNode {
  id: string
  path: string
  name: string
  kind: 'repository' | 'directory' | 'file'
  parent_id: string | null
  language: string | null
  size: number
  analysis: AnalysisStatus
}

export interface GraphWarning { code: string; message: string }

export interface Graph {
  repository: Repository
  nodes: GraphNode[]
  warnings: GraphWarning[]
}

export interface Import {
  specifier: string
  kind: 'internal' | 'external' | 'unresolved' | 'standard'
  target: string | null
  package: string | null
  line: number
}

export interface SymbolItem { name: string; kind: 'function' | 'class'; line: number }

export interface FileAnalysis { status: AnalysisStatus; imports: Import[]; symbols: SymbolItem[] }
export interface Edge { source: string; target: string }

export interface Analysis {
  files: Record<string, FileAnalysis>
  edges: Edge[]
  external_packages: string[]
  warnings: GraphWarning[]
}

export interface FileSource {
  path: string
  source: string
  url: string
  analysis: FileAnalysis
}

export function normalizeInput(value: string) {
  const trimmed = value.trim()
  if (/^github\.com\//i.test(trimmed)) return `https://${trimmed}`
  if (/^[\w.-]+\/[\w.-]+$/.test(trimmed)) return `https://github.com/${trimmed}`
  return trimmed
}

async function request<T>(endpoint: string, params: Record<string, string>, signal: AbortSignal) {
  let response: Response
  try {
    response = await fetch(`/api/${endpoint}?${new URLSearchParams(params)}`, { signal })
  } catch (error) {
    if (signal.aborted) throw error
    throw new Error('Could not reach RepoVerse. Check your connection and try again.')
  }
  const body = await response.json().catch(() => null)
  if (!response.ok || !body) {
    const retry = body?.error?.retry_after
    const message = body?.error?.message ?? 'RepoVerse could not complete this request. Try again.'
    throw new Error(retry ? `${message} Retry after about ${Math.max(1, Math.ceil(retry / 60))} min.` : message)
  }
  return body as T
}

export const fetchGraph = (url: string, signal: AbortSignal) =>
  request<Graph>('repository', { url }, signal)

export const fetchAnalysis = (url: string, revision: string, signal: AbortSignal) =>
  request<Analysis>('analysis', { url, revision }, signal)

export const fetchSource = (url: string, revision: string, path: string, signal: AbortSignal) =>
  request<FileSource>('file', { url, revision, path }, signal)

export function describeError(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

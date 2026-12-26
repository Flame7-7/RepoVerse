import { buildBrowserGraph, type TreeEntry } from './browserGraph.js'
import { repositorySlug } from './repositoryUrl.js'

export class GitHubTreeError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfter = 0) {
    super(message)
  }
}

export function rateLimitError(response: Response) {
  const retry = Number(response.headers.get('retry-after'))
  const reset = Number(response.headers.get('x-ratelimit-reset'))
  const seconds = Math.max(1, Math.ceil(retry || (reset ? reset - Date.now() / 1000 : 60)))
  return new GitHubTreeError(429, `GitHub's request limit was reached. Retry in about ${Math.ceil(seconds / 60)} min. You can still open the bundled Click example.`, seconds)
}

const isSha = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value)

export async function fetchPublicGraph(slug: string, read: (path: string) => Promise<Response>) {
  const endpoint = `/repos/${slug}`
  const metadata: { private: boolean; visibility: string; default_branch: string; full_name: string } =
    await (await read(endpoint)).json()
  const canonical = repositorySlug(`https://github.com/${metadata.full_name}`)
  if (metadata.private !== false || metadata.visibility !== 'public' || !canonical || !metadata.default_branch) {
    throw new GitHubTreeError(404, 'GitHub could not find this public repository.')
  }
  const data: { sha: string; commit: { tree: { sha: string } } } =
    await (await read(`${endpoint}/commits/${encodeURIComponent(metadata.default_branch)}`)).json()
  const treeSha = data.commit?.tree?.sha
  if (!isSha(data.sha) || !isSha(treeSha)) throw new GitHubTreeError(502, 'GitHub returned an invalid commit.')
  const tree: { tree: TreeEntry[]; truncated: boolean } =
    await (await read(`${endpoint}/git/trees/${treeSha}?recursive=1`)).json()
  if (!Array.isArray(tree.tree)) throw new GitHubTreeError(502, 'GitHub returned an invalid file tree.')
  return buildBrowserGraph({ name: canonical.split('/')[1], full_name: canonical,
    default_branch: metadata.default_branch, revision: data.sha, url: `https://github.com/${canonical}` },
  tree.tree, tree.truncated)
}

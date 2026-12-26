import { fetchPublicGraph, GitHubTreeError, rateLimitError } from '../src/githubTree.js'
import { repositorySlug } from '../src/repositoryUrl.js'

const routeHeader = { 'X-RepoVerse-Repository': '1' }
const noStore = { ...routeHeader, 'Cache-Control': 'no-store' }
const successCache = { ...routeHeader, 'Cache-Control': 'public, max-age=0, s-maxage=600' }

function failure(status: number, message: string, retryAfter = 0) {
  return Response.json({ error: { message } }, { status,
    headers: retryAfter ? { ...noStore, 'Retry-After': String(retryAfter) } : noStore })
}

export default {
  async fetch(request: Request) {
    if (request.method !== 'GET') {
      return Response.json({ error: { message: 'Use GET to open a public repository.' } },
        { status: 405, headers: { ...noStore, Allow: 'GET' } })
    }
    const url = new URL(request.url)
    const input = url.searchParams.get('repo')
    const slug = input && repositorySlug(`https://github.com/${input}`)?.toLowerCase()
    if (!slug || slug !== input || url.search !== `?${new URLSearchParams({ repo: slug })}`) {
      return failure(400, 'Enter a valid public GitHub repository.')
    }

    const token = process.env.GITHUB_TOKEN?.trim()
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(15_000)])
    const headers: Record<string, string> = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' }
    if (token) headers.Authorization = `Bearer ${token}`

    try {
      const graph = await fetchPublicGraph(slug, async (path) => {
        const response = await fetch(`https://api.github.com${path}`, { headers, signal, redirect: 'error' })
        if (response.ok) return response
        if (response.status === 429 || (response.status === 403 && (response.headers.has('retry-after') ||
          response.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test((await response.text()).slice(0, 2048))))) {
          throw rateLimitError(response)
        }
        if (response.status === 404) throw new GitHubTreeError(404, 'GitHub could not find this public repository.')
        if (response.status === 409) throw new GitHubTreeError(409, 'This GitHub repository does not have a commit yet.')
        throw new GitHubTreeError(502, 'GitHub could not complete this request.')
      })
      const body = JSON.stringify(graph)
      if (Buffer.byteLength(body) > 4_000_000) return failure(413, 'This repository tree is too large for the hosted scan.')
      return new Response(body, { headers: { ...successCache, 'Content-Type': 'application/json' } })
    } catch (error) {
      if (error instanceof GitHubTreeError) return failure(error.status, error.message, error.retryAfter)
      if (signal.aborted) return failure(504, 'GitHub took too long to respond.')
      return failure(502, 'Could not reach GitHub.')
    }
  },
}

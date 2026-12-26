import { afterEach, describe, expect, it, vi } from 'vitest'
import repository from '../api/github-repository'

const request = (query = 'repo=owner%2Fproject', method = 'GET') =>
  new Request(`https://example.com/api/github-repository?${query}`, { method })
const sha = 'a'.repeat(40)

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('Vercel repository endpoint', () => {
  it('authenticates only to GitHub and caches the public graph', async () => {
    vi.stubEnv('GITHUB_TOKEN', 'test-token-value')
    const github = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ private: false, visibility: 'public', default_branch: 'main', full_name: 'Owner/Project' }))
      .mockResolvedValueOnce(Response.json({ sha, commit: { tree: { sha } } }))
      .mockResolvedValueOnce(Response.json({ tree: [{ mode: '100644', type: 'blob', path: 'app.ts', sha, size: 8 }] }))
    vi.stubGlobal('fetch', github)
    const response = await repository.fetch(request())
    const body = await response.text()
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toContain('s-maxage=600')
    expect(body).toContain('app.ts')
    expect(body).not.toContain('test-token-value')
    expect(github.mock.calls.map(([url]) => url)).toEqual([
      'https://api.github.com/repos/owner/project', 'https://api.github.com/repos/owner/project/commits/main',
      `https://api.github.com/repos/owner/project/git/trees/${sha}?recursive=1`,
    ])
    expect(github.mock.calls.every(([, options]) => options?.redirect === 'error' &&
      new Headers(options.headers).get('authorization') === 'Bearer test-token-value')).toBe(true)
  })

  it('stops before fetching private trees', async () => {
    const github = vi.fn().mockResolvedValue(Response.json({ private: true, visibility: 'private' }))
    vi.stubGlobal('fetch', github)
    const response = await repository.fetch(request())
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
    expect(github).toHaveBeenCalledTimes(1)
  })

  it('rejects arbitrary URLs and malformed cache keys without an upstream call', async () => {
    const github = vi.fn()
    vi.stubGlobal('fetch', github)
    expect((await repository.fetch(request('repo=https%3A%2F%2Fexample.org'))).status).toBe(400)
    expect((await repository.fetch(request('repo=owner%2Fproject&extra=1'))).status).toBe(400)
    expect((await repository.fetch(request('repo=owner%2Fproject', 'POST'))).status).toBe(405)
    expect(github).not.toHaveBeenCalled()
  })

  it('preserves GitHub retry timing without caching quota errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 403, headers: { 'retry-after': '110' } })))
    const response = await repository.fetch(request())
    expect(response.status).toBe(429)
    expect(response.headers.get('retry-after')).toBe('110')
    expect(response.headers.get('cache-control')).toBe('no-store')
  })
})

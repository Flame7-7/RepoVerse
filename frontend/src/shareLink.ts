export type ExplorerView = 'universe' | 'graph'

export interface SharedLocation {
  repository: string
  path: string
  view: ExplorerView
}

const repositorySlug = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[a-z\d_.-]{1,100}$/i

export function readSharedLocation(search: string): SharedLocation | null {
  const params = new URLSearchParams(search)
  const repository = params.get('repo')
  if (!repository || repository.trim() !== repository || !repositorySlug.test(repository)) return null
  const name = repository.split('/')[1].replace(/\.git$/, '')
  if (!name || name === '.' || name === '..') return null

  return {
    repository,
    path: params.get('path') ?? '',
    view: params.get('view') === 'graph' ? 'graph' : 'universe',
  }
}

export function sharedUrl(href: string, location: SharedLocation) {
  const link = new URL(href)
  link.search = ''
  link.hash = ''
  link.searchParams.set('repo', location.repository)
  if (location.path) link.searchParams.set('path', location.path)
  if (location.view === 'graph') link.searchParams.set('view', location.view)
  return link.href
}

export function removeSharedLocation(href: string) {
  const link = new URL(href)
  for (const parameter of ['repo', 'path', 'view']) link.searchParams.delete(parameter)
  return link.href
}

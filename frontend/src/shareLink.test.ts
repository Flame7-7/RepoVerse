import { describe, expect, it } from 'vitest'
import { readSharedLocation, removeSharedLocation, sharedUrl } from './shareLink'

describe('view links', () => {
  it('round-trips a file path with URL delimiters and non-ASCII characters', () => {
    const location = { repository: 'Flame7-7/RepoVerse', path: 'src/A+B #2/ñ?%.ts', view: 'graph' } as const
    const link = new URL(sharedUrl('https://demo.example/explorer?old=1#section', location))
    expect(link.pathname).toBe('/explorer')
    expect(link.hash).toBe('')
    expect(link.searchParams.has('old')).toBe(false)
    expect(readSharedLocation(link.search)).toEqual(location)
  })

  it('uses the repository root and the 3D view when no options are supplied', () => {
    const link = new URL(sharedUrl('https://demo.example/', {
      repository: 'pallets/click', path: '', view: 'universe',
    }))
    expect([...link.searchParams.keys()]).toEqual(['repo'])
    expect(readSharedLocation(link.search)).toEqual({ repository: 'pallets/click', path: '', view: 'universe' })
    expect(readSharedLocation('?repo=pallets%2Fclick&view=unknown')?.view).toBe('universe')
  })

  it.each(['https://elsewhere.example/a/b', 'a/..', 'a/b/c', 'a/.git', 'a/b\n'])(
    'rejects an invalid repository slug (%s)',
    (repository) => {
      expect(readSharedLocation(new URLSearchParams({ repo: repository }).toString())).toBeNull()
    },
  )

  it('clears navigation fields when returning home', () => {
    expect(removeSharedLocation('https://demo.example/explorer?repo=a%2Fb&path=src&view=graph&locale=en'))
      .toBe('https://demo.example/explorer?locale=en')
  })
})

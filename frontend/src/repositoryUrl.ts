const githubRepo = /^https:\/\/github\.com\/([a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?)\/([a-z0-9_.-]{1,100})\/?$/i

export function repositorySlug(url: string) {
  const match = githubRepo.exec(url.trim())
  if (!match) return null
  const name = match[2].replace(/\.git$/i, '')
  return name && name !== '.' && name !== '..' ? `${match[1]}/${name}` : null
}

export const isClickExample = (url: string) => repositorySlug(url)?.toLowerCase() === 'pallets/click'

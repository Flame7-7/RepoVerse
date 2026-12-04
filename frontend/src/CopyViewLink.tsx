import { Check, Link2 } from 'lucide-react'
import { useCallback, useState } from 'react'

export function CopyViewLink({ href }: { href: string }) {
  const [result, setResult] = useState<{ href: string; copied: boolean } | null>(null)
  const feedback = result?.href === href ? result : null
  const selectLink = useCallback((input: HTMLInputElement | null) => {
    input?.focus()
    input?.select()
  }, [])

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(href)
      setResult({ href, copied: true })
    } catch {
      setResult({ href, copied: false })
    }
  }

  return <div className="share-link" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setResult(null)
  }} onKeyDown={(event) => {
    if (event.key === 'Escape' && feedback) {
      event.stopPropagation()
      event.currentTarget.querySelector('button')?.focus()
      setResult(null)
    }
  }}>
    <button type="button" className="share-link-button" aria-label="Copy view link" title="Copy view link"
      onClick={() => { void copyLink() }}>
      {feedback?.copied ? <Check size={15} aria-hidden="true" /> : <Link2 size={15} aria-hidden="true" />}
      <span>Copy link</span>
    </button>
    <div className="share-link-status" role="status">
      {feedback?.copied && <span>Link copied</span>}
    </div>
    {feedback && !feedback.copied && <label className="share-link-manual">
      <span>Copy this view link</span>
      <input value={href} readOnly ref={selectLink} />
    </label>}
  </div>
}

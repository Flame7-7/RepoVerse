import { motion, useReducedMotion } from 'framer-motion'
import { Code2, Command, Github, LoaderCircle, Orbit } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { normalizeInput } from './api'
import { hash } from './graph'
import { isClickExample } from './repositoryUrl'

const examples = [
  { repo: 'pallets/click', language: 'Python', color: '#7ccdf7' },
  { repo: 'expressjs/express', language: 'JavaScript', color: '#f6d48a' },
  { repo: 'vitejs/vite', language: 'TypeScript', color: '#9d9aff' },
]

const stars = Array.from({ length: 94 }, (_, index) => {
  const seed = hash(`star-${index}`)
  return {
    left: `${(seed % 10000) / 100}%`,
    top: `${((seed >>> 12) % 1000) / 10}%`,
    '--delay': `${-index % 17}s`,
    '--size': index % 15 === 0 ? '2px' : '1px',
    '--opacity': ((seed >>> 18) % 7 + 2) / 18,
  }
})

export function Landing({ onExplore, loading, error, onCancel, initialInput = '' }: {
  onExplore: (input: string) => void
  loading: boolean
  error: string | null
  onCancel: () => void
  initialInput?: string
}) {
  const [input, setInput] = useState(initialInput)
  const field = useRef<HTMLInputElement>(null)
  const reducedMotion = useReducedMotion()
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        field.current?.focus()
      }
      if (event.key === 'Escape' && loading) onCancel()
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [loading, onCancel])
  function submit(event: FormEvent) {
    event.preventDefault()
    if (input.trim() && !loading) onExplore(input)
  }
  return (
    <motion.main
      className={`landing ${loading ? 'landing-loading' : ''}`}
      exit={reducedMotion ? { opacity: 0 } : { opacity: 0, scale: 1.12, filter: 'blur(16px)' }}
      transition={{ duration: reducedMotion ? 0.12 : 0.7, ease: [0.55, 0, 0.22, 1] }}
    >
      <div className="space-backdrop" aria-hidden="true">
        <div className="space-galaxy" />
        <div className="space-shade" />
        <div className="field-stars">
          {stars.map((style, index) => <i key={index} style={style} />)}
        </div>
        <div className="space-orbit space-orbit-outer" />
        <div className="space-orbit space-orbit-inner" />
      </div>
      <section className="landing-content" aria-label="Explore a GitHub repository">
        <div className="orbital-mark" aria-hidden="true"><Orbit size={31} strokeWidth={1.45} /></div>
        <h1>Repo<span>Verse</span></h1>
        <p className="landing-tagline">Every codebase is a universe.</p>
        <form className="launch-form" onSubmit={submit}>
          <div className="launch-input">
            <Github size={21} aria-hidden="true" />
            <input
              ref={field} aria-label="Public GitHub repository URL" placeholder="https://github.com/owner/repo"
              spellCheck={false} autoComplete="off" autoCapitalize="none" value={input}
              onChange={(event) => setInput(event.target.value)} maxLength={256} required
            />
            <kbd aria-hidden="true"><Command size={11} /> K</kbd>
            <button type="submit" disabled={loading}>
              {loading ? <LoaderCircle size={18} className="spin" /> : <Orbit size={18} />}
              <span>{loading ? 'Opening' : 'Explore'}</span>
            </button>
          </div>
          {loading && <div className="launch-state" role="status">
            {isClickExample(normalizeInput(input)) ? 'Opening the Click example' : 'Reading the GitHub file tree'} <button type="button" onClick={onCancel}>Cancel</button>
          </div>}
          {error && <p className="launch-error" role="alert">{error}</p>}
        </form>
        <div className="examples">
          <span>Try an example</span>
          <div className="example-links">
            {examples.map(({ repo, color, language }) => (
              <button key={repo} onClick={() => { setInput(`https://github.com/${repo}`); onExplore(repo) }}
                disabled={loading} title={repo === 'pallets/click' ? 'Python · bundled example' : language}>
                <Code2 size={14} style={{ color }} aria-hidden="true" /> {repo}
              </button>
            ))}
          </div>
        </div>
      </section>
    </motion.main>
  )
}

import { BookOpen, Braces, ExternalLink, FileCode2, GitFork, LoaderCircle, X } from 'lucide-react'
import { Highlight, themes } from 'prism-react-renderer'
import { useEffect, useRef, useState } from 'react'
import type { FileAnalysis, FileSource, GraphNode } from './api'
import { CodeExplainer } from './CodeExplainer'
import type { CodeQuestion } from './explain'
import { formatSize, languageColor } from './graph'

const grammar: Record<string, string> = {
  Python: 'python', JavaScript: 'jsx', TypeScript: 'tsx', Markdown: 'markdown',
  JSON: 'json', CSS: 'css', HTML: 'markup', YAML: 'yaml', TOML: 'toml',
  Go: 'go', Rust: 'rust', Shell: 'bash', Java: 'java', Ruby: 'ruby',
}

export function Inspector({ node, file, analysis, incoming, loading, error, url, onPick, onClose, onRetry, beginnerMode }: {
  node: GraphNode
  file: FileSource | null
  analysis: FileAnalysis | undefined
  incoming: GraphNode[]
  loading: boolean
  error: string | null
  url: string
  onPick: (id: string) => void
  onClose: () => void
  onRetry: () => void
  beginnerMode: boolean
}) {
  const [tab, setTab] = useState<'source' | 'imports' | 'symbols' | 'explain'>(beginnerMode ? 'explain' : 'source')
  const [activeLine, setActiveLine] = useState<number | null>(null)
  const [question, setQuestion] = useState<CodeQuestion | null>(null)
  const sourceRef = useRef<HTMLDivElement>(null)
  const selectionRef = useRef<CodeQuestion | null>(null)
  const section = !beginnerMode && tab === 'explain' ? 'source' : tab
  const imports = analysis?.imports ?? []
  const symbols = analysis?.symbols ?? []
  const status = analysis?.status ?? node.analysis
  useEffect(() => {
    if (section === 'source' && activeLine !== null) {
      const row = sourceRef.current?.querySelector<HTMLElement>(`[data-line="${activeLine}"]`)
      row?.scrollIntoView({ block: 'center' })
    }
  }, [section, activeLine, file])
  useEffect(() => {
    if (!beginnerMode || section !== 'source' || !file) return
    const container = sourceRef.current
    function rememberSelection() {
      const selection = window.getSelection()
      if (!selection?.rangeCount || selection.isCollapsed) return
      const range = selection.getRangeAt(0)
      if (!container?.contains(range.startContainer) || !container.contains(range.endContainer)) return
      const text = selection.toString().trim().slice(0, 120)
      if (!text) return
      const start = range.startContainer
      const element = start instanceof Element ? start : start.parentElement
      const value = Number(element?.closest('[data-line]')?.getAttribute('data-line'))
      selectionRef.current = { text, line: value > 0 ? value : undefined }
    }
    document.addEventListener('selectionchange', rememberSelection)
    return () => {
      document.removeEventListener('selectionchange', rememberSelection)
      selectionRef.current = null
    }
  }, [beginnerMode, section, file])

  function showLine(line: number) {
    setActiveLine(line)
    setTab('source')
  }

  return <aside className="inspector" aria-label="File inspector">
    <header className="inspector-head">
      <div className="inspector-title">
        <div className="file-emblem" style={{ color: languageColor(node.language) }}><FileCode2 size={20} /></div>
        <div>
          <h2 title={node.name}>{node.name}</h2>
          <p title={node.path}>{node.path}</p>
        </div>
        <button type="button" className="icon-button" onClick={onClose} title="Close file inspector" aria-label="Close file inspector"><X size={18} /></button>
      </div>
      <div className="inspector-meta">
        <span><i className="language-dot" style={{ backgroundColor: languageColor(node.language) }} />{node.language}</span>
        <span>{formatSize(node.size)}</span>
        <a href={file?.url ?? url} target="_blank" rel="noreferrer">GitHub <ExternalLink size={12} /></a>
      </div>
      {(status === 'unsupported' || status === 'partial' || status === 'too_large' || status === 'unavailable') && (
        <p className="analysis-note">
          {status === 'unsupported' ? 'Dependency analysis is unavailable for this file type.'
            : status === 'partial' ? 'Static analysis produced partial results.'
            : status === 'unavailable' ? 'The source loaded, but static analysis is unavailable.'
            : 'This file exceeds the source preview limit.'}
        </p>
      )}
    </header>
    <div className="inspector-tabs" aria-label="Inspector sections">
      <button className={section === 'source' ? 'chosen' : ''} aria-pressed={section === 'source'} onClick={() => setTab('source')}><FileCode2 size={14} /> Source</button>
      <button className={section === 'imports' ? 'chosen' : ''} aria-pressed={section === 'imports'} onClick={() => setTab('imports')}><GitFork size={14} /> Imports <span>{imports.length}</span></button>
      <button className={section === 'symbols' ? 'chosen' : ''} aria-pressed={section === 'symbols'} onClick={() => setTab('symbols')}><Braces size={14} /> Symbols <span>{symbols.length}</span></button>
      {beginnerMode && <button className={section === 'explain' ? 'chosen' : ''} aria-pressed={section === 'explain'}
        onClick={() => setTab('explain')}><BookOpen size={14} /> Explain</button>}
    </div>
    {section === 'explain' && <CodeExplainer analysis={analysis} language={node.language}
      question={question} onAsk={setQuestion} onJump={file ? showLine : undefined} onPick={onPick} />}
    {section === 'source' && beginnerMode && file && <div className="source-learning">
      <span>Select a word or line to learn about it.</span>
      <button type="button" onClick={() => {
        if (selectionRef.current) setQuestion(selectionRef.current)
        setTab('explain')
      }}><BookOpen size={13} aria-hidden="true" /> Explain selection</button>
    </div>}
    {section === 'source' && <div className="code-scroll" ref={sourceRef}>
      {loading && <p className="panel-message" role="status"><LoaderCircle size={16} className="spin" /> Loading source</p>}
      {error && !loading && <div className="panel-message source-error" role="alert">
        {error}
        {status !== 'too_large' && <button onClick={onRetry}>Retry source preview</button>}
      </div>}
      {file && <Highlight code={file.source.replace(/\n$/, '')} language={grammar[node.language ?? ''] ?? 'text'} theme={themes.nightOwl}>
        {({ className, tokens, getLineProps, getTokenProps }) => (
          <pre className={`code ${className}`} tabIndex={0} aria-label={`Source code of ${node.name}`}>
            {tokens.map((line, index) => {
              const lineProps = getLineProps({ line })
              return <div key={index} {...lineProps} data-line={index + 1}
                className={`${lineProps.className} code-line ${activeLine === index + 1 ? 'line-active' : ''}`}>
                <span className="line-number" aria-hidden="true">{index + 1}</span>
                <span className="line-text">{line.map((token, tokenIndex) => <span key={tokenIndex} {...getTokenProps({ token })} />)}</span>
              </div>
            })}
          </pre>
        )}
      </Highlight>}
    </div>}
    {section === 'imports' && <div className="inspector-list">
      <h3>Imports</h3>
      {imports.length ? imports.map((item, index) => item.target !== null
        ? <button key={index} className="relationship" onClick={() => onPick(item.target!)} title={item.target}>
          <span>{item.specifier}</span><small>Internal</small>
        </button>
        : <div key={index} className="relationship"><span>{item.specifier}</span>
          <small>{item.kind === 'external' ? 'External' : item.kind === 'standard' ? 'Standard library' : 'Unresolved'}</small></div>)
        : <p className="panel-message">{loading ? 'Looking for imports…'
          : status === 'complete' || status === 'partial' ? 'No static imports were detected.' : 'Import data is unavailable.'}</p>}
      <h3>Imported by</h3>
      {incoming.length ? incoming.map((item) => <button className="relationship" key={item.id} onClick={() => onPick(item.id)} title={item.path}>
        <span>{item.path}</span><small>Internal</small>
      </button>) : <p className="panel-message">No incoming links in the analyzed files.</p>}
    </div>}
    {section === 'symbols' && <div className="inspector-list">
      <h3>Functions &amp; classes</h3>
      {symbols.length ? symbols.map((item, index) => <button className="relationship" key={index} onClick={() => showLine(item.line)}>
        <span>{item.name}</span><small>{item.kind} · {item.line}</small>
      </button>) : <p className="panel-message">{loading ? 'Looking for symbols…'
        : status === 'complete' || status === 'partial' ? 'No functions or classes were detected.' : 'Symbol data is unavailable.'}</p>}
    </div>}
  </aside>
}

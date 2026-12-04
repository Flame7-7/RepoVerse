import { motion, useReducedMotion } from 'framer-motion'
import {
  BookOpen, Box, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, FileCode2, Folder,
  GitBranch, GitFork, Github, LoaderCircle, Network, Orbit, RotateCcw, Search, X,
} from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { describeError, fetchAnalysis, fetchSource, type Analysis, type FileSource, type Graph, type GraphNode } from './api'
import { BeginnerGuide } from './BeginnerGuide'
import { GraphView } from './GraphView'
import { bodyLayout, edgesInScope, graphDegree, locateFile, mergeEdges, nodeColor, PAGE_SIZE, scopedChildren, searchNodes, type GraphIndex } from './graph'
import { Inspector } from './Inspector'
import { useNavigation } from './navigation'
import { RenderBoundary } from './RenderBoundary'
import { CopyViewLink } from './CopyViewLink'
import { sharedUrl } from './shareLink'

export const preloadUniverse = () => import('./Universe')
const Universe = lazy(preloadUniverse)
const empty = { files: {}, edges: [], warnings: [], external_packages: [] } satisfies Analysis

function supports3D() {
  try {
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('webgl2')
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(context)
  } catch {
    return false
  }
}

function FileSearch({ nodes, open }: { nodes: GraphNode[]; open: (id: string) => void }) {
  const [query, setQuery] = useState('')
  const [visible, setVisible] = useState(false)
  const matches = useMemo(() => searchNodes(nodes, query), [nodes, query])
  function select(id: string) {
    open(id)
    setVisible(false)
    setQuery('')
  }
  return <div className="file-search" onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setVisible(false)
  }}>
    <form onSubmit={(event) => {
      event.preventDefault()
      if (matches[0]) select(matches[0].id)
    }}>
      <Search size={16} />
      <input value={query} placeholder="Find a file…" aria-label="Find a file or folder"
        onFocus={() => setVisible(true)} onChange={(event) => { setQuery(event.target.value); setVisible(true) }}
        onKeyDown={(event) => { if (event.key === 'Escape') setVisible(false) }} />
      {query && <button type="button" className="icon-button" onClick={() => setQuery('')} aria-label="Clear file search"><X size={14} /></button>}
    </form>
    {visible && query.trim() && <div className="file-results" aria-label="Matching paths">
      {matches.length ? matches.map((node) => <button key={node.id} onClick={() => select(node.id)}>
        {node.kind === 'file' ? <FileCode2 size={15} /> : <Folder size={15} />}
        <span><strong>{node.name}</strong><small>{node.path}</small></span>
      </button>) : <p>No matching paths.</p>}
    </div>}
  </div>
}

export function Explorer({ graph, url, index, missingPath, onHome, beginnerMode, onToggleBeginner }: {
  graph: Graph; url: string; onHome: () => void
  index: GraphIndex; missingPath: boolean
  beginnerMode: boolean; onToggleBeginner: () => void
}) {
  const repository = graph.repository
  const navigation = useNavigation()
  const { scope, selected, page, language, view, connections } = navigation
  const reducedMotion = useReducedMotion() ?? false
  const [webgl, setWebgl] = useState(supports3D)
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [scanAttempt, setScanAttempt] = useState(0)
  const [fileAttempt, setFileAttempt] = useState(0)
  const [fileResult, setFileResult] = useState<{ path: string; data: FileSource | null; error: string | null } | null>(null)
  const [openedSources, setOpenedSources] = useState<Record<string, FileSource['analysis']>>({})
  const [indexOpen, setIndexOpen] = useState(false)
  const [showMissingPath, setShowMissingPath] = useState(missingPath)
  const activeScope = index.byId.get(scope) ?? graph.nodes[0]
  const activeFile = selected === null ? undefined : index.byId.get(selected)
  const children = useMemo(() => scopedChildren(index, scope, language), [index, scope, language])
  const visible = useMemo(() => children.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE), [children, page])
  const bodies = useMemo(() => bodyLayout(activeScope, visible, page), [activeScope, visible, page])
  const edges = useMemo(() => {
    const additions = Object.fromEntries(Object.entries(openedSources).filter(([path]) =>
      !Object.hasOwn(analysis?.files ?? empty.files, path)))
    return mergeEdges((analysis ?? empty).edges, additions)
  }, [analysis, openedSources])
  const degrees = useMemo(() => graphDegree(edges), [edges])
  const visibleEdges = useMemo(() => connections ? edgesInScope(edges, scope, visible) : [],
    [connections, edges, scope, visible])
  const incoming = useMemo(() => edges.filter((edge) => edge.target === selected)
    .flatMap((edge) => {
      const node = index.byId.get(edge.source)
      return node ? [node] : []
    }), [edges, selected, index])
  const warnings = [...graph.warnings, ...(analysis?.warnings ?? [])]
  const scanPending = !analysis && !scanError
  const result = fileResult?.path === selected ? fileResult : null
  const fileAnalysis = activeFile && analysis && Object.hasOwn(analysis.files, activeFile.id)
    ? analysis.files[activeFile.id]
    : result?.data?.analysis
  const pageCount = Math.ceil(children.length / PAGE_SIZE)
  const view3D = view === 'universe' && webgl
  const link = sharedUrl(window.location.href, {
    repository: repository.full_name,
    path: selected ?? scope,
    view: view3D ? 'universe' : 'graph',
  })

  useEffect(() => {
    if (link !== window.location.href) window.history.replaceState(window.history.state, '', link)
  }, [link])

  useEffect(() => {
    const controller = new AbortController()
    fetchAnalysis(url, repository.revision, controller.signal).then((result) => {
      if (!controller.signal.aborted) setAnalysis(result)
    }).catch((error) => {
      if (!controller.signal.aborted) setScanError(describeError(error))
    })
    return () => controller.abort()
  }, [url, repository.revision, scanAttempt])

  useEffect(() => {
    if (selected === null) return
    const controller = new AbortController()
    fetchSource(url, repository.revision, selected, controller.signal).then((file) => {
      if (controller.signal.aborted) return
      setFileResult({ path: selected, data: file, error: null })
      setOpenedSources((previous) => ({ ...previous, [selected]: file.analysis }))
    }).catch((error) => {
      if (!controller.signal.aborted) setFileResult({ path: selected, data: null, error: describeError(error) })
    })
    return () => controller.abort()
  }, [selected, url, repository.revision, fileAttempt])

  useEffect(() => {
    function close(event: KeyboardEvent) {
      if (event.key === 'Escape' && !(event.target instanceof HTMLInputElement)) useNavigation.getState().closeFile()
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])

  const open = useCallback((id: string) => {
    const node = index.byId.get(id)
    if (!node) return
    setShowMissingPath(false)
    const state = useNavigation.getState()
    if (node.kind !== 'file') {
      const retained = !state.language || index.branchLanguages.get(id)?.has(state.language)
      state.open(id, null, 0, retained ? state.language : '')
      return
    }
    const location = locateFile(index, node, state.language)
    if (state.selected !== id) setFileResult(null)
    state.open(location.scope, id, location.page, location.language)
    setIndexOpen(false)
  }, [index])

  const fallback = useCallback(() => setWebgl(false), [])
  const breadcrumbs = scope ? scope.split('/') : []
  const graphView = <GraphView scope={activeScope} children={visible} edges={visibleEdges} selected={selected} onSelect={open} />

  return (
    <motion.main className="explorer" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      transition={{ duration: reducedMotion ? 0.12 : 0.38 }}>
      <header className="workspace-header">
        <button className="brand-button" onClick={onHome} aria-label="Explore another repository">
          <span><Orbit size={23} /></span> RepoVerse
        </button>
        <div className="repository-title">
          <a href={repository.url} target="_blank" rel="noreferrer" title="Open repository on GitHub"><Github size={16} /> {repository.full_name}</a>
          <span title="Default branch"><GitBranch size={13} /> {repository.default_branch}</span>
        </div>
        <CopyViewLink href={link} />
        <FileSearch nodes={graph.nodes} open={open} />
      </header>
      <div className="workspace-tools">
        <nav className="breadcrumbs" aria-label="Repository breadcrumbs">
          <button onClick={() => open('')} aria-current={!scope ? 'location' : undefined}>{repository.name}</button>
          {breadcrumbs.map((name, i) => <span key={i}>
            <ChevronRight size={13} />
            <button onClick={() => open(breadcrumbs.slice(0, i + 1).join('/'))}
              aria-current={i === breadcrumbs.length - 1 ? 'location' : undefined}>{name}</button>
          </span>)}
        </nav>
        <div className="view-actions">
          <button className="index-toggle" onClick={() => setIndexOpen(!indexOpen)} aria-expanded={indexOpen}><Folder size={15} /> Files</button>
          <div className="segmented" aria-label="Visualization view">
            <button className={view3D ? 'chosen' : ''} aria-label="Universe" aria-pressed={view3D} disabled={!webgl}
              title={webgl ? '3D universe' : 'WebGL unavailable'} onClick={() => navigation.setView('universe')}><Box size={15} /> <span>Universe</span></button>
            <button className={!view3D ? 'chosen' : ''} aria-label="Graph" aria-pressed={!view3D}
              onClick={() => navigation.setView('graph')}><Network size={15} /> <span>Graph</span></button>
          </div>
          <div className="select-wrap">
            <select aria-label="Filter by programming language" value={language} onChange={(event) => navigation.setLanguage(event.target.value)}>
              <option value="">All languages</option>
              {[...index.languages.keys()].sort().map((item) => <option key={item}>{item}</option>)}
            </select><ChevronDown size={14} />
          </div>
          <button className={`icon-button connection-toggle ${connections ? 'active' : ''}`} aria-label="Toggle dependency connections"
            aria-pressed={connections} title="Toggle dependency connections" onClick={navigation.toggleConnections}><GitFork size={16} /></button>
          {view3D && <button className="icon-button reset-camera" aria-label="Reset camera" title="Reset camera" onClick={navigation.resetCamera}><RotateCcw size={16} /></button>}
          <button type="button" className={`beginner-toggle ${beginnerMode ? 'active' : ''}`}
            aria-label="Beginner mode" aria-pressed={beginnerMode} title="Beginner mode" onClick={onToggleBeginner}>
            <BookOpen size={16} aria-hidden="true" /> <span>Beginner mode</span>
          </button>
        </div>
      </div>
      {beginnerMode && <BeginnerGuide view3D={view3D} />}
      {showMissingPath && <p className="shared-path-notice" role="status">
        Couldn’t find the linked file or folder. Showing the repository root.
      </p>}
      <div className="workspace-body">
        <aside className={`directory ${indexOpen ? 'index-open' : ''}`} aria-label="Directory contents">
          <div className="directory-head">
            <span><Folder size={15} /> {scope ? 'Directory' : 'Repository'}</span>
            <small>{children.length} {children.length === 1 ? 'item' : 'items'}</small>
          </div>
          <div className="directory-list">
            {scope && <button className="directory-up" onClick={() => open(activeScope.parent_id ?? '')}><ChevronLeft size={15} /> Parent directory</button>}
            {visible.map((node) => <button key={node.id} className={selected === node.id ? 'active' : ''} onClick={() => open(node.id)}
              title={node.path} aria-current={selected === node.id ? 'true' : undefined}>
              {node.kind === 'directory' ? <Folder size={15} style={{ color: nodeColor(node) }} />
                : <FileCode2 size={15} style={{ color: nodeColor(node) }} />}
              <span>{node.name}</span>
              {node.kind === 'directory' && <ChevronRight size={13} className="directory-arrow" />}
            </button>)}
            {!children.length && <p className="panel-message">No visible items in this directory.</p>}
          </div>
          {pageCount > 1 && <div className="pagination">
            <button className="icon-button" onClick={() => navigation.setPage(page - 1)} disabled={page === 0} aria-label="Previous directory page"><ChevronLeft size={16} /></button>
            <span>{page + 1} / {pageCount}</span>
            <button className="icon-button" onClick={() => navigation.setPage(page + 1)} disabled={page + 1 >= pageCount} aria-label="Next directory page"><ChevronRight size={16} /></button>
          </div>}
        </aside>
        <section className={`viewport ${view3D ? 'viewport-3d' : 'viewport-2d'}`} aria-label="Repository visualization">
          <div className="viewport-caption">
            <span>{view3D ? <Orbit size={15} /> : <Network size={15} />}{view3D ? 'Orbital view' : 'Architecture graph'}</span>
            <strong title={activeScope.path || activeScope.name}>{activeScope.name}</strong>
          </div>
          {view3D ? <RenderBoundary onError={fallback} fallback={graphView}>
            <Suspense fallback={<div className="scene-loader"><LoaderCircle size={19} className="spin" /> Rendering universe</div>}>
              <Universe bodies={bodies} edges={visibleEdges} degrees={degrees} selected={selected}
                focusCamera={navigation.focusCamera} version={navigation.cameraVersion} onSelect={open} reducedMotion={reducedMotion} onFallback={fallback} />
            </Suspense>
          </RenderBoundary> : graphView}
          <div className="viewport-help">
            {!webgl ? <><CircleHelp size={14} /> WebGL is unavailable. Showing the 2D graph.</> :
              view3D ? <><CircleHelp size={14} />
                <span className="mouse-help">Drag to orbit · Scroll to zoom · Right-drag to pan</span>
                <span className="touch-help">Drag to orbit · Pinch to zoom · Two fingers to pan</span>
              </> : null}
          </div>
        </section>
        {activeFile && <Inspector key={activeFile.id} node={activeFile} file={result?.data ?? null}
          analysis={fileAnalysis} beginnerMode={beginnerMode}
          incoming={incoming} loading={!result} error={result?.error ?? null}
          url={`${repository.url}/blob/${repository.revision}/${activeFile.path.split('/').map(encodeURIComponent).join('/')}`}
          onPick={open} onClose={navigation.closeFile}
          onRetry={() => { setFileResult(null); setFileAttempt((attempt) => attempt + 1) }} />}
      </div>
      <footer className="workspace-footer">
        <div className="repository-counts">
          <span>{index.fileCount.toLocaleString()} files</span>
          <span>{edges.length.toLocaleString()} links</span>
          {analysis && <span>{analysis.external_packages.length} external packages</span>}
        </div>
        <div className="analysis-status">
          {scanPending && <span role="status"><LoaderCircle className="spin" size={14} /> Analyzing imports</span>}
          {scanError && <button className="retry-scan" onClick={() => { setScanError(null); setScanAttempt(scanAttempt + 1) }}
            title={scanError}>Analysis failed · Retry</button>}
          {warnings.length > 0 && <details className="warning-list">
            <summary>{warnings.length} {warnings.length === 1 ? 'analysis note' : 'analysis notes'}</summary>
            <ul>{warnings.map((item) => <li key={item.code}>{item.message}</li>)}</ul>
          </details>}
          <a className="revision-link" href={`${repository.url}/commit/${repository.revision}`} target="_blank" rel="noreferrer">{repository.revision.slice(0, 7)}</a>
        </div>
      </footer>
    </motion.main>
  )
}

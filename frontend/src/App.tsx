import { AnimatePresence, MotionConfig } from 'framer-motion'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { describeError, fetchGraph, normalizeInput, type Graph } from './api'
import { indexGraph, locateFile, type GraphIndex } from './graph'
import { Landing } from './Landing'
import { useNavigation } from './navigation'
import { readSharedLocation, removeSharedLocation, type SharedLocation } from './shareLink'

const loadExplorer = () => import('./Explorer')
const Explorer = lazy(() => loadExplorer().then((module) => ({ default: module.Explorer })))

export default function App() {
  const [initialLink] = useState(() => readSharedLocation(window.location.search))
  const [landingInput, setLandingInput] = useState(initialLink ? normalizeInput(initialLink.repository) : '')
  const [opened, setOpened] = useState<{
    graph: Graph; url: string; index: GraphIndex; missingPath: boolean
  } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(() =>
    !initialLink && new URLSearchParams(window.location.search).has('repo')
      ? 'This link is invalid. Enter a public GitHub repository URL.'
      : null)
  const [beginnerMode, setBeginnerMode] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const cancel = useCallback(() => {
    pending.current?.abort()
    pending.current = null
    setLoading(false)
  }, [])
  const explore = useCallback(async (input: string, shared?: SharedLocation) => {
    cancel()
    if (shared?.view !== 'graph') {
      void loadExplorer().then((module) => module.preloadUniverse()).catch(() => undefined)
    }
    const url = normalizeInput(input)
    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    setError(null)
    try {
      const graph = await fetchGraph(url, controller.signal)
      if (controller.signal.aborted) return
      const index = indexGraph(graph.nodes)
      const target = shared?.path ? index.byId.get(shared.path) : undefined
      const navigation = useNavigation.getState()
      navigation.reset()
      if (shared) navigation.setView(shared.view)
      if (target?.kind === 'file') {
        const location = locateFile(index, target, '')
        navigation.open(location.scope, target.id, location.page)
      } else if (target) {
        navigation.open(target.id)
      }
      setOpened({ graph, url, index, missingPath: Boolean(shared?.path && !target) })
    } catch (problem) {
      if (!controller.signal.aborted) setError(describeError(problem))
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setLoading(false)
      }
    }
  }, [cancel])

  useEffect(() => {
    if (initialLink) void explore(initialLink.repository, initialLink)
    return () => pending.current?.abort()
  }, [explore, initialLink])

  function submit(input: string) {
    const retry = normalizeInput(input) === landingInput ? initialLink : null
    void explore(input, retry ?? undefined)
  }

  function goHome() {
    const href = removeSharedLocation(window.location.href)
    window.history.replaceState(window.history.state, '', href)
    setLandingInput('')
    setOpened(null)
  }
  return (
    <MotionConfig reducedMotion="user">
      <Suspense fallback={<main className="landing" role="status">Opening the repository</main>}>
        <AnimatePresence mode="wait" initial={false}>
          {opened
            ? <Explorer key={opened.graph.repository.revision} {...opened} onHome={goHome}
              beginnerMode={beginnerMode} onToggleBeginner={() => setBeginnerMode((enabled) => !enabled)} />
            : <Landing key="landing" initialInput={landingInput}
              onExplore={submit} loading={loading} error={error} onCancel={cancel} />}
        </AnimatePresence>
      </Suspense>
    </MotionConfig>
  )
}

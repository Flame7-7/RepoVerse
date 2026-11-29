import { AnimatePresence, MotionConfig } from 'framer-motion'
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import { describeError, fetchGraph, normalizeInput, type Graph } from './api'
import { Landing } from './Landing'
import { useNavigation } from './navigation'

const loadExplorer = () => import('./Explorer')
const Explorer = lazy(() => loadExplorer().then((module) => ({ default: module.Explorer })))

export default function App() {
  const [opened, setOpened] = useState<{ graph: Graph; url: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [beginnerMode, setBeginnerMode] = useState(false)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const cancel = useCallback(() => {
    pending.current?.abort()
    pending.current = null
    setLoading(false)
  }, [])
  async function explore(input: string) {
    cancel()
    void loadExplorer().then((module) => module.preloadUniverse()).catch(() => undefined)
    const url = normalizeInput(input)
    const controller = new AbortController()
    pending.current = controller
    setLoading(true)
    setError(null)
    try {
      const graph = await fetchGraph(url, controller.signal)
      if (controller.signal.aborted) return
      useNavigation.getState().reset()
      setOpened({ graph, url })
    } catch (problem) {
      if (!controller.signal.aborted) setError(describeError(problem))
    } finally {
      if (pending.current === controller) {
        pending.current = null
        setLoading(false)
      }
    }
  }
  return (
    <MotionConfig reducedMotion="user">
      <Suspense fallback={<main className="landing" role="status">Opening the repository</main>}>
        <AnimatePresence mode="wait" initial={false}>
          {opened
            ? <Explorer key={opened.graph.repository.revision} {...opened} onHome={() => setOpened(null)}
              beginnerMode={beginnerMode} onToggleBeginner={() => setBeginnerMode((enabled) => !enabled)} />
            : <Landing key="landing" onExplore={explore} loading={loading} error={error} onCancel={cancel} />}
        </AnimatePresence>
      </Suspense>
    </MotionConfig>
  )
}

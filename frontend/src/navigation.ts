import { create } from 'zustand'

interface Navigation {
  scope: string
  selected: string | null
  language: string
  view: 'universe' | 'graph'
  connections: boolean
  page: number
  cameraVersion: number
  focusCamera: boolean
  open: (scope: string, selected?: string | null, page?: number, language?: string) => void
  closeFile: () => void
  setView: (view: Navigation['view']) => void
  setLanguage: (language: string) => void
  toggleConnections: () => void
  setPage: (page: number) => void
  resetCamera: () => void
  reset: () => void
}

const initial = {
  scope: '', selected: null, language: '', view: 'universe',
  connections: true, page: 0, cameraVersion: 0, focusCamera: true,
} as const

export const useNavigation = create<Navigation>((set) => ({
  ...initial,
  open: (scope, selected = null, page = 0, language) => set((state) => ({
    scope, selected, page, language: language ?? state.language,
    cameraVersion: state.cameraVersion + 1, focusCamera: true,
  })),
  closeFile: () => set((state) => ({ selected: null, cameraVersion: state.cameraVersion + 1 })),
  setView: (view) => set({ view }),
  setLanguage: (language) => set({ language, page: 0, selected: null }),
  toggleConnections: () => set((state) => ({ connections: !state.connections })),
  setPage: (page) => set((state) => ({ page, selected: null, cameraVersion: state.cameraVersion + 1 })),
  resetCamera: () => set((state) => ({ cameraVersion: state.cameraVersion + 1, focusCamera: false })),
  reset: () => set(initial),
}))

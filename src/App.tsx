import { useEffect } from 'react'
import { HashRouter } from 'react-router'
import { AppRoutes } from './app/routes'
import { TopBar } from './components/ui/TopBar'
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts'
import { useLockSounds } from './hooks/useLockSounds'
import { useScenarioPlayer } from './hooks/useScenarioPlayer'

export default function App() {
  useScenarioPlayer()
  useKeyboardShortcuts()
  useLockSounds()

  useEffect(() => {
    // Remove the static loading screen from index.html once React has painted.
    document.getElementById('boot-loader')?.remove()
  }, [])

  return (
    <HashRouter>
      <div className="flex h-full flex-col overflow-hidden bg-[radial-gradient(ellipse_at_top,#1a2550_0%,#0a1024_45%,#05070f_100%)] font-sans">
        <button
          type="button"
          onClick={() => document.getElementById('main-panel')?.focus()}
          className="sr-only-focusable absolute left-2 top-2 z-[60] rounded bg-sky-500 px-3 py-2 text-sm font-semibold text-slate-950"
        >
          Skip to step details
        </button>
        <TopBar />
        <AppRoutes />
      </div>
    </HashRouter>
  )
}

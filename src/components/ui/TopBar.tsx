import { Link, NavLink, useLocation } from 'react-router'
import { dgLearnScenarios, learnScenarios, racLearnScenarios } from '../../data/scenarios'
import { useExplorerStore } from '../../store/useExplorerStore'
import { NextIcon, PauseIcon, PlayIcon, PrevIcon, ResetIcon } from './icons'

/** Main tabs share the 3D scene; the others are reference pages. */
const TABS: { to: string; label: string }[] = [
  { to: '/learn', label: 'Learn' },
  { to: '/lab', label: 'Lab' },
  { to: '/troubleshoot', label: 'Troubleshoot' },
  { to: '/dataguard', label: 'Data Guard' },
  { to: '/rac', label: 'RAC' },
]
const PAGES: { to: string; label: string }[] = [
  { to: '/learning-path', label: 'Learning path' },
  { to: '/compare', label: 'Compare' },
  { to: '/glossary', label: 'Glossary' },
]
const tabClass = ({ isActive }: { isActive: boolean }) =>
  `whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition ${isActive ? 'bg-sky-500/25 text-sky-100' : 'text-slate-300 hover:bg-white/10 hover:text-slate-100'}`

const btn =
  'flex h-8 items-center gap-1.5 rounded-md border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40'

export function TopBar() {
  const scenarioId = useExplorerStore((s) => s.scenarioId)
  const isPlaying = useExplorerStore((s) => s.isPlaying)
  const stepIndex = useExplorerStore((s) => s.stepIndex)
  const speed = useExplorerStore((s) => s.speed)
  const view = useExplorerStore((s) => s.view)
  const labKind = useExplorerStore((s) => s.labKind)
  const { setScenario, play, pause, prev, next, reset, setSpeed, goToStep } = useExplorerStore.getState()
  const path = useLocation().pathname
  const dgLearn = view === 'dataguard' && path === '/dataguard'
  const racLearn = view === 'rac' && path === '/rac'
  const showPlayer = view === 'explorer' || (view === 'lab' && labKind === 'undo') || dgLearn || racLearn

  return (
    <header className="z-10 flex flex-wrap items-center gap-3 border-b border-white/10 bg-[#0a1024]/85 px-4 py-2 backdrop-blur">
      <Link to="/" className="mr-2 flex items-center gap-2 rounded-md text-left" aria-label="Oracle Architecture Explorer, go to the home page">
        <img src="./favicon.svg" alt="" width={28} height={28} className="h-7 w-7" />
        <span className="text-sm font-bold tracking-wide whitespace-nowrap text-white">Oracle Architecture Explorer</span>
      </Link>

      <nav className="scroll-thin flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-sky-400/25 bg-sky-500/[0.06] p-0.5" aria-label="Modes">
        {TABS.map((n) => (
          <NavLink key={n.to} to={n.to} className={tabClass}>
            {n.label}
          </NavLink>
        ))}
      </nav>
      <nav className="scroll-thin flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-white/10 bg-white/[0.03] p-0.5" aria-label="Pages">
        {PAGES.map((n) => (
          <NavLink key={n.to} to={n.to} className={tabClass}>
            {n.label}
          </NavLink>
        ))}
      </nav>

      {view === 'lab' && (
        <nav className="flex items-center gap-1 rounded-lg border border-amber-400/30 bg-amber-400/[0.06] p-0.5" aria-label="Lab">
          <NavLink to="/lab/undo" className={tabClass}>
            Undo Lab
          </NavLink>
          <NavLink to="/lab/lock" className={tabClass}>
            Lock Lab
          </NavLink>
          <NavLink to="/lab/index" className={tabClass}>
            Index Lab
          </NavLink>
        </nav>
      )}

      {view === 'dataguard' && (
        <nav className="flex items-center gap-1 rounded-lg border border-emerald-400/30 bg-emerald-400/[0.06] p-0.5" aria-label="Data Guard">
          <NavLink to="/dataguard" end className={tabClass}>
            Learn
          </NavLink>
          <NavLink to="/dataguard/sandbox" className={tabClass}>
            Sandbox
          </NavLink>
          <NavLink to="/dataguard/cases" className={tabClass}>
            Cases
          </NavLink>
        </nav>
      )}

      {view === 'rac' && (
        <nav className="flex items-center gap-1 rounded-lg border border-fuchsia-400/30 bg-fuchsia-400/[0.06] p-0.5" aria-label="RAC">
          <NavLink to="/rac" end className={tabClass}>
            Learn
          </NavLink>
          <NavLink to="/rac/sandbox" className={tabClass}>
            Sandbox
          </NavLink>
          <NavLink to="/rac/cases" className={tabClass}>
            Cases
          </NavLink>
        </nav>
      )}

      {(view === 'explorer' || dgLearn || racLearn) && (
        <label className="flex items-center gap-2 text-xs text-slate-400">
          Scenario
          <select
            value={scenarioId}
            onChange={(e) => setScenario(e.target.value)}
            className="h-8 max-w-64 rounded-md border border-white/10 bg-[#121a36] px-2 text-xs text-slate-100 outline-none focus:border-sky-400"
          >
            {(dgLearn ? dgLearnScenarios : racLearn ? racLearnScenarios : learnScenarios).map((s) => (
              <option key={s.id} value={s.id}>
                {s.title}
              </option>
            ))}
          </select>
        </label>
      )}

      {showPlayer && (
        <>

      <div className="flex items-center gap-1.5">
        <button className={btn} onClick={prev} disabled={stepIndex <= 0} title="Previous step (←)">
          <PrevIcon /> Prev
        </button>
        {isPlaying ? (
          <button className={`${btn} border-amber-400/40 bg-amber-400/15 text-amber-200`} onClick={pause} title="Pause (Space)">
            <PauseIcon /> Pause
          </button>
        ) : (
          <button className={`${btn} border-sky-400/50 bg-sky-500/20 text-sky-100`} onClick={play} title="Play (Space)">
            <PlayIcon /> Play
          </button>
        )}
        <button className={btn} onClick={() => (stepIndex < 0 ? goToStep(0) : next())} title="Next step (→)">
          Next <NextIcon />
        </button>
        <button className={btn} onClick={reset} title="Reset scenario">
          <ResetIcon /> Reset
        </button>
      </div>

      <label className="flex items-center gap-2 text-xs text-slate-400">
        Speed
        <input type="range" min={0.25} max={2.5} step={0.25} value={speed} onChange={(e) => setSpeed(Number(e.target.value))} className="w-20" />
        <span className="w-9 tabular-nums text-slate-200">{speed.toFixed(2).replace(/\.?0+$/, '')}x</span>
      </label>

        </>
      )}
    </header>
  )
}

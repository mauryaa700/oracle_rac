import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router'
import { DbaConsole } from '../components/ui/DbaConsole'
import { DiagnosisForm } from '../components/ui/DiagnosisForm'
import { EvidenceNotebook } from '../components/ui/EvidenceNotebook'
import { InspectPopup } from '../components/ui/InspectPopup'
import { ResultsPage } from '../components/ui/ResultsPage'
import { SceneViewport } from '../components/ui/SceneViewport'
import { StepCaption } from '../components/ui/StepCaption'
import { SymptomCard } from '../components/ui/SymptomCard'
import { caseById } from '../data/cases'
import { useCaseStore } from '../engine/caseEngine'
import type { Case } from '../engine/caseTypes'
import { clockAt, duration } from '../engine/caseViews'
import { MAX_HINTS, POINTS, type DiagnosisAnswers } from '../engine/scoring'
import { useCaseProgress, useCaseStatus } from '../store/progressStore'
import { useExplorerStore } from '../store/useExplorerStore'

const TICK = 0.25

/** One troubleshooting case: ticket, scene in troubleshoot mode, evidence notebook, DBA console, diagnosis, results. */
export function TroubleshootCase() {
  const { caseId } = useParams()
  const c = caseId ? caseById[caseId] : undefined
  if (!c) return <Missing />
  return <CaseGate key={c.id} c={c} />
}

function CaseGate({ c }: { c: Case }) {
  const status = useCaseStatus(c.id, c.relatedModule)
  if (status === 'Locked') return <LockedCase c={c} />
  return <CaseRoom c={c} />
}

function startCase(c: Case) {
  useCaseStore.getState().start(c)
  useExplorerStore.getState().enterMode('troubleshoot', { scenarioId: c.scene.hostScenarioId, caseScene: { show: c.scene.show, hide: c.scene.hide } })
  if (c.scene.camera) useExplorerStore.getState().flyTo(c.scene.camera)
}

function CaseRoom({ c }: { c: Case }) {
  const phase = useCaseStore((s) => s.phase)
  const loaded = useCaseStore((s) => s.caseDef?.id === c.id)

  // Load the case and put the shared scene into troubleshoot mode (fresh state, nothing from Learn).
  useEffect(() => {
    startCase(c)
    return () => {
      useCaseStore.getState().leave()
      useExplorerStore.getState().enterMode('learn')
    }
  }, [c])

  // Data Guard cases: the scene shows the case's Data Guard state.
  useEffect(() => {
    const push = () => {
      const st = useCaseStore.getState().run?.state
      const dg = st?.dg ?? null
      const rac = st?.rac ?? null
      if (useExplorerStore.getState().dgCase !== dg) useExplorerStore.setState({ dgCase: dg })
      if (useExplorerStore.getState().racCase !== rac) useExplorerStore.setState({ racCase: rac })
    }
    push()
    const unsub = useCaseStore.subscribe(push)
    return () => {
      unsub()
      useExplorerStore.setState({ dgCase: null, racCase: null })
    }
  }, [c])

  // The simulated clock runs while you investigate: waits grow, queues get longer.
  useEffect(() => {
    if (phase !== 'investigate') return
    const id = window.setInterval(() => useCaseStore.getState().tick(TICK), TICK * 1000)
    return () => window.clearInterval(id)
  }, [phase])

  // Clicking a component in the scene opens its Inspect popup (one investigation step).
  useEffect(
    () =>
      useExplorerStore.subscribe((s, prev) => {
        if (s.sceneMode === 'troubleshoot' && s.selectedId && s.selectedId !== prev.selectedId) {
          useCaseStore.getState().inspectComponent(s.selectedId)
          useExplorerStore.getState().select(null)
        }
      }),
    [],
  )

  if (!loaded) return null

  const submit = (a: DiagnosisAnswers) => {
    const r = useCaseStore.getState().submit(a)
    if (r) useCaseProgress.getState().recordAttempt(c.id, r.total, r.badge)
    useExplorerStore.getState().startReplay(c.replayScenarioId, c.replayOptions, c.replayUndoLab)
  }

  if (phase === 'results') {
    return (
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto md:flex-row md:overflow-hidden">
        <main className="relative flex h-[55vh] min-w-0 shrink-0 flex-col md:h-auto md:flex-1">
          <div className="border-b border-white/10 px-4 py-2">
            <SymptomCard caseDef={c} />
          </div>
          <SceneViewport mode="learn">
            <StepCaption />
          </SceneViewport>
        </main>
        <aside className="scroll-thin w-full shrink-0 border-t border-white/10 bg-[#0a1024]/92 p-4 md:w-[36%] md:min-w-[340px] md:max-w-[540px] md:overflow-y-auto md:border-l md:border-t-0">
          <ResultsPage onRetry={() => startCase(c)} />
        </aside>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <CaseHeader c={c} />
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <main className="relative flex h-[50vh] min-w-0 shrink-0 flex-col md:h-auto md:flex-1">
          <SceneViewport mode="troubleshoot">
            <InspectPopup />
            <CaseMessages />
            <SceneHint />
          </SceneViewport>
        </main>
        <aside className="flex w-full shrink-0 flex-col border-t border-white/10 bg-[#0a1024]/92 md:w-80 md:border-l md:border-t-0">
          <EvidenceNotebook />
          <HintBox c={c} />
        </aside>
      </div>
      <div className="h-[34vh] min-h-[200px] shrink-0">
        <DbaConsole />
      </div>
      {phase === 'diagnose' && <DiagnosisForm onSubmit={submit} />}
    </div>
  )
}

function CaseHeader({ c }: { c: Case }) {
  const run = useCaseStore((s) => s.run)!
  const { togglePause, setPhase } = useCaseStore.getState()
  return (
    <div className="flex flex-col gap-2 border-b border-white/10 bg-[#0a1024]/70 px-4 py-2 lg:flex-row lg:items-center">
      <SymptomCard caseDef={c} />
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        <div className="rounded-md border border-white/10 bg-black/40 px-2.5 py-1 text-center font-mono" aria-label="Case clock">
          <div className={`text-sm tabular-nums ${run.paused ? 'text-amber-300' : 'text-white'}`}>{clockAt(c, run.state.t)}</div>
          <div className="text-[10px] text-slate-500">{run.paused ? 'time paused' : `+${duration(run.state.t)}`}</div>
        </div>
        <div className="rounded-md border border-white/10 bg-black/40 px-2.5 py-1 text-center" aria-label="Investigation steps">
          <div className="text-sm font-semibold tabular-nums text-white">{run.steps}</div>
          <div className="text-[10px] text-slate-500">steps</div>
        </div>
        <button
          type="button"
          onClick={togglePause}
          title={`Stops the simulated clock. Costs ${POINTS.pause} points each time you pause.`}
          className="rounded-md border border-amber-400/40 px-2.5 py-1.5 text-xs text-amber-100 hover:bg-amber-400/15"
        >
          {run.paused ? '▶ Resume time' : `⏸ Pause time (-${POINTS.pause})`}
        </button>
        <button
          type="button"
          onClick={() => setPhase('diagnose')}
          className="rounded-lg bg-sky-500 px-3.5 py-1.5 text-sm font-semibold text-slate-950 shadow-[0_0_20px_rgba(56,189,248,0.3)] hover:bg-sky-400"
        >
          I'm ready to diagnose
        </button>
      </div>
    </div>
  )
}

function HintBox({ c }: { c: Case }) {
  const hints = useCaseStore((s) => s.hints)
  const hint = useCaseStore((s) => s.hint)
  return (
    <section className="border-t border-white/10 p-3" aria-label="Hints">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Hints</h3>
        <button
          type="button"
          onClick={hint}
          disabled={hints.length >= MAX_HINTS}
          className="rounded border border-white/15 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/10 disabled:opacity-40"
        >
          {hints.length >= MAX_HINTS ? 'No hints left' : `Get hint ${hints.length + 1}/${MAX_HINTS} (-${POINTS.hint})`}
        </button>
      </div>
      {hints.map((h, i) => (
        <p key={i} className="mt-1.5 rounded bg-violet-500/10 p-2 text-xs leading-snug text-violet-100">
          <b>{i + 1}.</b> {h}
        </p>
      ))}
      {hints.length === 0 && <p className="mt-1 text-[11px] text-slate-500">{c.hints.length} hints, each more specific than the last.</p>}
    </section>
  )
}

/** Messages from the case timeline ("another user reports…"), shown for a few seconds. */
function CaseMessages() {
  const msg = useCaseStore((s) => s.run?.messages.at(-1))
  const [shown, setShown] = useState<string | null>(null)
  useEffect(() => {
    if (!msg) return
    setShown(msg.text)
    const id = window.setTimeout(() => setShown(null), 7000)
    return () => window.clearTimeout(id)
  }, [msg])
  if (!shown) return null
  return (
    <div role="status" className="absolute right-3 top-3 z-40 max-w-xs rounded-lg border border-amber-300/40 bg-[#1b1708]/95 px-3 py-2 text-xs text-amber-50 shadow-xl">
      <span className="mr-1">📞</span>
      {shown}
    </div>
  )
}

function SceneHint() {
  const steps = useCaseStore((s) => s.run?.steps ?? 0)
  const renderMode = useExplorerStore((s) => s.renderMode)
  const setRenderMode = useExplorerStore((s) => s.setRenderMode)
  return (
    <div className="absolute bottom-3 left-3 right-3 z-30 flex items-end justify-between gap-2">
      {steps === 0 ? (
        <p className="pointer-events-none rounded-md bg-black/60 px-2.5 py-1.5 text-xs text-slate-200">Click any part of the database to inspect it.</p>
      ) : (
        <span />
      )}
      <div className="flex gap-1.5">
        {renderMode === '3d' && (
          <button
            type="button"
            onClick={() => useExplorerStore.getState().resetCamera()}
            className="rounded-md border border-white/10 bg-[#0a1024]/80 px-2 py-1 text-xs text-slate-200 hover:bg-white/15"
          >
            Reset camera
          </button>
        )}
        <button
          type="button"
          onClick={() => setRenderMode(renderMode === '3d' ? '2d' : '3d')}
          className="rounded-md border border-sky-400/40 bg-sky-500/10 px-2 py-1 text-xs text-sky-100 hover:bg-sky-500/25"
        >
          {renderMode === '3d' ? '2D view' : '3D view'}
        </button>
      </div>
    </div>
  )
}

function LockedCase({ c }: { c: Case }) {
  const setUnlockAll = useCaseProgress((s) => s.setUnlockAll)
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="max-w-md rounded-lg border border-white/10 bg-white/[0.04] p-6 text-center">
        <div className="text-3xl">🔒</div>
        <h1 className="mt-2 text-lg font-semibold text-white">{c.title}</h1>
        <p className="mt-2 text-sm text-slate-300">This case opens when you finish its Learn module. Play its scenarios to the last step, then come back.</p>
        <div className="mt-4 flex justify-center gap-2">
          <Link to={c.relatedModule === 'dataguard' ? '/dataguard' : c.relatedModule === 'rac' ? '/rac' : '/learn'} className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400">
            Go to Learn
          </Link>
          <button type="button" onClick={() => setUnlockAll(true)} className="rounded-lg border border-white/20 px-4 py-2 text-sm text-slate-200 hover:bg-white/10">
            Practice mode: open all cases
          </button>
        </div>
      </div>
    </div>
  )
}

function Missing() {
  return (
    <div className="flex flex-1 items-center justify-center text-sm text-slate-300">
      That case does not exist. <Link to="/troubleshoot" className="ml-1 text-sky-300 underline">See all cases</Link>
    </div>
  )
}

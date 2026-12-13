import { scenarioById } from '../../data/scenarios'
import { getActiveSteps, getWorldState, useExplorerStore } from '../../store/useExplorerStore'

/** Horizontal SCN timeline for the read consistency module: markers light up as the scenario plays. */
export function ScnTimeline() {
  const scenarioId = useExplorerStore((s) => s.scenarioId)
  const options = useExplorerStore((s) => s.options)
  const undoLab = useExplorerStore((s) => s.undoLab)
  const stepIndex = useExplorerStore((s) => s.stepIndex)
  const scn = useExplorerStore((s) => getWorldState(s).scn)
  if (scenarioById[scenarioId].module !== 'undo') return null

  const steps = getActiveSteps({ scenarioId, options, undoLab })
  const markers = steps.map((st, i) => ({ label: st.scnMarker, index: i })).filter((m): m is { label: string; index: number } => !!m.label)
  const goToStep = useExplorerStore.getState().goToStep

  return (
    <div className="border-t border-white/10 bg-[#0a1024]/90 px-4 pb-2 pt-2" role="region" aria-label="SCN timeline">
      <div className="mb-1 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        <span>SCN timeline</span>
        {scn !== undefined && (
          <span className="font-mono normal-case text-yellow-300">
            current SCN {scn}
          </span>
        )}
      </div>
      <div className="relative mx-14 h-12">
        <div className="absolute left-0 right-0 top-3 h-0.5 rounded bg-white/15" />
        <div
          className="absolute left-0 top-3 h-0.5 rounded bg-yellow-300/80 transition-all duration-700"
          style={{ width: `${progressWidth(markers, stepIndex)}%` }}
        />
        {markers.map((m, k) => {
          const lit = stepIndex >= m.index
          const left = markers.length === 1 ? 50 : (k / (markers.length - 1)) * 100
          const isError = m.label.startsWith('ORA')
          return (
            <button
              key={m.label}
              type="button"
              onClick={() => goToStep(m.index)}
              className="absolute top-0 flex -translate-x-1/2 flex-col items-center gap-1"
              style={{ left: `${left}%` }}
              aria-label={`Go to: ${m.label}`}
            >
              <span
                className={`h-3.5 w-3.5 rounded-full border-2 transition ${
                  lit ? (isError ? 'border-red-300 bg-red-500 shadow-[0_0_10px_#ef4444]' : 'border-yellow-200 bg-yellow-400 shadow-[0_0_10px_#facc15]') : 'border-slate-500 bg-slate-800'
                } mt-[5px]`}
              />
              <span className={`whitespace-nowrap text-[10px] ${lit ? (isError ? 'font-semibold text-red-300' : 'font-semibold text-slate-100') : 'text-slate-500'}`}>
                {m.label}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function progressWidth(markers: { index: number }[], stepIndex: number): number {
  if (markers.length < 2) return 0
  let lit = -1
  markers.forEach((m, k) => {
    if (stepIndex >= m.index) lit = k
  })
  return lit < 0 ? 0 : (lit / (markers.length - 1)) * 100
}

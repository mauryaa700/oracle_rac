import { IGNORED_TEXT, indexIgnoredReason, planFor, tableBlocks } from '../../simulation/planSimulator'
import { getCurrentStep, getPlanSettings, useExplorerStore } from '../../store/useExplorerStore'
import type { PlanStepSpec } from '../../types'
import { CostBars } from './CostBars'
import { SelectivitySlider } from './IndexLabPanel'
import { planLinesForStep } from './PlanOverlays'
import { PlanTable } from './PlanTable'

/** Scenario 2 controls: selectivity slider, clustering factor toggle and live cost bars with the crossover. */
export function PlanRangeControls() {
  const settings = useExplorerStore((s) => getPlanSettings(s))
  const set = useExplorerStore.getState().setPlanLab
  const rows = Math.round(settings.selectivity * settings.tableRows)
  return (
    <div className="space-y-2 rounded-lg border border-amber-400/30 bg-amber-400/[0.05] p-3">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">Try it: selectivity and clustering factor</div>
      <label className="block text-xs text-slate-300">
        sal BETWEEN :lo AND :hi returns <b className="text-white">{(settings.selectivity * 100).toFixed(settings.selectivity < 0.01 ? 2 : 1)}%</b> of the rows (
        {rows.toLocaleString('en-US')} rows)
        <SelectivitySlider value={settings.selectivity} onChange={(v) => set({ selectivity: v })} />
      </label>
      <div className="flex items-center justify-between text-xs text-slate-300" role="radiogroup" aria-label="Clustering factor">
        Clustering factor
        <div className="flex gap-1">
          {(['good', 'bad'] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={settings.clustering === v}
              onClick={() => set({ clustering: v })}
              className={`rounded-md border px-2 py-1 text-[11px] ${settings.clustering === v ? 'border-sky-400 bg-sky-500/25 text-sky-100' : 'border-white/15 text-slate-300 hover:bg-white/10'}`}
            >
              {v === 'good' ? `GOOD (≈ ${tableBlocks(settings.tableRows, settings.rowsPerBlock).toLocaleString('en-US')} = blocks)` : `BAD (≈ ${settings.tableRows.toLocaleString('en-US')} = rows)`}
            </button>
          ))}
        </div>
      </div>
      <CostBars settings={settings} showCrossover />
    </div>
  )
}

/** Extra content of a plans-module step card: both plans, cost bars, the fix of an ignored index, the stale stats fix. */
export function PlanStepExtras({ spec }: { spec: PlanStepSpec }) {
  const settings = useExplorerStore((s) => getPlanSettings(s))
  const interactive = useExplorerStore((s) => getCurrentStep(s) !== null && s.scenarioId === 'plans-selectivity')
  const reason = indexIgnoredReason(settings)
  return (
    <div className="space-y-3">
      {spec.stamp && reason && (
        <div className="rounded-md border border-red-500/50 bg-red-950/40 p-2.5 text-xs text-red-100">
          <b className="text-red-300">Why the index is ignored:</b> {IGNORED_TEXT[reason].detail}
          <div className="mt-1 text-emerald-200">Fix: {IGNORED_TEXT[reason].fix}</div>
        </div>
      )}
      {spec.plans && (
        <div className="space-y-2">
          <PlanTable lines={planFor(settings, 'full')} title="Plan A: full table scan" compact />
          {reason ? (
            <div className="text-xs text-red-300">Plan B: no index plan is possible for this predicate.</div>
          ) : (
            <PlanTable lines={planFor(settings, 'index')} title="Plan B: index access" compact />
          )}
        </div>
      )}
      {spec.costBars && !interactive && <CostBars settings={settings} />}
      {spec.layout === 'tree' && (
        <div className="md:hidden">
          <PlanTable lines={planLinesForStep(spec)} actual={spec.xplan === 'cursor'} compact />
        </div>
      )}
    </div>
  )
}

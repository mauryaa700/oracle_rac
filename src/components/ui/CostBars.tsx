import { useMemo } from 'react'
import { choosePlan, costs, crossoverSelectivity, type PlanSettings } from '../../simulation/planSimulator'

const pct = (x: number) => `${x < 0.01 ? (x * 100).toFixed(2) : x < 0.1 ? (x * 100).toFixed(1) : Math.round(x * 100)}%`

/** Estimated cost of both access paths as bars, plus the optimizer's pick. SIMPLIFIED teaching model. */
export function CostBars({ settings, showCrossover = false }: { settings: PlanSettings; showCrossover?: boolean }) {
  const plan = choosePlan(settings)
  const c = plan.estimated
  const max = Math.max(c.fullScan, c.index ?? 0, 1)
  const fullWins = plan.path === 'TABLE ACCESS FULL'
  return (
    <div className="space-y-2 rounded-md border border-white/10 bg-black/30 p-3" aria-label="Estimated cost of each access path">
      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Estimated cost</div>
        <div className="text-[10px] text-amber-200/90">SIMPLIFIED teaching cost model</div>
      </div>
      <Bar label="TABLE ACCESS FULL" value={c.fullScan} max={max} win={fullWins} color="#38bdf8" />
      {c.index === null ? (
        <div className="text-xs text-red-300">Index path: not possible ({plan.ignored === 'no-index' ? 'no usable index' : 'index ignored'})</div>
      ) : (
        <Bar label={plan.path === 'TABLE ACCESS FULL' ? 'INDEX path' : plan.path} value={c.index} max={max} win={!fullWins} color="#a78bfa" />
      )}
      <div className="text-sm font-semibold text-white" aria-live="polite">
        Optimizer picks: <span className={fullWins ? 'text-sky-300' : 'text-violet-300'}>{plan.path === 'TABLE ACCESS FULL' ? 'TABLE ACCESS FULL' : `${plan.path} + TABLE ACCESS BY INDEX ROWID`}</span>
      </div>
      {settings.stats === 'stale' && (
        <div className="text-[11px] text-red-300">
          Stale statistics: the optimizer estimates {plan.estimatedRows.toLocaleString('en-US')} rows, the query really returns {plan.actualRows.toLocaleString('en-US')}.
        </div>
      )}
      {showCrossover && c.index !== null && <CrossoverChart settings={settings} />}
      <p className="text-[10.5px] leading-snug text-slate-500">
        Model: full scan = blocks below HWM ÷ multiblock read count; index = BLEVEL + leaf blocks read + table blocks visited (selectivity × clustering factor). Real
        Oracle costs also include CPU, system statistics and more, so never compare these numbers with a real plan.
      </p>
    </div>
  )
}

function Bar({ label, value, max, win, color }: { label: string; value: number; max: number; win: boolean; color: string }) {
  return (
    <div>
      <div className="mb-0.5 flex justify-between font-mono text-[11px]">
        <span className={win ? 'text-white' : 'text-slate-400'}>
          {label} {win && <span className="ml-1 rounded bg-emerald-500/25 px-1 text-[10px] text-emerald-200">cheapest</span>}
        </span>
        <span className="tabular-nums text-slate-200">{value.toLocaleString('en-US')}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded bg-white/10">
        <div className="h-full rounded transition-all duration-300" style={{ width: `${Math.max(1.5, (value / max) * 100)}%`, background: color, opacity: win ? 1 : 0.55 }} />
      </div>
    </div>
  )
}

/** Index cost vs selectivity (log scale), the flat full-scan cost, and the crossover. */
export function CrossoverChart({ settings }: { settings: PlanSettings }) {
  const W = 300
  const H = 120
  const lo = 0.001
  const hi = 0.5
  const x = (s: number) => ((Math.log10(s) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (W - 30) + 26
  const data = useMemo(() => {
    const pts: [number, number][] = []
    for (let i = 0; i <= 60; i++) {
      const sel = lo * Math.pow(hi / lo, i / 60)
      pts.push([sel, costs({ ...settings, operator: 'between', selectivity: sel, stats: 'fresh' }, sel).index ?? 0])
    }
    return pts
  }, [settings])
  const full = costs(settings).fullScan
  const yMax = full * 3
  const y = (c: number) => H - 16 - (Math.min(c, yMax) / yMax) * (H - 26)
  const cross = crossoverSelectivity({ ...settings, stats: 'fresh' })
  const cur = Math.max(lo, Math.min(hi, settings.selectivity))
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={`Crossover at about ${pct(cross)} of the rows`}>
      <line x1={26} x2={W - 4} y1={y(full)} y2={y(full)} stroke="#38bdf8" strokeWidth={2} />
      <text x={W - 6} y={y(full) - 4} textAnchor="end" fontSize={9} fill="#7dd3fc">
        full scan
      </text>
      <polyline points={data.map(([s, c]) => `${x(s)},${y(c)}`).join(' ')} fill="none" stroke="#a78bfa" strokeWidth={2} />
      <text x={x(0.0016)} y={y(data[4][1]) - 5} fontSize={9} fill="#c4b5fd">
        index
      </text>
      {cross < hi && (
        <>
          <line x1={x(cross)} x2={x(cross)} y1={8} y2={H - 16} stroke="#fbbf24" strokeDasharray="3 3" />
          <text x={x(cross) + 3} y={14} fontSize={9} fill="#fde68a">
            crossover ≈ {pct(cross)}
          </text>
        </>
      )}
      <circle cx={x(cur)} cy={H - 16} r={4} fill="#f8fafc" />
      <line x1={26} x2={W - 4} y1={H - 16} y2={H - 16} stroke="#475569" />
      {[0.001, 0.01, 0.1, 0.5].map((t) => (
        <text key={t} x={x(t)} y={H - 4} fontSize={8.5} fill="#94a3b8" textAnchor="middle">
          {pct(t)}
        </text>
      ))}
      <text x={4} y={12} fontSize={8.5} fill="#94a3b8">
        cost
      </text>
    </svg>
  )
}

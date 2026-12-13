import type { ReactNode } from 'react'
import { choosePlan, COLUMN_INFO, IGNORED_TEXT, predicateText, type PlanColumn, type PlanOperator } from '../../simulation/planSimulator'
import { useExplorerStore } from '../../store/useExplorerStore'
import { CostBars } from './CostBars'
import { PlanTable, PlanTreeSvg } from './PlanTable'

const OPERATORS: [PlanOperator, string][] = [
  ['=', '='],
  ['between', 'BETWEEN'],
  ['like-prefix', "LIKE 'X%'"],
  ['like-suffix', "LIKE '%X'"],
  ['upper-eq', 'UPPER(col) ='],
  ['is-null', 'IS NULL'],
]
const COLUMNS: PlanColumn[] = ['empno', 'sal', 'deptno', 'ename', 'emp_code']

const seg = (on: boolean) =>
  `rounded-md border px-2 py-1 text-[11px] ${on ? 'border-sky-400 bg-sky-500/25 text-sky-100' : 'border-white/15 text-slate-300 hover:bg-white/10'}`

/** Index Lab controls and outputs. Every number comes from the plan simulator (simplified teaching cost model). */
export function IndexLabPanel() {
  const s = useExplorerStore((st) => st.planLab)
  const set = useExplorerStore.getState().setPlanLab
  const plan = choosePlan(s)
  const isString = COLUMN_INFO[s.column].type === 'VARCHAR2'
  const sql = `SELECT * FROM emp_big WHERE ${predicateText(s)}`

  return (
    <div className="space-y-3 rounded-lg border border-amber-400/30 bg-amber-400/[0.05] p-4">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">Index Lab</div>
        <p className="mt-1 text-xs text-slate-300">Build a query, choose the indexes and statistics, and see which plan the optimizer picks and how many blocks each path reads.</p>
      </div>

      <Group label="Table">
        <label className="flex items-center justify-between gap-2 text-xs text-slate-300">
          Rows
          <select value={s.tableRows} onChange={(e) => set({ tableRows: Number(e.target.value) })} className="h-7 rounded border border-white/10 bg-[#121a36] px-1 text-xs text-slate-100">
            {[10_000, 100_000, 1_000_000, 10_000_000].map((v) => (
              <option key={v} value={v}>
                {v.toLocaleString('en-US')}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-2 text-xs text-slate-300">
          Rows per block
          <select value={s.rowsPerBlock} onChange={(e) => set({ rowsPerBlock: Number(e.target.value) })} className="h-7 rounded border border-white/10 bg-[#121a36] px-1 text-xs text-slate-100">
            {[20, 40, 80, 160].map((v) => (
              <option key={v} value={v}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </Group>

      <Group label="Predicate">
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Column">
          {COLUMNS.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={s.column === c} className={seg(s.column === c)} onClick={() => set({ column: c })}>
              {COLUMN_INFO[c].label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Operator">
          {OPERATORS.map(([op, label]) => (
            <button key={op} type="button" role="radio" aria-checked={s.operator === op} className={seg(s.operator === op)} onClick={() => set({ operator: op })}>
              {label}
            </button>
          ))}
        </div>
        {isString && (s.operator === '=' || s.operator === 'between') && (
          <div className="flex gap-1 text-[11px]" role="radiogroup" aria-label="Literal type">
            <button type="button" role="radio" aria-checked={!s.numberLiteral} className={seg(!s.numberLiteral)} onClick={() => set({ numberLiteral: false })}>
              string '7839'
            </button>
            <button type="button" role="radio" aria-checked={s.numberLiteral} className={seg(s.numberLiteral)} onClick={() => set({ numberLiteral: true })}>
              number 7839
            </button>
          </div>
        )}
        {s.operator === 'between' && (
          <label className="block text-xs text-slate-300">
            Rows returned (selectivity): <b className="text-white">{(s.selectivity * 100).toFixed(s.selectivity < 0.01 ? 2 : 1)}%</b>
            <SelectivitySlider value={s.selectivity} onChange={(v) => set({ selectivity: v })} />
          </label>
        )}
        <pre className="overflow-x-auto rounded-md border border-white/10 bg-black/50 px-2 py-1.5 font-mono text-[11px] text-sky-200">{sql}</pre>
      </Group>

      <Group label="Indexes">
        <div className="flex flex-wrap gap-x-3 gap-y-1">
          {COLUMNS.map((c) => (
            <label key={c} className="flex items-center gap-1.5 text-xs text-slate-300">
              <input type="checkbox" checked={s.indexes[c]} onChange={(e) => set({ indexes: { ...s.indexes, [c]: e.target.checked } })} />
              {COLUMN_INFO[c].index}
            </label>
          ))}
          <label className="flex items-center gap-1.5 text-xs text-slate-300">
            <input type="checkbox" checked={s.fbiUpper} onChange={(e) => set({ fbiUpper: e.target.checked })} />
            FBI on UPPER(ENAME)
          </label>
        </div>
      </Group>

      <Group label="Data & statistics">
        <Pair label="Clustering factor" a={['good', 'GOOD']} b={['bad', 'BAD']} value={s.clustering} onChange={(v) => set({ clustering: v as 'good' | 'bad' })} />
        <Pair label="Statistics" a={['fresh', 'fresh']} b={['stale', 'stale']} value={s.stats} onChange={(v) => set({ stats: v as 'fresh' | 'stale' })} />
        <Pair label="Buffer cache" a={['cold', 'cold']} b={['warm', 'warm']} value={s.cache} onChange={(v) => set({ cache: v as 'cold' | 'warm' })} />
      </Group>

      {plan.ignored && (
        <div className="rounded-md border border-red-500/50 bg-red-950/50 p-2.5 text-xs text-red-100" role="status">
          <b className="text-red-300">Index ignored: {IGNORED_TEXT[plan.ignored].title}.</b> {IGNORED_TEXT[plan.ignored].detail}
          <div className="mt-1 text-red-200/90">Fix: {IGNORED_TEXT[plan.ignored].fix}</div>
        </div>
      )}

      <PlanTable lines={plan.lines} title="Chosen plan (EXPLAIN PLAN, estimated)" actual={s.stats === 'stale'} />
      <PlanTreeSvg lines={plan.lines} />
      <CostBars settings={s} showCrossover={s.operator === 'between'} />
      <button
        type="button"
        onClick={() => useExplorerStore.getState().planRace()}
        className="w-full rounded-md bg-amber-400 px-3 py-2 text-sm font-semibold text-slate-950 hover:bg-amber-300"
      >
        Animate both access paths
      </button>
    </div>
  )
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset className="space-y-1.5 rounded-md border border-white/10 p-2.5">
      <legend className="px-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">{label}</legend>
      {children}
    </fieldset>
  )
}

function Pair({ label, a, b, value, onChange }: { label: string; a: [string, string]; b: [string, string]; value: string; onChange: (v: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-2 text-xs text-slate-300" role="radiogroup" aria-label={label}>
      {label}
      <div className="flex gap-1">
        {[a, b].map(([v, t]) => (
          <button key={v} type="button" role="radio" aria-checked={value === v} className={seg(value === v)} onClick={() => onChange(v)}>
            {t}
          </button>
        ))}
      </div>
    </div>
  )
}

/** Log-scale slider from 0.1% to 50% of the rows. */
export function SelectivitySlider({ value, onChange }: { value: number; onChange: (v: number) => void }) {
  const lo = Math.log10(0.001)
  const hi = Math.log10(0.5)
  const pos = ((Math.log10(Math.max(0.001, value)) - lo) / (hi - lo)) * 100
  return (
    <input
      type="range"
      min={0}
      max={100}
      step={0.5}
      value={pos}
      aria-label="Selectivity: share of rows the query returns"
      aria-valuetext={`${(value * 100).toFixed(2)} percent of the rows`}
      onChange={(e) => onChange(Number(Math.pow(10, lo + (Number(e.target.value) / 100) * (hi - lo)).toPrecision(3)))}
      className="mt-1 w-full"
    />
  )
}

import { usePlanAnimStore } from '../../animation/planAnim'
import { IGNORED_TEXT, JOIN_PLAN, STALE_PLAN, choosePlan, indexIgnoredReason, selectivityOf, indexShape, type PlanLine, type PlanSettings } from '../../simulation/planSimulator'
import { getCurrentStep, useExplorerStore } from '../../store/useExplorerStore'
import type { PlanStepSpec } from '../../types'
import { usePlanHover } from '../3d/plan/hover'
import { execOrder, execState } from '../3d/plan/planTreeLayout'
import { indexLayout } from '../3d/plan/planLayout'
import { PlanTable } from './PlanTable'

export function planLinesForStep(spec: PlanStepSpec | undefined): PlanLine[] {
  if (spec?.tree === 'stale-before') return STALE_PLAN.before
  if (spec?.tree === 'stale-after') return STALE_PLAN.after
  return JOIN_PLAN
}

/** DOM labels over the two viewports: titles, wait events, hover tooltip and the "Index ignored" stamp. */
export function PlanOverlays({ settings }: { settings: PlanSettings }) {
  const spec = useExplorerStore((s) => getCurrentStep(s)?.plan)
  const sandbox = useExplorerStore((s) => s.scenarioId === 'index-lab')
  const left = usePlanAnimStore((s) => s.left)
  const right = usePlanAnimStore((s) => s.right)
  const hover = usePlanHover()
  const reason = indexIgnoredReason(settings)
  const layout = indexLayout(settings)
  const stamp = reason && (spec?.stamp || spec?.right === 'ignored' || sandbox)
  const cold = settings.cache === 'cold'
  const leftEvent = left > 0 ? (cold ? 'db file scattered read' : 'no disk reads: blocks found in the buffer cache') : null
  const rightEvent = right > 0 && !reason ? (cold ? 'db file sequential read' : 'no disk reads: blocks found in the buffer cache') : null
  return (
    <>
      <Side className="left-0" title="Full Table Scan" sub={`TABLE ACCESS FULL EMP_BIG · multiblock reads of ${8} blocks (MBRC)`} event={leftEvent} hover={hover.left} tone="sky" />
      <Side
        className="left-1/2"
        title="Index Scan"
        sub={`${layout.indexName}: root → branch → leaf, then TABLE ACCESS BY INDEX ROWID · height ${indexShape(settings.tableRows).height}`}
        event={rightEvent}
        hover={hover.right}
        tone="violet"
      />
      {!reason && spec?.stamp && choosePlan(settings).path === 'TABLE ACCESS FULL' && (
        <div className="pointer-events-none absolute left-1/2 top-[30%] z-20 flex w-1/2 justify-center px-4" role="alert">
          <div className="max-w-sm -rotate-3 rounded-lg border-4 border-red-500 bg-red-950/85 px-4 py-2 text-center shadow-[0_0_30px_rgba(239,68,68,0.45)]">
            <div className="text-xl font-black uppercase tracking-widest text-red-400">Index ignored</div>
            <div className="text-sm font-semibold text-red-100">Low selectivity: {Math.round(selectivityOf(settings) * 100)}% of the rows</div>
            <div className="mt-0.5 text-[11px] leading-snug text-red-200/90">The index is usable, but its estimated cost is higher than the full scan, so the optimizer does not choose it.</div>
          </div>
        </div>
      )}
      {stamp && reason && (
        <div className="pointer-events-none absolute left-1/2 top-[38%] z-20 flex w-1/2 justify-center px-4" role="alert">
          <div className="max-w-sm -rotate-3 rounded-lg border-4 border-red-500 bg-red-950/85 px-4 py-2 text-center shadow-[0_0_30px_rgba(239,68,68,0.45)]">
            <div className="text-xl font-black uppercase tracking-widest text-red-400">Index ignored</div>
            <div className="text-sm font-semibold text-red-100">{IGNORED_TEXT[reason].title}</div>
            <div className="mt-0.5 text-[11px] leading-snug text-red-200/90">{IGNORED_TEXT[reason].detail}</div>
          </div>
        </div>
      )}
    </>
  )
}

function Side({ className, title, sub, event, hover, tone }: { className: string; title: string; sub: string; event: string | null; hover: string | null; tone: 'sky' | 'violet' }) {
  const color = tone === 'sky' ? 'text-sky-300 border-sky-400/40' : 'text-violet-300 border-violet-400/40'
  return (
    <div className={`pointer-events-none absolute bottom-24 z-20 w-1/2 px-3 md:bottom-20 ${className}`}>
      {hover && <div className="mb-1.5 max-w-md rounded-md border border-white/15 bg-black/85 px-2 py-1 text-[11px] text-slate-100">{hover}</div>}
      <div className={`inline-block max-w-full rounded-md border bg-[#0a1024]/85 px-2.5 py-1 ${color}`}>
        <div className="text-sm font-bold">{title}</div>
        <div className="hidden text-[10.5px] text-slate-300 sm:block">{sub}</div>
        {event && (
          <div className="mt-0.5 text-[11px] text-slate-300">
            Wait event: <code className={`rounded px-1 font-mono ${event.startsWith('db file') ? 'bg-red-500/20 text-red-200' : 'text-emerald-200'}`}>{event}</code>
          </div>
        )}
      </div>
    </div>
  )
}

/** Scenario 4: the DBMS_XPLAN table next to the 3D plan tree, with the executing line highlighted. */
export function TreeSidePanel() {
  const spec = useExplorerStore((s) => getCurrentStep(s)?.plan)
  const left = usePlanAnimStore((s) => s.left)
  const lines = planLinesForStep(spec)
  const order = execOrder(lines)
  const { done, current } = execState(order, left)
  const actual = spec?.xplan === 'cursor'
  return (
    <div className="scroll-thin absolute inset-y-0 right-0 z-20 hidden w-[44%] space-y-3 overflow-y-auto border-l border-white/10 bg-[#0a1024]/92 p-4 pt-16 md:block">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        {actual ? 'SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR(format => \'ALLSTATS LAST\'))' : 'SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY)'}
      </div>
      <PlanTable lines={lines} highlightId={current} doneIds={order.slice(0, done)} actual={actual} />
      <div className="text-xs text-slate-300">
        Execution order: <span className="font-mono text-amber-200">{order.join(' → ')}</span>
      </div>
      <p className="text-[11px] leading-relaxed text-slate-400">
        Read a plan as a tree: a line's children are the lines indented under it. Start at the deepest, first child; a parent runs when its children feed it rows.
        Rows, Bytes and Cost are the optimizer's <b>estimates</b>{actual ? '; A-Rows are what really happened in the last run' : ''}.
      </p>
    </div>
  )
}

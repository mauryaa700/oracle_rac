import { scenarioById } from '../../data/scenarios'
import { findAnyCycle, SESSIONS, waitForEdges } from '../../simulation/lockSimulator'
import { getLockState, useExplorerStore } from '../../store/useExplorerStore'
import { SESSION_COLOR } from '../3d/locks/lockUi'

const POS = { A: [40, 30], B: [160, 30], C: [100, 105], D: [100, 140] } as const

/** Wait-for graph overlay: nodes = sessions, arrows = "is waiting for". A cycle (deadlock) flashes red. */
export function WaitForGraph() {
  const isLocks = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'locks')
  const show = useExplorerStore((s) => s.showWaitGraph)
  const lock = useExplorerStore((s) => getLockState(s))
  if (!isLocks || !show) return null
  const edges = waitForEdges(lock)
  const cycle = findAnyCycle(lock)
  const inCycle = (a: string, b: string) => !!cycle && cycle.includes(a as never) && cycle.includes(b as never)
  return (
    <div className="pointer-events-none absolute bottom-24 right-3 z-40 w-52 rounded-lg border border-white/10 bg-[#0a1024]/85 p-2 backdrop-blur" role="img" aria-label={`Wait-for graph: ${edges.map((e) => `${e.from} waits for ${e.to}`).join(', ') || 'nobody is waiting'}${cycle ? '. Deadlock cycle!' : ''}`}>
      <div className="mb-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Wait-for graph
        {cycle && <span className="oae-flash rounded bg-red-600 px-1 text-white">deadlock</span>}
      </div>
      <svg viewBox="0 0 200 135" className="w-full">
        <defs>
          <marker id="wfg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M0,0 L10,5 L0,10 z" fill="context-stroke" />
          </marker>
        </defs>
        {edges.map((e) => {
          const [x1, y1] = POS[e.from]
          const [x2, y2] = POS[e.to]
          const red = inCycle(e.from, e.to)
          // Offset the two directions of a pair so A→B and B→A are both visible.
          const nx = -(y2 - y1)
          const ny = x2 - x1
          const len = Math.hypot(nx, ny) || 1
          const ox = (nx / len) * 8
          const oy = (ny / len) * 8
          const k = 20 / Math.hypot(x2 - x1, y2 - y1)
          return (
            <g key={`${e.from}-${e.to}`} className={red ? 'oae-flash' : undefined}>
              <line
                x1={x1 + (x2 - x1) * k + ox}
                y1={y1 + (y2 - y1) * k + oy}
                x2={x2 - (x2 - x1) * k + ox}
                y2={y2 - (y2 - y1) * k + oy}
                stroke={red ? '#ef4444' : '#fbbf24'}
                strokeWidth={red ? 3 : 2}
                markerEnd="url(#wfg-arrow)"
              />
              <text x={(x1 + x2) / 2 + ox * 1.6} y={(y1 + y2) / 2 + oy * 1.6 + 3} textAnchor="middle" className="fill-slate-300 text-[8px]">
                {e.row}
              </text>
            </g>
          )
        })}
        {SESSIONS.map((s) => {
          const [x, y] = POS[s]
          const waiting = lock.sessions[s].status === 'waiting'
          return (
            <g key={s}>
              <circle cx={x} cy={y} r={15} fill={`${SESSION_COLOR[s]}33`} stroke={waiting ? '#ef4444' : SESSION_COLOR[s]} strokeWidth={2} />
              <text x={x} y={y + 4} textAnchor="middle" className="fill-white text-[12px] font-bold">
                {s}
              </text>
            </g>
          )
        })}
      </svg>
      {edges.length === 0 && <div className="text-center text-[10px] text-slate-500">nobody is waiting</div>}
    </div>
  )
}

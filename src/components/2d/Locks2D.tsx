import { componentById } from '../../data/components'
import { scenarioById } from '../../data/scenarios'
import { findAnyCycle, SESSIONS, type RowId } from '../../simulation/lockSimulator'
import { getLockState, useExplorerStore } from '../../store/useExplorerStore'
import type { OracleComponent } from '../../types'
import { SESSION_COLOR, SESSION_COMPONENT, rowComponent } from '../3d/locks/lockUi'
import { project, projectedBox } from './Diagram2D'

function useDim(id: string) {
  return useExplorerStore((s) => s.activeIds !== null && !s.activeIds.includes(id) && s.selectedId !== id)
}

function a11y(c: OracleComponent) {
  const select = () => useExplorerStore.getState().select(c.id)
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': `${c.name}. ${c.description.split('. ')[0]}.`,
    onClick: select,
    onKeyDown: (e: { key: string; preventDefault: () => void }) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault()
        select()
      }
    },
    style: { cursor: 'pointer', outline: 'none' },
  }
}

/** The EMP block with its ITL slots (2D). */
export function Shelf2D({ c }: { c: OracleComponent }) {
  const lock = useExplorerStore((s) => getLockState(s))
  const dim = useDim(c.id)
  const b = projectedBox(c.position, c.size)
  const tm = SESSIONS.filter((s) => lock.sessions[s].tm)
  return (
    <g {...a11y(c)} opacity={dim ? 0.4 : 1}>
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={6} fill="#4f9dff" fillOpacity={0.08} stroke="#8cc2ff" strokeDasharray="5 3" />
      {tm.length > 0 && <rect x={b.x - 4} y={b.y + b.h * 0.55} width={b.w + 8} height={8} rx={3} fill="#facc15" fillOpacity={0.3} stroke="#fde047" />}
      {lock.itl.map((owner, i) => (
        <g key={i}>
          <rect x={b.x + 30 + i * 34} y={b.y + 4} width={30} height={11} rx={2} fill={owner ? SESSION_COLOR[owner] : '#334155'} />
          <text x={b.x + 45 + i * 34} y={b.y + 12.5} textAnchor="middle" className="fill-slate-950 font-mono text-[7.5px] font-bold">
            {i + 1}:{owner ?? '–'}
          </text>
        </g>
      ))}
      <text x={b.x + 4} y={b.y + 12.5} className="fill-sky-200 text-[8px] font-bold">
        ITL
      </text>
      {tm.length > 0 && (
        <text x={b.x + b.w + 6} y={b.y + b.h * 0.55 + 7} className="fill-yellow-200 text-[8px] font-semibold">
          TM SX: {tm.join(',')}
        </text>
      )}
    </g>
  )
}

/** One EMP row with value, lock byte and padlock (2D). */
export function Row2D({ c }: { c: OracleComponent }) {
  const lock = useExplorerStore((s) => getLockState(s))
  const dim = useDim(c.id)
  const row = c.id.replace('row', '') as RowId
  const r = lock.rows[row]
  const b = projectedBox(c.position, c.size)
  const owner = r.owner
  const itl = owner ? lock.sessions[owner].itl : null
  return (
    <g {...a11y(c)} opacity={dim ? 0.4 : 1}>
      <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={3} fill="#8cc2ff" fillOpacity={0.75} stroke={owner ? SESSION_COLOR[owner] : '#8cc2ff'} strokeWidth={owner ? 2.5 : 1} />
      <text x={b.x + b.w / 2} y={b.y + 11} textAnchor="middle" className="fill-slate-950 font-mono text-[8.5px] font-bold">
        {row}
      </text>
      <text x={b.x + b.w / 2} y={b.y + 22} textAnchor="middle" className={`font-mono text-[9px] font-bold ${r.value !== r.committed ? 'fill-red-700' : 'fill-slate-950'}`}>
        {r.value}
      </text>
      <text x={b.x + b.w / 2} y={b.y + 31} textAnchor="middle" className="fill-slate-800 font-mono text-[6.5px]">
        lock byte {itl !== null ? itl + 1 : 0}
      </text>
      {owner && (
        <text x={b.x + b.w / 2} y={b.y - 3} textAnchor="middle" className="text-[12px]" style={{ fill: SESSION_COLOR[owner] }}>
          🔒{owner}
        </text>
      )}
      {r.queue.length > 0 && (
        <text x={b.x + b.w / 2} y={b.y + b.h + 10} textAnchor="middle" className="fill-red-300 text-[8px] font-bold">
          ⏳ {r.queue.join(' → ')}
        </text>
      )}
    </g>
  )
}

/** Arrows from waiting sessions to the row they want (2D). */
export function Locks2DOverlay() {
  const isLocks = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'locks')
  const lock = useExplorerStore((s) => getLockState(s))
  if (!isLocks) return null
  const cycle = findAnyCycle(lock)
  return (
    <g aria-hidden="true" pointerEvents="none">
      {SESSIONS.filter((s) => lock.sessions[s].waitingFor).map((s) => {
        const [x1, y1] = project(componentById[SESSION_COMPONENT[s]].position)
        const [x2, y2] = project(componentById[rowComponent(lock.sessions[s].waitingFor!)].position)
        const red = cycle?.includes(s)
        return (
          <line key={s} x1={x1} y1={y1 + 14} x2={x2} y2={y2 - 26} stroke={red ? '#ef4444' : SESSION_COLOR[s]} strokeWidth={2} strokeDasharray="5 3" className={red ? 'oae-flash' : undefined} />
        )
      })}
      {SESSIONS.map((s) => {
        const ses = lock.sessions[s]
        const [x, y] = project(componentById[SESSION_COMPONENT[s]].position)
        const text = ses.lastError ? `✗ ${ses.lastError.code}` : ses.status === 'waiting' ? `⏳ waits ${Math.floor(lock.t - (ses.waitStart ?? lock.t) + 1e-6)}s` : ses.held.length ? `🔒 ${ses.held.join(',')}` : ''
        if (!text) return null
        return (
          <text key={s} x={x} y={y - 26} textAnchor="middle" className={`text-[9px] font-bold ${ses.lastError || ses.status === 'waiting' ? 'fill-red-300' : 'fill-slate-100'}`} style={{ paintOrder: 'stroke', stroke: '#070b18', strokeWidth: 3 }}>
            {text}
          </text>
        )
      })}
    </g>
  )
}

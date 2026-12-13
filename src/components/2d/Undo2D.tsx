import { useEffect, useState, type KeyboardEvent } from 'react'
import { packetState } from '../../animation/packetState'
import { componentById } from '../../data/components'
import { scenarioById } from '../../data/scenarios'
import { clock, getUndoSimulation } from '../../simulation/undoSimulator'
import { getWorldState, undoSettingsFor, useExplorerStore } from '../../store/useExplorerStore'
import type { OracleComponent, Vec3 } from '../../types'
import { UNDO_COLORS, beforeImageSlot, dataBlockPosition, frameIndexFor, slotPosition } from '../3d/undo/undoLayout'
import { project } from './Diagram2D'

/** Same as the 3D hook, but driven by requestAnimationFrame (no WebGL here). */
function useUndoRing2D() {
  const settings = useExplorerStore((s) => undoSettingsFor(s))
  const phase = useExplorerStore((s) => getWorldState(s).undo?.ringPhase ?? 'start')
  const sim = getUndoSimulation(settings)
  const [frameIndex, setFrameIndex] = useState(() => frameIndexFor(sim, phase, packetState.progress))
  useEffect(() => {
    let raf = 0
    const tick = () => {
      setFrameIndex(frameIndexFor(sim, phase, packetState.progress))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [sim, phase])
  const safe = Math.min(frameIndex, sim.frames.length - 1)
  return { sim, frameIndex: safe, frame: sim.frames[safe], phase }
}

/** The undo tablespace as a ring of undo blocks (2D). */
export function UndoRing2D({ c }: { c: OracleComponent }) {
  const { sim, frame, frameIndex, phase } = useUndoRing2D()
  const status = useExplorerStore((s) => (s.activeIds === null ? 'idle' : s.activeIds.includes(c.id) ? 'active' : 'dim'))
  const alert = useExplorerStore((s) => getWorldState(s).alert.includes(c.id))
  const n = frame.slots.length
  const bi = beforeImageSlot(sim, frameIndex)
  const [cx, cy] = project(c.position)
  const select = () => useExplorerStore.getState().select(c.id)
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={`${c.name}: ${n} undo blocks. ${c.description.split('. ')[0]}.`}
      onClick={select}
      onKeyDown={(e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          select()
        }
      }}
      style={{ cursor: 'pointer', outline: 'none' }}
      opacity={status === 'dim' ? 0.35 : 1}
    >
      <ellipse cx={cx} cy={cy + 8} rx={52} ry={26} fill={c.color} fillOpacity={0.12} stroke={alert ? '#ff2d3d' : c.color} strokeWidth={status === 'active' || alert ? 2.5 : 1.2} />
      {frame.slots.map((slot, i) => {
        const [x, y] = project(slotPosition(i, n))
        return (
          <rect
            key={`${n}-${i}`}
            x={x - 6}
            y={y - 5}
            width={12}
            height={10}
            rx={2}
            fill={slot.justOverwritten ? '#ef4444' : UNDO_COLORS[slot.status]}
            stroke={frame.focus === i ? '#ffffff' : '#0b1020'}
            strokeWidth={frame.focus === i ? 1.8 : 0.8}
            style={{ transition: 'fill 300ms' }}
          />
        )
      })}
      {bi.index >= 0 &&
        (() => {
          const [x, y] = project(slotPosition(bi.index, n))
          return (
            <text x={x} y={y - 9} textAnchor="middle" className={`text-[9px] font-bold ${bi.lost ? 'fill-red-400' : 'fill-amber-300'}`} style={{ paintOrder: 'stroke', stroke: '#070b18', strokeWidth: 3 }}>
              {bi.lost ? '✗ 5000 gone' : 'B: 5000'}
            </text>
          )
        })()}
      <text x={cx} y={cy + 48} textAnchor="middle" className="fill-slate-100 text-[10px] font-medium" style={{ paintOrder: 'stroke', stroke: '#070b18', strokeWidth: 3 }}>
        Undo Tablespace · {n} blocks
      </text>
      {(phase === 'churn' || phase === 'final') && (
        <text x={cx} y={cy + 61} textAnchor="middle" className="fill-amber-200 font-mono text-[9px]" style={{ paintOrder: 'stroke', stroke: '#070b18', strokeWidth: 3 }}>
          ⏱ {clock(frame.t)}
        </text>
      )}
    </g>
  )
}

/** Data block card, ITL pointer and session badges (2D). */
export function Undo2DOverlay() {
  const isUndo = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'undo')
  const undo = useExplorerStore((s) => getWorldState(s).undo)
  const undoBlockCached = useExplorerStore((s) => !getWorldState(s).absent.includes('undoBlock'))
  const { sim, frame, frameIndex } = useUndoRing2D()
  if (!isUndo || !undo) return null

  const [bx, by] = project(dataBlockPosition())
  const bi = beforeImageSlot(sim, frameIndex)
  let itlTo: Vec3 | null = null
  if (undo.itl !== 'none') {
    if (undo.itl !== 'broken' && undoBlockCached) itlTo = componentById.undoBlock.position
    else if (bi.index >= 0) itlTo = slotPosition(bi.index, frame.slots.length)
  }
  const itlColor = { none: '#000', active: '#fb923c', committed: '#facc15', following: '#7dd3fc', broken: '#ef4444' }[undo.itl]
  const [ax, ay] = project(componentById.sessionA.position)
  const failed = undo.aSees === 'ORA-01555'

  return (
    <g aria-hidden="true" pointerEvents="none">
      {itlTo &&
        (() => {
          const [tx, ty] = project(itlTo)
          return <line x1={bx} y1={by} x2={tx} y2={ty} stroke={itlColor} strokeWidth={undo.itl === 'following' ? 2.5 : 1.5} strokeDasharray={undo.itl === 'broken' ? '3 6' : '5 3'} />
        })()}
      <g transform={`translate(${bx - 150}, ${by - 62})`}>
        <rect width={124} height={undo.warning ? 46 : 34} rx={4} fill="#0a1024" fillOpacity={0.92} stroke={undo.warning ? '#fbbf24' : undo.dataSal !== 5000 ? '#f87171' : '#60a5fa'} />
        <text x={6} y={12} className="fill-slate-200 text-[8.5px] font-semibold">EMP block · ITL: {undo.itl === 'none' ? '—' : undo.itl === 'active' ? 'txn B active' : 'txn B @1005'}</text>
        <text x={6} y={26} className="fill-slate-100 font-mono text-[9px]">
          7839 SAL = <tspan className={undo.dataSal !== 5000 ? 'fill-red-300' : 'fill-emerald-300'}>{undo.dataSal}</tspan>
        </text>
        {undo.warning && (
          <text x={6} y={40} className="fill-amber-300 text-[8.5px] font-semibold">
            ⚠ SCN 1005 &gt; query SCN 1000
          </text>
        )}
      </g>
      {undo.clone === 'applied' &&
        (() => {
          const [kx, ky] = project(componentById.crClone.position)
          return (
            <text x={kx + 16} y={ky + 3} className="fill-sky-300 font-mono text-[9px] font-semibold" style={{ paintOrder: 'stroke', stroke: '#070b18', strokeWidth: 3 }}>
              CR clone: SAL = 5000
            </text>
          )
        })()}
      {undo.snapshotScn !== null && (
        <g transform={`translate(${ax - 45}, ${ay - 52})`}>
          <rect width={90} height={14} rx={7} fill="#1e3a8a" stroke="#93c5fd" />
          <text x={45} y={10} textAnchor="middle" className="fill-sky-100 text-[8.5px] font-bold">
            snapshot SCN {undo.snapshotScn}
          </text>
          <rect y={18} width={90} height={4} rx={2} fill="#ffffff22" />
          <rect y={18} width={90 * undo.aProgress} height={4} rx={2} fill={failed ? '#ef4444' : '#60a5fa'} />
          {undo.aSees !== '?' && (
            <text x={45} y={33} textAnchor="middle" className={`text-[9px] font-bold ${failed ? 'fill-red-400' : 'fill-emerald-300'}`}>
              {failed ? '✗ ORA-01555' : `7839 seen as ${undo.aSees} ✓`}
            </text>
          )}
        </g>
      )}
    </g>
  )
}

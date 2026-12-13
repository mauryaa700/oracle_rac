import { racComponents, parseRacId, type RacKind } from '../../data/racComponents'
import { nodeStateLabel } from '../../data/racVisual'
import { isFrozen, nodeById, nodeLoad, type RacState } from '../../simulation/racSimulator'
import { getActiveRac, getAvailability, getCurrentStep, useExplorerStore } from '../../store/useExplorerStore'
import type { OracleComponent } from '../../types'

/** Front 2D view of the RAC scene (fallback for devices without WebGL). */
const W = 1100
const H = 660
const NODE_Y = 300
const GRID: Partial<Record<RacKind, [number, number, number?]>> = {
  bc: [-85, -100, 90], sp: [15, -100, 80], rlb: [100, -100, 60],
  lmon: [-105, -55, 58], lmd0: [-35, -55, 58], lms: [35, -55, 58], lck0: [105, -55, 58],
  dbwn: [-105, -15, 58], lgwr: [-35, -15, 58], smon: [35, -15, 58], pmon: [105, -15, 58],
  cw: [0, 28, 200],
  lsnr: [-95, 70, 70], ic: [0, 70, 50], vip: [95, 70, 60],
}
const nodeX = (rac: RacState, id: number) => (rac.nodes.length === 3 ? [190, 550, 910][id - 1] : [300, 800][id - 1] ?? 910)

function pos2d(rac: RacState, id: string): [number, number, number] {
  const p = parseRacId(id)
  if (p) {
    const x = nodeX(rac, p.node)
    if (p.kind === 'redo') return [x - 60, 532, 84]
    if (p.kind === 'undo') return [x + 60, 532, 84]
    const g = GRID[p.kind as RacKind] ?? [0, 0, 80]
    return [x + g[0], NODE_Y + g[1], g[2] ?? 80]
  }
  const fixed: Record<string, [number, number, number]> = {
    'rac-datafiles': [W / 2 - 80, 590, 90],
    'rac-controlfile': [W / 2 + 80, 590, 100],
    'rac-votedisk': [60, 590, 84],
    'rac-ocr': [60, 620, 60],
    'rac-interconnect': [W / 2, 430, 150],
    'rac-public': [640, 135, 120],
    'rac-scan1': [560, 75, 70],
    'rac-scan2': [660, 75, 70],
    'rac-scan3': [760, 75, 70],
    'rac-dns': [900, 30, 70],
    'rac-clients': [1020, 30, 80],
  }
  return fixed[id] ?? [W / 2, 300, 80]
}

const SHOWN = racComponents.filter((c) => c.shape !== 'glass' && c.shape !== 'platform')

export default function Rac2D() {
  const rac = useExplorerStore((s) => getActiveRac(s))
  const step = useExplorerStore((s) => getCurrentStep(s))
  const grdToggle = useExplorerStore((s) => s.racGrd)
  if (!rac) return null
  const grd = grdToggle || !!step?.rac?.grd
  const ic = pos2d(rac, 'rac-interconnect')
  const pub = pos2d(rac, 'rac-public')
  const left = rac.missSince !== null ? Math.max(0, Math.ceil(rac.misscount - (rac.t - rac.missSince))) : null
  return (
    <div className="absolute inset-0 overflow-auto bg-[#050817]">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full min-h-[460px] w-full min-w-[700px]" role="img" aria-label="RAC cluster diagram">
        {/* shared storage */}
        <rect x={140} y={490} width={W - 170} height={160} rx={12} fill="#0c2018" stroke="#35d07f" strokeOpacity={0.5} />
        <text x={150} y={510} fill="#86efac" fontSize={12} fontWeight={700}>
          ASM +DATA (shared)
        </text>
        <rect x={10} y={555} width={110} height={95} rx={10} fill="#241025" stroke="#f472b6" strokeOpacity={0.6} />
        <text x={18} y={572} fill="#f9a8d4" fontSize={11} fontWeight={700}>
          ASM +CRS
        </text>
        {/* nodes */}
        {rac.nodes.map((n) => {
          const x = nodeX(rac, n.id)
          const color = !n.powered ? '#64748b' : n.state === 'UP' ? '#34d399' : n.state === 'STARTING' ? '#fbbf24' : '#f87171'
          return (
            <g key={n.id}>
              <rect x={x - 155} y={NODE_Y - 140} width={310} height={250} rx={14} fill={n.state === 'UP' ? '#0f1d3a' : '#1a0d10'} stroke={color} strokeWidth={2} />
              <text x={x} y={NODE_Y - 122} textAnchor="middle" fill="#fff" fontSize={14} fontWeight={700}>
                {n.name} · {n.instance}
              </text>
              <text x={x} y={NODE_Y + 128} textAnchor="middle" fill={color} fontSize={11} fontWeight={600}>
                {nodeStateLabel(rac, n.id)}
                {n.state === 'UP' ? ` · ${nodeLoad(rac, n.id)} sessions` : ''}
              </text>
              <line x1={x} y1={NODE_Y + 84} x2={ic[0]} y2={ic[1] - 12} stroke={n.icUp && n.powered ? '#38bdf8' : '#ef4444'} strokeWidth={3} strokeDasharray={n.icUp ? undefined : '8 6'} opacity={0.7} />
              <line x1={x + 95} y1={NODE_Y + 57} x2={pub[0]} y2={pub[1] + 12} stroke={n.publicUp && n.powered ? '#a78bfa' : '#ef4444'} strokeWidth={2} opacity={0.6} />
              {n.vipHost !== null && n.vipHost !== n.id && (
                <text x={nodeX(rac, n.vipHost) + 95} y={NODE_Y + 100} textAnchor="middle" fill="#fbbf24" fontSize={10} fontWeight={700}>
                  ↪ {n.name}-vip here
                </text>
              )}
            </g>
          )
        })}
        {rac.scan.map((l, i) => {
          const [sx, sy] = pos2d(rac, `rac-scan${i + 1}`)
          const ok = nodeById(rac, l.node)?.state === 'UP'
          return <line key={i} x1={sx} y1={sy + 12} x2={nodeX(rac, l.node) - 95} y2={NODE_Y + 57} stroke={ok ? '#e879f9' : '#ef4444'} strokeDasharray="4 4" opacity={0.45} />
        })}
        {rac.rates.icBlocks > 5 && rac.nodes.filter((n) => n.state === 'UP').length > 1 && (
          <text x={ic[0]} y={ic[1] + 34} textAnchor="middle" fill="#fca5a5" fontSize={12} fontWeight={700}>
            🔁 hot block ping-pong · {Math.round(rac.rates.icBlocks)} blocks/s
          </text>
        )}
        {left !== null && (
          <text x={ic[0]} y={ic[1] - 30} textAnchor="middle" fill="#fca5a5" fontSize={13} fontWeight={700}>
            CSS: heartbeats missing · eviction in {left} s (misscount {rac.misscount} s, sped up)
          </text>
        )}
        {isFrozen(rac) && (
          <text x={ic[0]} y={ic[1] - 48} textAnchor="middle" fill="#fcd34d" fontSize={12} fontWeight={700}>
            GRD reconfiguration · brownout
          </text>
        )}
        {rac.recovery && rac.recovery.phase !== 'done' && (
          <text x={nodeX(rac, rac.recovery.by)} y={NODE_Y - 150} textAnchor="middle" fill="#fcd34d" fontSize={12} fontWeight={700}>
            SMON orcl{rac.recovery.by} recovering orcl{rac.recovery.failed}: {rac.recovery.phase === 'roll forward' ? `roll forward (thread ${rac.recovery.thread})` : rac.recovery.phase === 'roll back' ? `roll back (${rac.recovery.undo})` : 'GRD reconfiguration'}
          </text>
        )}
        {rac.lastTransfer && step?.rac?.card === 'transfers' && (
          <text x={W / 2} y={H - 4} textAnchor="middle" fill="#7dd3fc" fontSize={12} fontWeight={700}>
            Last: {rac.lastTransfer.block} → orcl{rac.lastTransfer.requester} · {rac.lastTransfer.event} · path {rac.lastTransfer.path.map((x) => `orcl${x}`).join(' → ')}
          </text>
        )}
        {grd &&
          rac.blocks.map((b, i) => (
            <text key={b.id} x={W - 10} y={170 + i * 16} textAnchor="end" fill="#cbd5e1" fontSize={10.5}>
              {b.label}: master orcl{b.master} · current {b.current ? `orcl${b.current}` : 'disk only'}
              {b.cr.length ? ` · CR on ${b.cr.map((x) => `orcl${x}`).join(',')}` : ''}
            </text>
          ))}
        {SHOWN.map((c) => (
          <Node key={c.id} c={c} at={pos2d(rac, c.id)} />
        ))}
      </svg>
    </div>
  )
}

function Node({ c, at }: { c: OracleComponent; at: [number, number, number] }) {
  const availability = useExplorerStore((s) => getAvailability(s, c.id))
  const active = useExplorerStore((s) => s.activeIds?.includes(c.id) ?? false)
  const selected = useExplorerStore((s) => s.selectedId === c.id)
  if (availability === 'absent') return null
  const [x, y, w] = at
  const dim = availability !== 'normal' && !active
  return (
    <g
      role="button"
      tabIndex={0}
      aria-label={c.name}
      onClick={() => useExplorerStore.getState().select(c.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          useExplorerStore.getState().select(c.id)
        }
      }}
      style={{ cursor: 'pointer', opacity: dim ? 0.3 : 1 }}
    >
      <rect x={x - w / 2} y={y - 12} width={w} height={24} rx={c.family === 'process' && c.shape === 'sphere' ? 12 : 4} fill="#0a1024" stroke={active || selected ? '#fff' : c.color} strokeWidth={active || selected ? 2.5 : 1.2} />
      <text x={x} y={y + 4} textAnchor="middle" fill="#e2e8f0" fontSize={10}>
        {c.shortName ?? c.name}
      </text>
    </g>
  )
}

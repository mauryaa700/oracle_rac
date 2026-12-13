import { dgComponents, type DgKind, type DgSite } from '../../data/dgComponents'
import { parseDgId, roleLabel } from '../../data/dgVisual'
import { dbByName, primaryDb, primaryOpen, linkOk } from '../../simulation/dataGuardSimulator'
import { getActiveDg, getAvailability, getCurrentStep, useExplorerStore } from '../../store/useExplorerStore'
import type { OracleComponent } from '../../types'

/** Top-down 2D view of the Data Guard scene (fallback for devices without WebGL). */
const W = 1000
const H = 560
const SITE_X: Record<DgSite, number> = { mum: 190, hyd: 810 }
const SITE_Y = 250
const GRID: Record<DgKind, [number, number]> = {
  session: [-110, -100], sga: [0, -100], redoBuffer: [110, -100],
  lgwr: [-110, -45], arcn: [0, -45], transport: [110, -45],
  orl: [-110, 10], archived: [0, 10], rfs: [110, 10],
  controlFile: [-110, 65], mrp: [0, 65], srl: [110, 65],
  dataFiles: [0, 120],
}
const OBS: [number, number] = [500, 470]
/** 2D position of a Data Guard component (Hyderabad mirrors Mumbai so transport/RFS face the WAN). */
function pos2d(id: string): [number, number] {
  if (id === 'dg-observer') return OBS
  const p = parseDgId(id)
  if (!p) return [W / 2, SITE_Y]
  const [gx, gy] = GRID[p.kind]
  return [SITE_X[p.site] + (p.site === 'hyd' ? -gx : gx), SITE_Y + gy]
}

export default function DataGuard2D() {
  const dg = useExplorerStore((s) => getActiveDg(s))
  const names = useExplorerStore((s) => s.dgSiteNames)
  const step = useExplorerStore((s) => getCurrentStep(s))
  if (!dg) return null
  const p = primaryDb(dg)
  const from: DgSite = p?.name === 'hyd' ? 'hyd' : 'mum'
  const to: DgSite = from === 'mum' ? 'hyd' : 'mum'
  const [ax, ay] = pos2d(`dg-${from}-transport`)
  const [bx, by] = pos2d(`dg-${to}-rfs`)
  const flowing = !!p && primaryOpen(dg) && linkOk(dg) && dg.txPerSec > 0
  const travel = 0.8 + dg.latencyMs / 40
  return (
    <div className="absolute inset-0 overflow-auto bg-[#050817]">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-full min-h-[420px] w-full min-w-[640px]" role="img" aria-label="Data Guard configuration diagram">
        {(['mum', 'hyd'] as DgSite[]).map((site) => {
          const db = dbByName(dg, site)
          const cx = SITE_X[site]
          const cy = SITE_Y
          const color = !db?.siteUp ? '#f87171' : db.role === 'PRIMARY' ? '#38bdf8' : '#34d399'
          return (
            <g key={site}>
              <rect x={cx - 165} y={cy - 135} width={330} height={290} rx={14} fill={db?.siteUp ? '#0f1d3a' : '#1a0d10'} stroke={color} strokeWidth={2} />
              <text x={cx} y={cy + 178} textAnchor="middle" fill="#fff" fontSize={16} fontWeight={700}>
                {names[site]}
              </text>
              <text x={cx} y={cy + 196} textAnchor="middle" fill={color} fontSize={11} fontWeight={600}>
                {site} · {roleLabel(db)}
              </text>
              {p?.name === site && (
                <text x={cx} y={cy - 145} textAnchor="middle" fontSize={22}>
                  👑
                </text>
              )}
              {!db?.siteUp && (
                <text x={cx} y={cy - 122} textAnchor="middle" fill="#fca5a5" fontSize={13} fontWeight={700}>
                  🔥🌊 Site down (simulated)
                </text>
              )}
            </g>
          )
        })}
        <path id="dg2d-wan" d={`M${ax},${ay} Q${W / 2},${Math.min(ay, by) - 70} ${bx},${by}`} fill="none" stroke={dg.netUp ? '#38bdf8' : '#ef4444'} strokeWidth={5} strokeDasharray={dg.netUp ? undefined : '10 8'} opacity={0.75} />
        <text x={W / 2} y={Math.min(ay, by) - 50} textAnchor="middle" fill={dg.netUp ? '#7dd3fc' : '#fca5a5'} fontSize={12} fontWeight={600}>
          {dg.netUp ? `WAN · ${dg.latencyMs} ms · ${dg.transport}` : '✕ WAN link down'}
        </text>
        {flowing &&
          [0, 1, 2, 3].map((i) => (
            <circle key={i} r={5} fill="#fde68a">
              <animateMotion dur={`${travel}s`} begin={`${(i * travel) / 4}s`} repeatCount="indefinite">
                <mpath href="#dg2d-wan" />
              </animateMotion>
            </circle>
          ))}
        {dg.observer.enabled && (
          <g>
            <text x={OBS[0]} y={OBS[1] - 22} textAnchor="middle" fill="#c4b5fd" fontSize={12} fontWeight={700}>
              {names.observer}
              {dg.observer.countdown !== null ? ` · failover in ${Math.ceil(dg.observer.countdown)} s` : ''}
            </text>
          </g>
        )}
        {dgComponents
          .filter((c) => c.id !== 'dg-wan' && (c.id !== 'dg-observer' || dg.observer.enabled))
          .map((c) => (
            <Node key={c.id} c={c} />
          ))}
        {(dg.commitsStalled || (step?.dg?.waitAck && dg.transport === 'SYNC')) && p && (
          <text x={pos2d(`dg-${p.name}-session`)[0]} y={pos2d(`dg-${p.name}-session`)[1] - 20} textAnchor="middle" fontSize={13} fill="#fbbf24">
            ⏳ COMMIT waiting for the standby
          </text>
        )}
      </svg>
    </div>
  )
}

function Node({ c }: { c: OracleComponent }) {
  const availability = useExplorerStore((s) => getAvailability(s, c.id))
  const active = useExplorerStore((s) => s.activeIds?.includes(c.id) ?? false)
  const selected = useExplorerStore((s) => s.selectedId === c.id)
  const [x, y] = pos2d(c.id)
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
      <rect x={x - 42} y={y - 13} width={84} height={26} rx={c.family === 'process' ? 13 : 4} fill="#0a1024" stroke={active || selected ? '#fff' : c.color} strokeWidth={active || selected ? 2.5 : 1.2} />
      <text x={x} y={y + 4} textAnchor="middle" fill="#e2e8f0" fontSize={10.5}>
        {c.shortName ?? c.name}
      </text>
    </g>
  )
}

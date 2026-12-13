import {
  applyLagSec,
  dbByName,
  fmtSec,
  isSynchronized,
  primaryDb,
  primaryOpen,
  rpoSec,
  standbyDb,
  transportLagSec,
  type DgState,
} from '../../simulation/dataGuardSimulator'
import { getActiveDg, useExplorerStore } from '../../store/useExplorerStore'

const MODE_LABEL = { MaxPerformance: 'Maximum Performance', MaxAvailability: 'Maximum Availability', MaxProtection: 'Maximum Protection' } as const

/** Live Data Guard numbers over the scene (all timings simplified). */
export function DgHud() {
  const dg = useExplorerStore((s) => getActiveDg(s))
  const troubleshoot = useExplorerStore((s) => s.sceneMode === 'troubleshoot')
  if (!dg || troubleshoot) return null
  return <DgHudBody dg={dg} />
}

const lagColor = (sec: number) => (sec < 1 ? '#35d07f' : sec < 30 ? '#fbbf24' : '#ff5a6a')

export function DgHudBody({ dg }: { dg: DgState }) {
  const p = primaryDb(dg)
  const sb = standbyDb(dg)
  const tl = transportLagSec(dg)
  const al = applyLagSec(dg)
  const rpo = rpoSec(dg)
  const sync = isSynchronized(dg)
  const level = !p || !primaryOpen(dg) ? 'PRIMARY DOWN' : !sb || sb.needsReinstate ? 'UNPROTECTED (no standby)' : sync ? dg.mode.replace('Max', 'MAXIMUM ').toUpperCase() : dg.mode === 'MaxPerformance' ? 'MAXIMUM PERFORMANCE' : 'RESYNCHRONIZATION'
  const cells: [string, React.ReactNode][] = [
    ['Protection', <b className="text-sky-200">{MODE_LABEL[dg.mode]}</b>],
    ['Level', <b style={{ color: level === 'RESYNCHRONIZATION' || level === 'PRIMARY DOWN' || level.startsWith('UNPROTECTED') ? '#ff5a6a' : '#35d07f' }}>{level}</b>],
    ['Transport', <span><b className="text-slate-100">{dg.transport}</b><span className="text-slate-500"> · WAN {dg.netUp ? `${dg.latencyMs} ms` : 'DOWN'}</span></span>],
    ['Commit time', <b className={dg.commitsStalled ? 'text-red-300' : 'text-slate-100'}>{!p || !primaryOpen(dg) ? '— (no open primary)' : dg.commitsStalled ? 'stalled ⏳' : `~${dg.lastCommitMs.toFixed(1)} ms`}</b>],
    ['Transport lag', <b style={{ color: lagColor(tl) }}>{fmtSec(tl)}</b>],
    ['Apply lag', <b style={{ color: lagColor(al) }}>{fmtSec(al)}</b>],
    ['Primary SCN', <b className="tabular-nums text-yellow-300">{p ? Math.round(dg.primaryScn).toLocaleString('en-US') : '—'}</b>],
    ['Standby applied', <b className="tabular-nums text-emerald-300">{sb ? Math.round(dg.appliedScn).toLocaleString('en-US') : '—'}</b>],
    ['RPO if lost now', <b style={{ color: rpo === 0 ? '#35d07f' : lagColor(rpo) }}>{rpo === 0 ? 'zero data loss' : fmtSec(rpo)}</b>],
    ...(['mum', 'hyd'] as const).map((n): [string, React.ReactNode] => {
      const d = dbByName(dg, n)
      return [n, <span className={!d?.siteUp ? 'text-red-300' : d.role === 'PRIMARY' ? 'text-sky-200' : 'text-emerald-200'}>{!d?.siteUp ? 'SITE DOWN' : d.needsReinstate ? 'needs REINSTATE' : `${d.role} · ${d.openMode}`}</span>]
    }),
  ]
  if (dg.lastFailover)
    cells.push(['Last failover', <span className="text-amber-200">RPO {dg.lastFailover.lostSec === 0 ? '0' : fmtSec(dg.lastFailover.lostSec)} · RTO {dg.lastFailover.rtoSec !== null ? fmtSec(dg.lastFailover.rtoSec) : '—'}</span>])
  else if (dg.disaster) cells.push(['Outage (RTO)', <b className="text-red-300">{fmtSec(dg.t - dg.disaster.at)}</b>])
  return (
    <div
      className="pointer-events-none absolute left-3 top-3 z-40 max-w-[calc(100%-1.5rem)] rounded-lg border border-white/10 bg-[#0a1024]/85 px-3 py-2 font-mono text-[10.5px] text-slate-300 backdrop-blur md:max-w-[38rem]"
      aria-label="Data Guard status"
    >
      <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr] sm:gap-x-3">
        {cells.map(([k, v]) => (
          <div key={k} className="contents">
            <span className="whitespace-nowrap text-slate-500">{k}</span>
            <span className="min-w-0">{v}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 text-[9px] text-slate-500">Timings simplified for teaching</div>
    </div>
  )
}

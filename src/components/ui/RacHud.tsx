import { isFrozen, upNodes, nodeLoad, type GcEvent, type RacState } from '../../simulation/racSimulator'
import { nodeStateLabel } from '../../data/racVisual'
import { getActiveRac, useExplorerStore } from '../../store/useExplorerStore'

/** Live RAC numbers over the scene (all timings simplified). */
export function RacHud() {
  const rac = useExplorerStore((s) => getActiveRac(s))
  const troubleshoot = useExplorerStore((s) => s.sceneMode === 'troubleshoot')
  if (!rac || troubleshoot) return null
  return <RacHudBody rac={rac} />
}

const fmt = (n: number) => Math.round(n).toLocaleString('en-US')
const GC_SHOWN: GcEvent[] = ['gc current block 2-way', 'gc current block 3-way', 'gc cr block 2-way', 'gc buffer busy acquire', 'gc buffer busy release']

export function clusterStatus(rac: RacState): { text: string; color: string } {
  const r = rac.recovery
  if (rac.missSince !== null) return { text: `HEARTBEAT MISSING · eviction in ${Math.max(0, Math.ceil(rac.misscount - (rac.t - rac.missSince)))} s`, color: '#ff5a6a' }
  if (isFrozen(rac)) return { text: 'RECONFIGURING (GRD brownout)', color: '#fbbf24' }
  if (r && r.phase !== 'done') return { text: `INSTANCE RECOVERY of orcl${r.failed} · ${r.phase}`, color: '#fbbf24' }
  const up = upNodes(rac).length
  if (up < rac.nodes.length) return { text: `DEGRADED · ${up} of ${rac.nodes.length} instances open`, color: '#fbbf24' }
  return { text: `HEALTHY · ${up} of ${rac.nodes.length} instances open`, color: '#35d07f' }
}

export function RacHudBody({ rac }: { rac: RacState }) {
  const status = clusterStatus(rac)
  const w = rac.stats.waits
  return (
    <div
      className="pointer-events-none absolute left-3 top-3 z-40 max-w-[calc(100%-1.5rem)] rounded-lg border border-white/10 bg-[#0a1024]/85 px-3 py-2 font-mono text-[10.5px] text-slate-300 backdrop-blur md:max-w-[40rem]"
      aria-label="RAC cluster status"
    >
      <div className="mb-1">
        <span className="text-slate-500">Cluster </span>
        <b style={{ color: status.color }}>{status.text}</b>
      </div>
      <div className="grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5 sm:grid-cols-[auto_1fr_auto_1fr] sm:gap-x-3">
        {rac.nodes.map((n) => (
          <div key={n.id} className="contents">
            <span className="whitespace-nowrap text-slate-500">{n.name}</span>
            <span className={n.state === 'UP' ? 'text-emerald-200' : 'text-red-300'}>
              {nodeStateLabel(rac, n.id)}
              {n.state === 'UP' && <span className="text-slate-400"> · load {nodeLoad(rac, n.id)}</span>}
            </span>
          </div>
        ))}
        <span className="whitespace-nowrap text-slate-500">Interconnect blocks</span>
        <span>
          <b className="tabular-nums text-sky-200">{fmt(rac.stats.icBlocks)}</b>
          {rac.rates.icBlocks > 0.5 && <span className="text-slate-400"> · {fmt(rac.rates.icBlocks)}/s</span>}
        </span>
        <span className="whitespace-nowrap text-slate-500">Disk reads</span>
        <span>
          <b className="tabular-nums text-emerald-200">{fmt(rac.stats.diskReads)}</b>
          {rac.rates.diskReads > 0.5 && <span className="text-slate-400"> · {fmt(rac.rates.diskReads)}/s</span>}
        </span>
      </div>
      <div className="mt-1 grid grid-cols-[1fr_auto] gap-x-3 border-t border-white/10 pt-1">
        {GC_SHOWN.filter((e) => w[e].count > 0 || e.startsWith('gc current block 2')).map((e) => (
          <div key={e} className="contents">
            <span className={e.includes('busy') && w[e].count > 0 ? 'text-red-300' : 'text-slate-400'}>{e}</span>
            <span className="text-right tabular-nums text-slate-100">{fmt(w[e].count)}</span>
          </div>
        ))}
      </div>
      <div className="mt-1 text-[9px] text-slate-500">Timings simplified for teaching</div>
    </div>
  )
}

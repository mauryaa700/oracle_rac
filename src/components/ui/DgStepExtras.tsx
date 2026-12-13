import { useMemo } from 'react'
import { fmtSec, type DgState } from '../../simulation/dataGuardSimulator'
import { runDgmgrl } from '../../simulation/dgmgrl'
import type { DgStepSpec } from '../../types'
import { getDgWorld, useExplorerStore } from '../../store/useExplorerStore'

/** Extras on a Data Guard Learn step: DGMGRL output, the summary tables, the RPO/RTO card. */
export function DgStepExtras({ spec }: { spec: DgStepSpec }) {
  const dg = useExplorerStore((s) => getDgWorld(s))
  return (
    <div className="space-y-3">
      {spec.summary === 'failover' && <FailoverCard dg={dg} />}
      {spec.summary === 'modes' && <ModesTable />}
      {spec.summary === 'switchover' && <SwitchoverTable />}
      {spec.summary === 'adg' && <AdgTable />}
      {spec.dgmgrl && <DgmgrlOutput dg={dg} command={spec.dgmgrl} />}
    </div>
  )
}

export function DgmgrlOutput({ dg, command }: { dg: DgState; command: string }) {
  const lines = useMemo(() => runDgmgrl(dg, command).lines, [dg, command])
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Broker output at this step</div>
      <pre className="scroll-thin max-h-64 overflow-auto rounded-md border border-white/10 bg-black/60 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-slate-200">
        <span className="text-sky-300">DGMGRL&gt; {command};</span>
        {'\n'}
        {lines.join('\n')}
      </pre>
    </div>
  )
}

function FailoverCard({ dg }: { dg: DgState }) {
  const f = dg.lastFailover
  if (!f) return null
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="rounded-md border border-amber-400/40 bg-amber-500/[0.08] p-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">RPO (data lost)</div>
        <div className="text-lg font-bold text-white">{f.lostScn === 0 ? 'Zero' : `~${fmtSec(f.lostSec)}`}</div>
        <div className="text-[11px] text-slate-300">{f.lostScn === 0 ? 'SYNC: every committed transaction was already on the standby.' : `${Math.round(f.lostScn).toLocaleString("en-US")} SCNs of redo never reached the standby (ASYNC).`}</div>
      </div>
      <div className="rounded-md border border-sky-400/40 bg-sky-500/[0.08] p-3">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">RTO (outage)</div>
        <div className="text-lg font-bold text-white">{f.rtoSec !== null ? fmtSec(f.rtoSec) : '—'}</div>
        <div className="text-[11px] text-slate-300">From the disaster to the new primary opening (simplified).</div>
      </div>
    </div>
  )
}

const th = 'border-b border-white/10 px-2 py-1 text-left font-semibold text-slate-300'
const td = 'border-b border-white/5 px-2 py-1 align-top text-slate-200'

function Table({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-white/10">
      <table className="w-full text-[11px]">
        <thead className="bg-white/[0.04]">
          <tr>
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r[0]}>
              {r.map((c, i) => (
                <td key={i} className={i === 0 ? `${td} font-semibold text-white` : td}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function ModesTable() {
  return (
    <Table
      head={['Mode', 'Transport', 'Commit speed', 'Data loss on disaster', 'If the standby is unreachable']}
      rows={[
        ['Maximum Performance', 'ASYNC', 'Fastest: never waits for the standby', 'Possible: the transport lag (usually seconds)', 'Primary carries on; standby falls behind'],
        ['Maximum Availability', 'SYNC (or FASTSYNC)', 'Waits for the standby ACK: + one round trip', 'Zero while synchronized', 'Stalls up to NET_TIMEOUT, then runs unprotected, resyncs later'],
        ['Maximum Protection', 'SYNC', 'Waits for the standby ACK: + one round trip', 'Zero, guaranteed', 'Primary shuts down rather than run unprotected'],
      ]}
    />
  )
}

function SwitchoverTable() {
  return (
    <Table
      head={['', 'Switchover', 'Failover']}
      rows={[
        ['When', 'Planned: patching, maintenance, DR test', 'Unplanned: the primary is lost'],
        ['Data loss', 'None', 'None with SYNC; the transport lag with ASYNC'],
        ['Old primary', 'Becomes a standby immediately', 'Must be reinstated (needs Flashback Database) or rebuilt'],
        ['Command', "SWITCHOVER TO 'hyd'", "FAILOVER TO 'hyd'"],
      ]}
    />
  )
}

function AdgTable() {
  return (
    <Table
      head={['Standby state', 'Users can', 'Redo received', 'Redo applied']}
      rows={[
        ['Physical standby (MOUNTED)', 'Nothing (protection only)', 'Yes', 'Yes'],
        ['Active Data Guard (READ ONLY WITH APPLY)', 'Run read-only queries (licensed option)', 'Yes', 'Yes'],
        ['Snapshot standby (READ WRITE)', 'Read and write test data', 'Yes', 'No, until converted back (test changes discarded)'],
      ]}
    />
  )
}

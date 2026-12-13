import { clock, getUndoSimulation } from '../../simulation/undoSimulator'
import { getWorldState, useExplorerStore } from '../../store/useExplorerStore'
import type { UndoWorldState } from '../../types'
import { Toggle } from './Toggle'

const OTHER_ROWS: [string, string, number][] = [
  ['7369', 'SMITH', 800],
  ['7566', 'JONES', 2975],
]

/** Session A's view vs Session B's view of the EMP table, updated live per step. */
export function SessionCompareView() {
  const undo = useExplorerStore((s) => getWorldState(s).undo)
  const splitView = useExplorerStore((s) => s.splitView)
  const setSplitView = useExplorerStore((s) => s.setSplitView)
  if (!undo) return null
  return (
    <section aria-label="Session A and Session B views" className="space-y-2 rounded-lg border border-white/10 bg-white/[0.03] p-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">What each session sees</h3>
        <Toggle checked={splitView} onChange={setSplitView} label="Split view" />
      </div>
      {splitView && (
        <div className="grid grid-cols-2 gap-2">
          <SessionTable
            title="Session A"
            subtitle={undo.snapshotScn ? `as of SCN ${undo.snapshotScn}` : 'no query yet'}
            color="#60a5fa"
            value={aValue(undo)}
            note={aNote(undo)}
          />
          <SessionTable title="Session B" subtitle={bSubtitle(undo)} color="#f87171" value={bValue(undo)} note={bNote(undo)} />
        </div>
      )}
      {splitView && (
        <p className="text-[11px] leading-snug text-slate-400">
          Current block in the buffer cache: SAL = <b className={undo.dataSal === 5000 ? 'text-slate-200' : 'text-red-300'}>{undo.dataSal}</b>
          {undo.clone === 'applied' && (
            <>
              {' '}
              · CR clone for A: SAL = <b className="text-sky-300">5000</b>
            </>
          )}
        </p>
      )}
    </section>
  )
}

function aValue(u: UndoWorldState): string {
  if (u.aSees === 'ORA-01555') return 'ORA-01555'
  if (u.aSees !== '?') return u.aSees
  return u.snapshotScn ? '… not read yet' : '—'
}
function aNote(u: UndoWorldState): string {
  if (u.aSees === 'ORA-01555') return 'Query failed: the undo needed for SCN 1000 was overwritten.'
  if (u.aSees === '5000') return 'Rebuilt from undo (CR clone).'
  if (u.warning) return 'Block is newer than SCN 1000: needs undo.'
  return u.snapshotScn ? 'Every row must look as of SCN 1000.' : ''
}
function bValue(u: UndoWorldState): string {
  return u.bSees
}
function bSubtitle(u: UndoWorldState): string {
  return u.bTxn === 'active' ? 'own uncommitted change' : u.bTxn === 'committed' ? 'after COMMIT (SCN 1005)' : 'latest committed data'
}
function bNote(u: UndoWorldState): string {
  if (u.bTxn === 'active') return 'B sees its own change; others do not yet.'
  if (u.bTxn === 'committed') return 'Committed: new queries see 9000.'
  return ''
}

function SessionTable({ title, subtitle, color, value, note }: { title: string; subtitle: string; color: string; value: string; note: string }) {
  const isError = value.startsWith('ORA')
  return (
    <div className="rounded-md border p-2" style={{ borderColor: `${color}66`, background: `${color}0d` }}>
      <div className="text-xs font-semibold" style={{ color }}>
        {title}
      </div>
      <div className="mb-1 text-[10px] text-slate-400">{subtitle}</div>
      <table className="w-full font-mono text-[10.5px] text-slate-300">
        <thead>
          <tr className="text-left text-slate-500">
            <th className="font-normal">EMPNO</th>
            <th className="font-normal">SAL</th>
          </tr>
        </thead>
        <tbody>
          {OTHER_ROWS.map(([no, , sal]) => (
            <tr key={no}>
              <td>{no}</td>
              <td>{sal}</td>
            </tr>
          ))}
          <tr className="font-bold">
            <td>7839</td>
            <td className={isError ? 'text-red-400' : value === '5000' ? 'text-emerald-300' : value.startsWith('9000') ? 'text-red-300' : 'text-slate-400'}>{value}</td>
          </tr>
        </tbody>
      </table>
      {note && <div className="mt-1 text-[10px] leading-snug text-slate-400">{note}</div>}
    </div>
  )
}

/** Final split-screen card: what A saw vs what B saw. */
export function ReadConsistencySummary() {
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 text-[12px]">
        <div className="rounded-md border border-sky-400/50 bg-sky-500/10 p-2.5">
          <div className="font-semibold text-sky-300">Session A saw</div>
          <div className="mt-1 font-mono text-lg font-bold text-white">SAL 5000</div>
          <ul className="mt-1 space-y-0.5 text-[11px] text-slate-300">
            <li>• data as of SCN 1000</li>
            <li>• from a CR clone built with undo</li>
            <li>• never waited for B</li>
          </ul>
        </div>
        <div className="rounded-md border border-red-400/50 bg-red-500/10 p-2.5">
          <div className="font-semibold text-red-300">Session B saw</div>
          <div className="mt-1 font-mono text-lg font-bold text-white">SAL 9000</div>
          <ul className="mt-1 space-y-0.5 text-[11px] text-slate-300">
            <li>• its own change, then committed at SCN 1005</li>
            <li>• the current block</li>
            <li>• never waited for A</li>
          </ul>
        </div>
      </div>
      <p className="rounded-md bg-emerald-500/10 px-2.5 py-1.5 text-[12px] text-emerald-200">
        Session A saw consistent data as of SCN 1000. Session B was never blocked. Session A was never blocked.
      </p>
    </div>
  )
}

/** Causes & fixes card for ORA-01555, using the actual simulation numbers. */
export function Ora01555Summary() {
  const lab = useExplorerStore((s) => s.undoLab)
  const sim = getUndoSimulation(lab)
  const lostAt = sim.beforeImageLostAt
  const reason =
    lostAt === null
      ? ''
      : lostAt - 10 >= sim.effectiveRetention
        ? `B's undo had already EXPIRED (kept ${clock(sim.effectiveRetention)}, but the query ran ${clock(lab.queryDuration)}), so it was reused at ${clock(lostAt)}.`
        : `The tablespace was full, so Oracle overwrote B's still-UNEXPIRED undo at ${clock(lostAt)} (no RETENTION GUARANTEE).`
  return (
    <div className="space-y-2 text-[12px]">
      <div className="rounded-md border border-red-400/40 bg-red-500/10 p-2.5 text-slate-200">
        <div className="mb-1 font-semibold text-red-300">What happened in this run</div>
        {reason}
      </div>
      <div className="rounded-md border border-emerald-400/30 bg-emerald-500/[0.07] p-2.5">
        <div className="mb-1 font-semibold text-emerald-300">Fixes (try them in the Undo Lab)</div>
        <ul className="space-y-1 text-slate-200">
          <li>• <b>Increase the undo tablespace</b> or enable <b>AUTOEXTEND</b> so committed undo is not reused too early.</li>
          <li>• <b>Increase UNDO_RETENTION</b> to at least the longest query time, and use <b>RETENTION GUARANTEE</b> if needed (new transactions may then fail with ORA-30036 instead).</li>
          <li>• <b>Tune the long query</b> so it finishes faster and needs younger undo.</li>
          <li>
            • <b>Avoid fetch-across-commit</b>: don't COMMIT inside a loop that is still fetching from the same table. Your own commits release undo the open
            cursor still needs.
          </li>
        </ul>
      </div>
    </div>
  )
}

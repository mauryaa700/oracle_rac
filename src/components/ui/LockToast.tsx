import { scenarioById } from '../../data/scenarios'
import { getLockState, getLockStepEvents, useExplorerStore } from '../../store/useExplorerStore'

/** Error toast for the locks module: the ORA- error raised in the current step (or the latest Lab error). */
export function LockToast() {
  const isLocks = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'locks')
  const events = useExplorerStore((s) => getLockStepEvents(s))
  const lock = useExplorerStore((s) => getLockState(s))
  if (!isLocks) return null
  const err = [...events].reverse().find((e) => e.kind === 'error')
  if (!err || !err.s) return null
  const ses = lock.sessions[err.s]
  if (!ses.lastError) return null
  const deadlock = events.find((e) => e.kind === 'deadlock')
  return (
    <div role="alert" className="pointer-events-none absolute right-3 top-16 z-50 w-[min(92%,460px)]">
      <div className="rounded-lg border border-red-400 bg-red-950/95 px-4 py-3 shadow-[0_0_30px_rgba(239,68,68,0.55)]">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-red-300">Session {err.s} · statement failed</div>
        <div className="mt-0.5 font-mono text-[12.5px] font-semibold text-red-100">{ses.lastError.message}</div>
        {deadlock && <div className="mt-1 font-mono text-[11px] text-amber-200">alert log: ORA-00060: Deadlock detected. More info in file …/trace/orcl_ora_4711.trc</div>}
      </div>
    </div>
  )
}

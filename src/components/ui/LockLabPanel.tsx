import { useEffect, useState } from 'react'
import { ROW_NAMES, ROWS, SESSIONS, SID, type LockAction, type RowId, type SessionId } from '../../simulation/lockSimulator'
import { useExplorerStore } from '../../store/useExplorerStore'
import { SESSION_COLOR } from '../3d/locks/lockUi'

const TICK = 0.25

/** Lock Lab: three session consoles that drive the lock simulator live. */
export function LockLabPanel() {
  const lab = useExplorerStore((s) => s.lockLab)
  const view = useExplorerStore((s) => s.view)
  const act = useExplorerStore((s) => s.lockLabAct)
  const reset = useExplorerStore((s) => s.lockLabReset)

  // The simulated clock runs in real time while the Lab is on screen.
  useEffect(() => {
    if (view !== 'lab') return
    const id = window.setInterval(() => {
      const st = useExplorerStore.getState().lockLab
      if (SESSIONS.some((s) => st.sessions[s].status === 'waiting')) act({ type: 'tick', seconds: TICK })
      else useExplorerStore.setState({ lockLab: { ...st, t: st.t + TICK } })
    }, TICK * 1000)
    return () => window.clearInterval(id)
  }, [view, act])

  const recipe = (actions: LockAction[]) => {
    reset()
    actions.forEach((a) => useExplorerStore.getState().lockLabAct(a))
  }

  return (
    <section aria-label="Lock Lab" className="space-y-3 rounded-lg border border-amber-400/30 bg-amber-400/[0.05] p-3">
      <div className="flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">Lock Lab</h3>
        <button type="button" onClick={reset} className="rounded border border-white/15 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-white/10">
          Reset lab
        </button>
      </div>
      <div className="flex flex-wrap gap-1.5 text-[11px]">
        <span className="text-slate-400">Quick start:</span>
        <button
          type="button"
          className="rounded border border-white/15 px-2 py-0.5 text-slate-200 hover:bg-white/10"
          onClick={() =>
            recipe([
              { type: 'update', s: 'A', row: '7839', value: 6000 },
              { type: 'update', s: 'B', row: '7839', value: 7000 },
              { type: 'update', s: 'C', row: '7839', value: 8000 },
            ])
          }
        >
          Blocking chain
        </button>
        <button
          type="button"
          className="rounded border border-white/15 px-2 py-0.5 text-slate-200 hover:bg-white/10"
          onClick={() =>
            recipe([
              { type: 'update', s: 'A', row: '7839', value: 6000 },
              { type: 'update', s: 'B', row: '7902', value: 3500 },
              { type: 'update', s: 'A', row: '7902', value: 3100 },
            ])
          }
        >
          Almost a deadlock (now let B update 7839)
        </button>
      </div>
      <div className="space-y-2">
        {SESSIONS.map((s) => (
          <SessionConsole key={s} s={s} />
        ))}
      </div>
      <div className="rounded-md border border-white/10 bg-black/40 p-2">
        <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Event log</div>
        <ol className="max-h-36 space-y-0.5 overflow-y-auto font-mono text-[10px] text-slate-300">
          {lab.log.length === 0 && <li className="text-slate-500">nothing yet: run a statement</li>}
          {[...lab.log].reverse().slice(0, 30).map((e, i) => (
            <li key={i} className={e.kind === 'error' || e.kind === 'deadlock' ? 'text-red-300' : e.kind === 'wait' ? 'text-amber-200' : e.kind === 'release' ? 'text-emerald-300' : ''}>
              {e.t.toFixed(1)}s {e.text}
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function SessionConsole({ s }: { s: SessionId }) {
  const ses = useExplorerStore((st) => st.lockLab.sessions[s])
  const rows = useExplorerStore((st) => st.lockLab.rows)
  const act = useExplorerStore((st) => st.lockLabAct)
  const [row, setRow] = useState<RowId>('7839')
  const [waitN, setWaitN] = useState(5)
  const busy = ses.status === 'waiting'
  const killed = ses.status === 'killed'
  const disabled = busy || killed
  const color = SESSION_COLOR[s]
  const btn = 'rounded border px-1.5 py-0.5 text-[10.5px] disabled:cursor-not-allowed disabled:opacity-35 hover:bg-white/10'

  const status = killed
    ? 'KILLED: reconnect to continue'
    : busy
      ? `waiting for ${ses.waitingFor} (enq: TX - row lock contention)`
      : ses.held.length
        ? `transaction open · holds ${ses.held.join(', ')}`
        : 'idle'

  return (
    <div className="rounded-md border p-2" style={{ borderColor: `${color}66`, background: `${color}0f` }}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-semibold" style={{ color }}>
          Session {s} <span className="font-mono text-[10px] text-slate-400">SID {SID[s]}</span>
        </span>
        <span className={`truncate text-[10px] ${busy ? 'text-red-300' : 'text-slate-400'}`}>{status}</span>
      </div>
      {ses.lastError && <div className="mb-1 font-mono text-[10px] text-red-300">{ses.lastError.message}</div>}
      <div className="flex flex-wrap items-center gap-1">
        <label className="text-[10.5px] text-slate-400">
          row{' '}
          <select
            value={row}
            onChange={(e) => setRow(e.target.value as RowId)}
            className="rounded border border-white/15 bg-[#121a36] px-1 py-0.5 text-[10.5px] text-slate-100"
            aria-label={`Session ${s} row`}
          >
            {ROWS.map((r) => (
              <option key={r} value={r}>
                {r} {ROW_NAMES[r]}
              </option>
            ))}
          </select>
        </label>
        <button type="button" disabled={disabled} className={btn} style={{ borderColor: `${color}88` }} onClick={() => act({ type: 'update', s, row, value: rows[row].value + 100 })}>
          UPDATE (+100)
        </button>
        <button type="button" disabled={disabled} className={btn} style={{ borderColor: `${color}55` }} onClick={() => act({ type: 'select', s })}>
          SELECT *
        </button>
        <button type="button" disabled={disabled} className={btn} style={{ borderColor: `${color}55` }} onClick={() => act({ type: 'selectForUpdate', s, row, wait: 'nowait' })}>
          FOR UPDATE NOWAIT
        </button>
        <span className="flex items-center gap-0.5">
          <button type="button" disabled={disabled} className={btn} style={{ borderColor: `${color}55` }} onClick={() => act({ type: 'selectForUpdate', s, row, wait: waitN })}>
            FOR UPDATE WAIT
          </button>
          <input
            type="number"
            min={1}
            max={30}
            value={waitN}
            onChange={(e) => setWaitN(Math.max(1, Math.min(30, Number(e.target.value) || 1)))}
            className="w-9 rounded border border-white/15 bg-[#121a36] px-1 text-[10.5px] text-slate-100"
            aria-label={`Session ${s} WAIT seconds`}
          />
        </span>
        <button type="button" disabled={disabled} className={`${btn} border-emerald-400/50 text-emerald-200`} onClick={() => act({ type: 'commit', s })}>
          COMMIT
        </button>
        <button type="button" disabled={disabled} className={`${btn} border-amber-400/50 text-amber-200`} onClick={() => act({ type: 'rollback', s })}>
          ROLLBACK
        </button>
        {killed ? (
          <button type="button" className={`${btn} border-sky-400/50 text-sky-200`} onClick={() => act({ type: 'reconnect', s })}>
            Reconnect
          </button>
        ) : (
          <button type="button" className={`${btn} border-red-400/60 text-red-200`} onClick={() => act({ type: 'kill', s })} title="DBA: ALTER SYSTEM KILL SESSION">
            DBA: kill
          </button>
        )}
      </div>
    </div>
  )
}

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { dbByName, primaryDb, standbyDb, type DgAction, type ProtectionMode } from '../../simulation/dataGuardSimulator'
import { DGMGRL_HELP } from '../../simulation/dgmgrl'
import { useExplorerStore } from '../../store/useExplorerStore'
import { Toggle } from './Toggle'

/** Ticks the Sandbox simulator in real time (× speed) while the Sandbox is open and not paused. */
export function useDgSandboxClock() {
  const sandbox = useExplorerStore((s) => s.sceneMode === 'dataguard' && s.scenarioId === 'dg-sandbox')
  const paused = useExplorerStore((s) => s.dgPaused)
  useEffect(() => {
    if (!sandbox || paused) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const dt = Math.min(1, (now - last) / 1000) * useExplorerStore.getState().speed
      last = now
      useExplorerStore.getState().dgAct({ type: 'tick', seconds: dt })
    }, 200)
    return () => window.clearInterval(id)
  }, [sandbox, paused])
}

const btn =
  'rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40'
const danger = 'rounded-md border border-red-400/40 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-200 transition hover:bg-red-500/25'

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{title}</div>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  )
}

/** Data Guard Sandbox: every control drives the simulator; the DGMGRL console does the same. */
export function DgSandboxPanel() {
  useDgSandboxClock()
  const dg = useExplorerStore((s) => s.dgSandbox)
  const latency = useExplorerStore((s) => s.dgLatencyMs)
  const paused = useExplorerStore((s) => s.dgPaused)
  const names = useExplorerStore((s) => s.dgSiteNames)
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null)
  const { dgAct, setDgLatency, setDgPaused, dgReset, setDgSiteName } = useExplorerStore.getState()
  const p = primaryDb(dg)
  const sb = standbyDb(dg)
  const failed = dg.dbs.find((d) => d.needsReinstate)
  const darkSite = dg.dbs.find((d) => !d.siteUp)

  const act = (a: DgAction) => {
    const r = dgAct(a)
    if (r.error) setToast({ text: r.error, error: true })
    else if (r.message) setToast({ text: r.message, error: false })
  }

  return (
    <div className="space-y-3 rounded-lg border border-amber-400/30 bg-amber-400/[0.05] p-3">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">Data Guard Sandbox</div>
          <div className="text-[11px] text-slate-400">Live simulation · t = {dg.t.toFixed(0)} s (simplified timings)</div>
        </div>
        <div className="flex gap-1.5">
          <button type="button" className={btn} onClick={() => setDgPaused(!paused)}>
            {paused ? '▶ Resume' : '❚❚ Pause'}
          </button>
          <button type="button" className={btn} onClick={() => (dgReset(), setToast(null))}>
            Reset
          </button>
        </div>
      </div>

      {toast && (
        <div role="status" className={`rounded-md border px-2.5 py-1.5 text-[11px] ${toast.error ? 'border-red-400/40 bg-red-950/60 text-red-200' : 'border-emerald-400/30 bg-emerald-950/50 text-emerald-200'}`}>
          {toast.text}
        </div>
      )}

      <Group title="Protection mode">
        {(['MaxPerformance', 'MaxAvailability', 'MaxProtection'] as ProtectionMode[]).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={dg.mode === m}
            onClick={() => act({ type: 'setProtection', mode: m })}
            className={`rounded-md border px-2 py-1 text-[11px] ${dg.mode === m ? 'border-sky-400 bg-sky-500/25 text-sky-100' : 'border-white/15 text-slate-300 hover:bg-white/10'}`}
          >
            {m.replace('Max', 'Max ')} ({m === 'MaxPerformance' ? 'ASYNC' : 'SYNC'})
          </button>
        ))}
      </Group>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="text-[11px] text-slate-300">
          WAN latency (one way): <b className="text-white">{latency} ms</b>
          <input type="range" min={1} max={200} step={1} value={latency} onChange={(e) => setDgLatency(Number(e.target.value))} className="w-full" />
        </label>
        <label className="text-[11px] text-slate-300">
          Transaction rate: <b className="text-white">{dg.txPerSec}/s</b>
          <input type="range" min={0} max={200} step={5} value={dg.txPerSec} onChange={(e) => act({ type: 'setTxRate', perSec: Number(e.target.value) })} className="w-full" />
        </label>
      </div>

      <Group title="Workload">
        <button type="button" className={btn} onClick={() => act({ type: 'commit' })} disabled={!p}>
          Run a COMMIT
        </button>
        <span className="text-[11px] text-slate-400">Last commit ≈ {dg.commitsStalled ? 'waiting…' : `${dg.lastCommitMs.toFixed(1)} ms`}</span>
      </Group>

      <Group title="Network">
        {dg.netUp ? (
          <button type="button" className={danger} onClick={() => act({ type: 'cutNetwork' })}>
            ✕ Cut WAN
          </button>
        ) : (
          <button type="button" className={btn} onClick={() => act({ type: 'restoreNetwork' })}>
            Restore WAN
          </button>
        )}
      </Group>

      <Group title={`Standby${sb ? ` (${sb.name})` : ''}`}>
        <button type="button" className={btn} disabled={!sb} onClick={() => act({ type: sb?.applyOn ? 'stopApply' : 'startApply' })}>
          {sb?.applyOn ? 'Stop Redo Apply' : 'Start Redo Apply'}
        </button>
        <button type="button" className={btn} disabled={!sb} onClick={() => act({ type: sb?.openMode.startsWith('READ ONLY') ? 'mountStandby' : 'openReadOnly' })}>
          {sb?.openMode.startsWith('READ ONLY') ? 'Back to MOUNTED' : 'Open READ ONLY (ADG)'}
        </button>
        {sb?.role === 'SNAPSHOT STANDBY' ? (
          <>
            <button type="button" className={btn} onClick={() => act({ type: 'snapshotWrite', rows: 50 })}>
              Write test data
            </button>
            <button type="button" className={btn} onClick={() => act({ type: 'convertPhysical' })}>
              Convert to PHYSICAL
            </button>
          </>
        ) : (
          <button type="button" className={btn} disabled={!sb} onClick={() => act({ type: 'convertSnapshot' })}>
            Convert to SNAPSHOT
          </button>
        )}
      </Group>

      <Group title="Role changes">
        <button type="button" className={btn} disabled={!p || !sb} onClick={() => sb && act({ type: 'switchover', to: sb.name })}>
          Switchover to {sb?.name ?? 'standby'}
        </button>
        {darkSite ? (
          <button type="button" className={btn} onClick={() => act({ type: 'restoreSite', name: darkSite.name })}>
            Power back on {darkSite.name}
          </button>
        ) : (
          <button type="button" className={danger} disabled={!p} onClick={() => act({ type: 'disaster' })}>
            🔥 Disaster at {p?.name ?? 'primary'}
          </button>
        )}
        <button
          type="button"
          className={btn}
          onClick={() => {
            const target = dg.dbs.find((d) => d.role !== 'PRIMARY' && d.siteUp && !d.needsReinstate)
            if (target) act({ type: 'failover', to: target.name })
            else setToast({ text: 'Error: no standby database is available to fail over to.', error: true })
          }}
        >
          Failover
        </button>
        <button type="button" className={btn} disabled={!failed} onClick={() => failed && act({ type: 'reinstate', name: failed.name })}>
          Reinstate {failed?.name ?? ''}
        </button>
      </Group>

      <Group title="Observer and flashback">
        <Toggle checked={dg.observer.enabled} onChange={(v) => act({ type: 'setObserver', on: v })} label="Observer" />
        <Toggle checked={dg.observer.fsfo} onChange={(v) => act({ type: 'setFsfo', on: v })} label="Fast-Start Failover" />
        {(['mum', 'hyd'] as const).map((n) => (
          <Toggle key={n} checked={!!dbByName(dg, n)?.flashback} onChange={(v) => act({ type: 'setFlashback', name: n, on: v })} label={`Flashback ${n}`} />
        ))}
      </Group>

      <details className="text-[11px] text-slate-300">
        <summary className="cursor-pointer text-slate-400">Site labels</summary>
        <div className="mt-1.5 grid gap-1.5">
          {(['mum', 'hyd', 'observer'] as const).map((k) => (
            <input
              key={k}
              aria-label={`Label for ${k}`}
              value={names[k]}
              maxLength={40}
              onChange={(e) => setDgSiteName(k, e.target.value)}
              className="rounded border border-white/10 bg-black/40 px-2 py-1 text-xs text-slate-100 outline-none focus:border-sky-400"
            />
          ))}
        </div>
      </details>

      <DgmgrlConsole />
      <EventLog />
    </div>
  )
}

/** The live DGMGRL prompt. */
export function DgmgrlConsole() {
  const transcript = useExplorerStore((s) => s.dgConsole)
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [hi, setHi] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [transcript])
  const run = (cmd: string) => {
    if (!cmd.trim()) return
    useExplorerStore.getState().dgCommand(cmd)
    setHistory((h) => [...h, cmd])
    setHi(-1)
    setInput('')
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">DGMGRL console</div>
        <div className="flex flex-wrap gap-1">
          {['SHOW CONFIGURATION', "SHOW DATABASE 'hyd'", "VALIDATE DATABASE 'hyd'", 'HELP'].map((c) => (
            <button key={c} type="button" className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300 hover:bg-white/10" onClick={() => run(c)}>
              {c}
            </button>
          ))}
        </div>
      </div>
      <div ref={box} className="scroll-thin h-56 overflow-auto rounded-md border border-white/10 bg-black/70 p-2 font-mono text-[10.5px] leading-relaxed" aria-live="polite">
        {transcript.length === 0 && <div className="whitespace-pre text-slate-500">{['DGMGRL for Linux (simulated)', 'Connected to "mum" (primary).', 'Type HELP for the supported commands.'].join('\n')}</div>}
        {transcript.map((t, i) => (
          <div key={i}>
            <div className="text-sky-300">DGMGRL&gt; {t.input}</div>
            <div className={`whitespace-pre-wrap ${t.error ? 'text-red-300' : 'text-slate-200'}`}>{t.lines.join('\n')}</div>
          </div>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(input)
        }}
        className="flex items-center gap-1.5"
      >
        <span className="font-mono text-[11px] text-sky-300">DGMGRL&gt;</span>
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' && history.length) {
              e.preventDefault()
              const j = hi < 0 ? history.length - 1 : Math.max(0, hi - 1)
              setHi(j)
              setInput(history[j])
            }
            if (e.key === 'ArrowDown' && hi >= 0) {
              e.preventDefault()
              const j = hi + 1
              if (j >= history.length) {
                setHi(-1)
                setInput('')
              } else {
                setHi(j)
                setInput(history[j])
              }
            }
            e.stopPropagation()
          }}
          placeholder="e.g. SWITCHOVER TO 'hyd'"
          aria-label="DGMGRL command"
          spellCheck={false}
          className="min-w-0 flex-1 rounded border border-white/10 bg-black/50 px-2 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-sky-400"
        />
        <button type="submit" className={btn}>
          Run
        </button>
      </form>
      <details className="text-[10.5px] text-slate-400">
        <summary className="cursor-pointer">Supported commands</summary>
        <pre className="mt-1 whitespace-pre-wrap font-mono text-[10px] text-slate-300">{DGMGRL_HELP.join('\n')}</pre>
      </details>
    </div>
  )
}

function EventLog() {
  const events = useExplorerStore((s) => s.dgSandbox.events)
  const color = { info: 'text-slate-300', warn: 'text-amber-200', error: 'text-red-300', ok: 'text-emerald-300' } as const
  return (
    <div className="space-y-1">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Event log (alert log style)</div>
      <ol className="scroll-thin max-h-40 overflow-auto rounded-md border border-white/10 bg-black/40 p-2 font-mono text-[10px]">
        {events.length === 0 && <li className="text-slate-500">No events yet.</li>}
        {events
          .slice()
          .reverse()
          .slice(0, 40)
          .map((e, i) => (
            <li key={`${e.t}-${i}`} className={color[e.level]}>
              <span className="text-slate-500">t={e.t}s </span>
              {e.text}
            </li>
          ))}
      </ol>
    </div>
  )
}

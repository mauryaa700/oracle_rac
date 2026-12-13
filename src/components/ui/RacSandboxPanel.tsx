import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RAC_HELP } from '../../simulation/racConsole'
import { nodeById, type IndexType, type NodeId, type RacAction, type Workload } from '../../simulation/racSimulator'
import { useExplorerStore } from '../../store/useExplorerStore'
import { ConsoleOutput, promptFor } from './RacStepExtras'
import { Toggle } from './Toggle'

/** Ticks the RAC Sandbox simulator in real time (× speed) while the Sandbox is open and not paused. */
export function useRacSandboxClock() {
  const sandbox = useExplorerStore((s) => s.sceneMode === 'rac' && s.scenarioId === 'rac-sandbox')
  const paused = useExplorerStore((s) => s.racPaused)
  useEffect(() => {
    if (!sandbox || paused) return
    let last = performance.now()
    const id = window.setInterval(() => {
      const now = performance.now()
      const dt = Math.min(1, (now - last) / 1000) * useExplorerStore.getState().speed
      last = now
      useExplorerStore.getState().racAct({ type: 'tick', seconds: dt })
    }, 250)
    return () => window.clearInterval(id)
  }, [sandbox, paused])
}

const btn =
  'rounded-md border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/15 disabled:cursor-not-allowed disabled:opacity-40'
const danger = 'rounded-md border border-red-400/40 bg-red-500/10 px-2 py-1 text-[11px] font-medium text-red-200 transition hover:bg-red-500/25 disabled:cursor-not-allowed disabled:opacity-40'
const sel = 'rounded border border-white/15 bg-black/50 px-1.5 py-1 text-[11px] text-slate-100'

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{title}</div>
      <div className="flex flex-wrap items-center gap-1.5">{children}</div>
    </div>
  )
}

function Radio<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`rounded-md border px-2 py-1 text-[11px] ${value === v ? 'border-sky-400 bg-sky-500/25 text-sky-100' : 'border-white/15 text-slate-300 hover:bg-white/10'}`}
        >
          {l}
        </button>
      ))}
    </div>
  )
}

/** RAC Sandbox: every control drives the simulator; the console (srvctl, crsctl, olsnodes, GV$) does the same. */
export function RacSandboxPanel() {
  useRacSandboxClock()
  const rac = useExplorerStore((s) => s.racSandbox)
  const paused = useExplorerStore((s) => s.racPaused)
  const grd = useExplorerStore((s) => s.racGrd)
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null)
  const [svc, setSvc] = useState('OLTP')
  const [via, setVia] = useState<'scan' | 'host'>('scan')
  const [newSvc, setNewSvc] = useState('BATCH')
  const [pref, setPref] = useState<NodeId[]>([1, 2])
  const [reloc, setReloc] = useState({ name: 'OLTP', to: 2 as NodeId })
  const [req, setReq] = useState({ node: 2 as NodeId, block: 'b42', mode: 'current' as 'current' | 'cr' })
  const { racAct, setRacPaused, racReset, setRacGrd } = useExplorerStore.getState()

  const act = (a: RacAction) => {
    const r = racAct(a)
    if (r.error) setToast({ text: r.error, error: true })
    else if (r.message) setToast({ text: r.message, error: false })
    else setToast(null)
  }
  const ids = rac.nodes.map((n) => n.id)
  const service = rac.services.find((v) => v.name === reloc.name)

  return (
    <div className="space-y-3 rounded-lg border border-amber-400/30 bg-amber-400/[0.05] p-3">
      <div className="flex items-center justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-300">RAC Sandbox</div>
          <div className="text-[11px] text-slate-400">Live simulation · t = {rac.t.toFixed(0)} s · misscount {rac.misscount} s (simplified timings)</div>
        </div>
        <div className="flex gap-1.5">
          <button type="button" className={btn} onClick={() => setRacPaused(!paused)}>
            {paused ? '▶ Resume' : '❚❚ Pause'}
          </button>
          <button type="button" className={btn} onClick={() => (racReset(), setToast(null))}>
            Reset
          </button>
        </div>
      </div>

      {toast && (
        <div role="status" className={`rounded-md border px-2.5 py-1.5 text-[11px] ${toast.error ? 'border-red-400/40 bg-red-950/60 text-red-200' : 'border-emerald-400/30 bg-emerald-950/50 text-emerald-200'}`}>
          {toast.text}
        </div>
      )}

      <Group title="Nodes">
        <button type="button" className={btn} disabled={rac.nodes.length >= 3} onClick={() => act({ type: 'addNode' })}>
          + Add node3
        </button>
        <button type="button" className={btn} disabled={rac.nodes.length < 3} onClick={() => act({ type: 'removeNode' })}>
          − Remove node3
        </button>
      </Group>
      <div className="space-y-1">
        {rac.nodes.map((n) => (
          <div key={n.id} className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="w-24 font-mono text-slate-300">
              {n.name} <span className={n.state === 'UP' ? 'text-emerald-300' : 'text-red-300'}>{n.powered ? n.state : 'OFF'}</span>
            </span>
            {n.powered && n.state !== 'REBOOTING' && n.state !== 'STARTING' ? (
              <button type="button" className={danger} onClick={() => act({ type: 'killNode', node: n.id })}>
                ⚡ Kill
              </button>
            ) : (
              <button type="button" className={btn} disabled={n.powered && n.state !== 'DOWN'} onClick={() => act({ type: 'restartNode', node: n.id })}>
                Restart
              </button>
            )}
            <button type="button" className={n.icUp ? danger : btn} onClick={() => act({ type: n.icUp ? 'cutInterconnect' : 'restoreInterconnect', node: n.id })}>
              {n.icUp ? '✕ Interconnect NIC' : 'Fix interconnect NIC'}
            </button>
            <button type="button" className={n.publicUp ? danger : btn} onClick={() => act({ type: n.publicUp ? 'cutPublic' : 'restorePublic', node: n.id })}>
              {n.publicUp ? '✕ Public NIC' : 'Fix public NIC'}
            </button>
          </div>
        ))}
      </div>
      <Group title="Networks">
        <button type="button" className={danger} onClick={() => act({ type: 'cutInterconnect' })}>
          ✕ Cut the whole interconnect
        </button>
        <button type="button" className={btn} onClick={() => act({ type: 'restoreInterconnect' })}>
          Restore interconnect
        </button>
      </Group>

      <Group title="Clients">
        <select aria-label="Service" className={sel} value={svc} onChange={(e) => setSvc(e.target.value)}>
          {rac.services.map((v) => (
            <option key={v.name}>{v.name}</option>
          ))}
        </select>
        <Radio label="How clients connect" value={via} onChange={setVia} options={[['scan', 'via SCAN + FAN/TAF'], ['host', 'via node1 host name']]} />
        <button type="button" className={btn} onClick={() => act({ type: 'addClients', count: 4, service: svc, via, host: 1, failover: via === 'scan' })}>
          + Add 4 clients
        </button>
      </Group>

      <Group title="Services">
        <input aria-label="New service name" value={newSvc} maxLength={12} onChange={(e) => setNewSvc(e.target.value.replace(/[^\w]/g, ''))} className={`${sel} w-20 font-mono`} />
        {ids.map((i) => (
          <label key={i} className="flex items-center gap-1 text-[11px] text-slate-300">
            <input type="checkbox" checked={pref.includes(i)} onChange={(e) => setPref(e.target.checked ? [...pref, i] : pref.filter((x) => x !== i))} />
            orcl{i}
          </label>
        ))}
        <button type="button" className={btn} disabled={!newSvc || !pref.length} onClick={() => act({ type: 'createService', name: newSvc, preferred: pref.filter((x) => ids.includes(x)), available: ids.filter((x) => !pref.includes(x)) })}>
          Create
        </button>
      </Group>
      <Group title="Relocate a service">
        <select aria-label="Service to relocate" className={sel} value={reloc.name} onChange={(e) => setReloc({ ...reloc, name: e.target.value })}>
          {rac.services.map((v) => (
            <option key={v.name}>{v.name}</option>
          ))}
        </select>
        <span className="text-[11px] text-slate-400">from orcl{service?.running[0] ?? '?'} to</span>
        <select aria-label="Target instance" className={sel} value={reloc.to} onChange={(e) => setReloc({ ...reloc, to: Number(e.target.value) as NodeId })}>
          {ids.map((i) => (
            <option key={i} value={i}>
              orcl{i}
            </option>
          ))}
        </select>
        <button type="button" className={btn} disabled={!service?.running.length} onClick={() => service && act({ type: 'relocateService', name: service.name, from: service.running[0], to: reloc.to })}>
          Relocate
        </button>
      </Group>

      <Group title="Workload">
        <Radio<Workload> label="Workload" value={rac.workload} onChange={(w) => act({ type: 'setWorkload', workload: w })} options={[['idle', 'Idle'], ['own', 'Each instance on its own data'], ['hot', 'Shared hot blocks (inserts)']]} />
      </Group>
      <label className="block text-[11px] text-slate-300">
        Inserts per second (whole cluster): <b className="text-white">{rac.txPerSec}</b>
        <input type="range" min={0} max={1000} step={50} value={rac.txPerSec} onChange={(e) => act({ type: 'setTxRate', perSec: Number(e.target.value) })} className="w-full" />
      </label>
      <Group title="Hot-block fixes">
        <select aria-label="Sequence cache" className={sel} value={rac.sequence.cache} onChange={(e) => act({ type: 'setSequence', cache: Number(e.target.value) })}>
          {[20, 100, 1000].map((c) => (
            <option key={c} value={c}>
              CACHE {c}
            </option>
          ))}
        </select>
        <Toggle checked={rac.sequence.order} onChange={(v) => act({ type: 'setSequence', order: v })} label="Sequence ORDER" />
        <Radio<IndexType> label="Index type" value={rac.indexType} onChange={(i) => act({ type: 'setIndexType', index: i })} options={[['normal', 'Normal B-tree'], ['reverse', 'Reverse key'], ['hash', 'Hash partitioned']]} />
        <Toggle checked={rac.affinity} onChange={(v) => act({ type: 'setAffinity', on: v })} label="Service-based partitioning" />
      </Group>

      <Group title="Cache Fusion by hand">
        <select aria-label="Requesting instance" className={sel} value={req.node} onChange={(e) => setReq({ ...req, node: Number(e.target.value) as NodeId })}>
          {ids.map((i) => (
            <option key={i} value={i}>
              orcl{i} needs
            </option>
          ))}
        </select>
        <select aria-label="Block" className={sel} value={req.block} onChange={(e) => setReq({ ...req, block: e.target.value })}>
          {rac.blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
        <Radio label="Mode" value={req.mode} onChange={(m) => setReq({ ...req, mode: m })} options={[['current', 'current'], ['cr', 'CR']]} />
        <button type="button" className={btn} onClick={() => act({ type: 'requestBlock', ...req })}>
          Request
        </button>
        <Toggle checked={grd} onChange={setRacGrd} label="GRD overlay" />
      </Group>
      {rac.lastTransfer && (
        <div className="text-[10.5px] text-slate-400">
          Last: {rac.lastTransfer.block} → orcl{rac.lastTransfer.requester}: <b className="text-sky-200">{rac.lastTransfer.event}</b> ({rac.lastTransfer.path.map((x) => `orcl${x}`).join(' → ')})
          {nodeById(rac, rac.lastTransfer.requester)?.state !== 'UP' ? ' · instance now down' : ''}
        </div>
      )}

      <RacConsole />
      <EventLog />
    </div>
  )
}

/** The live command line: srvctl, crsctl, olsnodes and GV$ queries. */
export function RacConsole() {
  const transcript = useExplorerStore((s) => s.racConsole)
  const [input, setInput] = useState('')
  const [history, setHistory] = useState<string[]>([])
  const [hi, setHi] = useState(-1)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight })
  }, [transcript])
  const run = (cmd: string) => {
    if (!cmd.trim()) return
    useExplorerStore.getState().racCommand(cmd)
    setHistory((h) => [...h, cmd])
    setHi(-1)
    setInput('')
  }
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Console</div>
        <div className="flex flex-wrap justify-end gap-1">
          {['srvctl status database -d orcl', 'crsctl stat res -t', 'olsnodes -n -s', 'SELECT inst_id, instance_name, status, thread# FROM gv$instance', 'help'].map((c) => (
            <button key={c} type="button" className="rounded border border-white/10 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300 hover:bg-white/10" onClick={() => run(c)}>
              {c.length > 28 ? `${c.slice(0, 26)}…` : c}
            </button>
          ))}
        </div>
      </div>
      <div ref={box} className="scroll-thin h-60 space-y-1 overflow-auto rounded-md border border-white/10 bg-black/70 p-1.5" aria-live="polite">
        {transcript.length === 0 && <div className="whitespace-pre p-1 font-mono text-[10.5px] text-slate-500">{'[oracle@node1 ~]$ (simulated)\nType help for the supported commands.'}</div>}
        {transcript.map((t, i) => (
          <ConsoleOutput key={i} prompt={promptFor(t.input)} command={t.input} result={t.result} />
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          run(input)
        }}
        className="flex items-center gap-1.5"
      >
        <span className="font-mono text-[11px] text-sky-300">$</span>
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
          placeholder="e.g. srvctl relocate service -d orcl -s OLTP -i orcl1 -t orcl2"
          aria-label="Cluster command"
          spellCheck={false}
          className="min-w-0 flex-1 rounded border border-white/10 bg-black/50 px-2 py-1 font-mono text-[11px] text-slate-100 outline-none focus:border-sky-400"
        />
        <button type="submit" className={btn}>
          Run
        </button>
      </form>
      <details className="text-[10.5px] text-slate-400">
        <summary className="cursor-pointer">Supported commands</summary>
        <pre className="mt-1 whitespace-pre-wrap font-mono text-[10px] text-slate-300">{RAC_HELP.join('\n')}</pre>
      </details>
    </div>
  )
}

function EventLog() {
  const events = useExplorerStore((s) => s.racSandbox.events)
  const color = { info: 'text-slate-300', warn: 'text-amber-200', error: 'text-red-300', ok: 'text-emerald-300' } as const
  return (
    <div className="space-y-1">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Event log (clusterware alert log style)</div>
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

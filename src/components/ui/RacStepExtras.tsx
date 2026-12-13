import { useMemo } from 'react'
import type { ConsoleResult } from '../../engine/caseTypes'
import { runRacCommand } from '../../simulation/racConsole'
import { createRacState, decideSurvivors, replayRac, upNodes, WAIT_MS, type RacFix, type RacState } from '../../simulation/racSimulator'
import type { RacStepSpec } from '../../types'
import { getRacWorld, useExplorerStore } from '../../store/useExplorerStore'

/** Extras on a RAC Learn step: command output and the summary cards. */
export function RacStepExtras({ spec }: { spec: RacStepSpec }) {
  const rac = useExplorerStore((s) => getRacWorld(s))
  return (
    <div className="space-y-3">
      {spec.clientsButton && <AddClients service={spec.clientsButton} />}
      {spec.card === 'tour' && <TourCard rac={rac} />}
      {spec.card === 'scan' && <ScanCard rac={rac} />}
      {spec.card === 'transfers' && <TransfersCard rac={rac} />}
      {spec.card === 'recovery' && <RecoveryCard rac={rac} />}
      {spec.card === 'splitbrain' && <SplitBrainCard />}
      {spec.card === 'hotfix' && <HotFixCard rac={rac} applied={!!spec.applyFix} />}
      {spec.cmd && <CommandOutput rac={rac} command={spec.cmd} />}
    </div>
  )
}

export function ConsoleOutput({ prompt, command, result }: { prompt: string; command: string; result: ConsoleResult }) {
  return (
    <pre className="scroll-thin max-h-64 overflow-auto rounded-md border border-white/10 bg-black/60 px-3 py-2 font-mono text-[10.5px] leading-relaxed text-slate-200">
      <span className="text-sky-300">
        {prompt}
        {command}
      </span>
      {'\n'}
      {result.text && <span className={result.error ? 'text-red-300' : ''}>{result.text.join('\n')}</span>}
      {result.columns && result.rows && (
        <>
          {formatTable(result.columns, result.rows)}
          {'\n'}
        </>
      )}
      {result.message && <span className={result.error ? 'text-red-300' : 'text-slate-400'}>{result.message}</span>}
    </pre>
  )
}

export function formatTable(columns: string[], rows: string[][]): string {
  const w = columns.map((c, i) => Math.max(c.length, ...rows.map((r) => (r[i] ?? '').length)))
  const line = (cells: string[]) => cells.map((c, i) => (c ?? '').padEnd(w[i])).join(' ')
  return [line(columns), w.map((n) => '-'.repeat(n)).join(' '), ...rows.map(line)].join('\n')
}

export const promptFor = (command: string) => (/^select\b/i.test(command.trim()) ? 'SQL> ' : '$ ')

function CommandOutput({ rac, command }: { rac: RacState; command: string }) {
  const result = useMemo(() => runRacCommand(rac, command).result, [rac, command])
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Output at this step (simulated)</div>
      <ConsoleOutput prompt={promptFor(command)} command={command} result={result} />
    </div>
  )
}

const th = 'border-b border-white/10 px-2 py-1 text-left font-semibold text-slate-300'
const td = 'border-b border-white/5 px-2 py-1 align-top text-slate-200'

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-white/10">
      <table className="w-full text-[11px]">
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} className={th}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j} className={td}>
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

function TourCard({ rac }: { rac: RacState }) {
  return (
    <Table
      head={['Instance', 'Node', 'Redo thread', 'Undo', 'Services']}
      rows={rac.nodes.map((n) => [n.instance, n.name, `thread ${n.id}`, `UNDOTBS${n.id}`, rac.services.filter((v) => v.running.includes(n.id)).map((v) => v.name).join(', ') || '—'])}
    />
  )
}

function AddClients({ service }: { service: string }) {
  const extra = useExplorerStore((s) => s.racExtraClients)
  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => useExplorerStore.getState().addRacClients(4)} className="rounded-md border border-sky-400/50 bg-sky-500/15 px-2.5 py-1 text-xs font-semibold text-sky-100 hover:bg-sky-500/30">
        + Add 4 {service} clients
      </button>
      {extra > 0 && <span className="text-[11px] text-slate-400">{extra} extra clients added</span>}
    </div>
  )
}

function ScanCard({ rac }: { rac: RacState }) {
  const last = rac.sessions.at(-1)
  return (
    <div className="space-y-2">
      {last?.route && (
        <div className="rounded-md border border-fuchsia-400/30 bg-fuchsia-500/[0.07] p-2.5 text-[11px] text-fuchsia-100">
          <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-wider text-fuchsia-300">Route of the last connection</div>
          {last.route}
        </div>
      )}
      <Table
        head={['Instance', 'Services running', 'Sessions (load)']}
        rows={rac.nodes.map((n) => [n.instance, rac.services.filter((v) => v.running.includes(n.id)).map((v) => v.name).join(', ') || '—', rac.sessions.filter((x) => x.node === n.id).length])}
      />
    </div>
  )
}

function TransfersCard({ rac }: { rac: RacState }) {
  const t = rac.lastTransfer
  return (
    <div className="space-y-2">
      {t && (
        <div className="rounded-md border border-sky-400/30 bg-sky-500/[0.07] p-2.5 text-[11px] text-sky-100">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">Last request</div>
          <b>{t.block}</b> for orcl{t.requester}: {t.type}
          <div className="text-slate-300">
            Path: {t.path.map((x) => `orcl${x}`).join(' → ')}
            {t.type.includes('disk') ? ' → data files' : ''} · wait event <b>{t.event}</b> (~{WAIT_MS[t.event]} ms, simplified)
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <div className="rounded-md border border-sky-400/40 bg-sky-500/[0.08] p-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">Over the interconnect</div>
          <div className="text-lg font-bold text-white">{Math.round(rac.stats.icBlocks)}</div>
          <div className="text-[10.5px] text-slate-300">blocks shipped by LMS (no disk I/O)</div>
        </div>
        <div className="rounded-md border border-emerald-400/40 bg-emerald-500/[0.08] p-2.5">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">From disk</div>
          <div className="text-lg font-bold text-white">{Math.round(rac.stats.diskReads)}</div>
          <div className="text-[10.5px] text-slate-300">blocks no instance had cached</div>
        </div>
      </div>
      <Table
        head={['Block', 'Master (GRD)', 'Current version', 'CR copies']}
        rows={rac.blocks.map((b) => [b.label, `orcl${b.master}`, b.current ? `orcl${b.current}` : 'disk only', b.cr.map((x) => `orcl${x}`).join(', ') || '—'])}
      />
    </div>
  )
}

const PHASES = ['remaster', 'roll forward', 'roll back', 'done'] as const
function RecoveryCard({ rac }: { rac: RacState }) {
  const r = rac.recovery
  if (!r) return null
  const at = PHASES.indexOf(r.phase)
  const labels = ['GRD reconfiguration (brownout, remastering)', `Roll forward: read redo thread ${r.thread}`, `Roll back with ${r.undo}`, 'Recovery complete']
  return (
    <div className="rounded-md border border-amber-400/30 bg-amber-500/[0.06] p-2.5 text-[11px]">
      <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
        Instance recovery of orcl{r.failed} by SMON of orcl{r.by}
      </div>
      <ol className="space-y-0.5">
        {labels.map((l, i) => (
          <li key={l} className={i < at || r.phase === 'done' ? 'text-emerald-300' : i === at ? 'font-semibold text-amber-200' : 'text-slate-500'}>
            {i < at || r.phase === 'done' ? '✓' : i === at ? '▶' : '○'} {l}
          </li>
        ))}
      </ol>
      <div className="mt-1 text-slate-400">Surviving instances still open: {upNodes(rac).map((n) => n.instance).join(', ')}. Timings simplified.</div>
    </div>
  )
}

function SplitBrainCard() {
  const cases: [string, number[][]][] = [
    ['2 nodes, interconnect cut', [[1], [2]]],
    ['3 nodes, node1 isolated', [[1], [2, 3]]],
    ['3 nodes, node3 isolated', [[1, 2], [3]]],
    ['4 nodes, split 2 + 2', [[1, 2], [3, 4]]],
  ]
  return (
    <div>
      <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Who survives a split (voting disks)</div>
      <Table
        head={['Situation', 'Sub-clusters', 'Survivors']}
        rows={cases.map(([label, groups]) => [label, groups.map((g) => `{${g.join(',')}}`).join(' vs '), `{${decideSurvivors(groups as (1 | 2 | 3)[][]).join(',')}}`])}
      />
      <div className="mt-1 text-[10.5px] text-slate-400">Rule: the largest sub-cluster survives; on a tie, the sub-cluster with the lowest node number.</div>
    </div>
  )
}

const FIX_LABEL: Record<RacFix, string> = {
  sequence: 'Sequence CACHE 1000 NOORDER',
  reverse: 'Reverse key index',
  hash: 'Hash-partitioned index',
  service: 'Service-based partitioning',
}

function HotFixCard({ rac, applied }: { rac: RacState; applied: boolean }) {
  const fix = useExplorerStore((s) => s.racFix)
  const before = useMemo(() => replayRac(createRacState({ nodes: 2, txPerSec: 400 }), [{ type: 'setWorkload', workload: 'hot' }, { type: 'tick', seconds: 10 }]).rates, [])
  const fixed = rac.sequence.order === false || rac.indexType !== 'normal' || rac.affinity
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Hot block fix">
        {(Object.keys(FIX_LABEL) as RacFix[]).map((f) => (
          <button
            key={f}
            type="button"
            role="radio"
            aria-checked={fix === f}
            onClick={() => useExplorerStore.getState().setRacFix(f)}
            className={`rounded-md border px-2 py-1 text-[11px] ${fix === f ? 'border-emerald-400 bg-emerald-500/25 text-emerald-100' : 'border-white/15 text-slate-300 hover:bg-white/10'}`}
          >
            {FIX_LABEL[f]}
          </button>
        ))}
      </div>
      {!applied && !fixed && <div className="text-[10.5px] text-slate-400">The chosen fix is applied at step "Apply a fix".</div>}
      <Table
        head={['', 'Without fix', fixed ? `With ${FIX_LABEL[fix]}` : 'Now']}
        rows={[
          ['Interconnect blocks/s', Math.round(before.icBlocks), Math.round(rac.rates.icBlocks)],
          ['gc buffer busy waits/s', Math.round(before.busy), Math.round(rac.rates.busy)],
          ['Inserts/s', Math.round(before.inserts), Math.round(rac.rates.inserts)],
        ]}
      />
      <div className="text-[10.5px] text-slate-400">
        Sequence {rac.sequence.order ? 'ORDER' : 'NOORDER'} CACHE {rac.sequence.cache} · index {rac.indexType} · {rac.affinity ? 'app on one instance' : 'app on all instances'} (simplified model)
      </div>
    </div>
  )
}

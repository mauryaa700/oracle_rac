import { useState } from 'react'
import { Link } from 'react-router'
import { RankBadge } from '../components/ui/RankBadge'
import { cases } from '../data/cases'
import type { Case } from '../engine/caseTypes'
import { dbaRank } from '../engine/scoring'
import { LEARN_MODULES, moduleProgress, useCaseProgress, useCaseStatus } from '../store/progressStore'
import { useProgressStore } from '../store/useProgressStore'

const DIFF: Record<Case['difficulty'], string> = {
  Beginner: 'border-emerald-400/40 text-emerald-200',
  Intermediate: 'border-amber-400/40 text-amber-200',
  Advanced: 'border-red-400/40 text-red-200',
}

/** Case library: one card per case, plus the overall DBA rank. */
type Filter = 'all' | 'dataguard' | 'rac' | 'core'
const FILTERS: [Filter, string][] = [
  ['all', 'All cases'],
  ['core', 'Database internals'],
  ['dataguard', 'Data Guard'],
  ['rac', 'RAC'],
]
const HA_MODULES = ['dataguard', 'rac']

export function TroubleshootLibrary({ only, basePath = '/troubleshoot', embedded = false }: { only?: 'dataguard' | 'rac'; basePath?: string; embedded?: boolean } = {}) {
  const [filter, setFilter] = useState<Filter>(only ?? 'all')
  const shown = cases.filter((c) => (filter === 'all' ? true : filter === 'core' ? !HA_MODULES.includes(c.relatedModule) : c.relatedModule === filter))
  const records = useCaseProgress((s) => s.cases)
  const unlockAll = useCaseProgress((s) => s.unlockAll)
  const setUnlockAll = useCaseProgress((s) => s.setUnlockAll)
  const rank = dbaRank(
    cases.filter((c) => records[c.id]).map((c) => records[c.id].best),
    cases.length,
  )
  return (
    <div className="scroll-thin flex-1 overflow-y-auto">
      <div className="mx-auto max-w-6xl p-4 md:p-8">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-bold text-white">{only === 'rac' ? 'RAC cases' : only ? 'Data Guard cases' : 'Troubleshoot'}</h1>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-300">
              Real-looking incidents. Read the ticket, inspect the database, query the V$ views, collect evidence, then diagnose. Nothing is highlighted for
              you: find the problem the way a DBA does. Each case unlocks when you finish its Learn module.
            </p>
          </div>
          <div className="rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3 text-right">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Your DBA rank</div>
            <div className="mt-1">{rank.badge ? <RankBadge badge={rank.badge} size="lg" /> : <span className="text-sm text-slate-300">Solve a case to get ranked</span>}</div>
            <div className="mt-1 text-xs text-slate-400">
              {rank.solved} of {rank.totalCases} cases solved{rank.solved ? ` · average best score ${rank.average}` : ''}
            </div>
          </div>
        </div>

        {!only && (
          <div className="mt-5 flex flex-wrap gap-1.5" role="radiogroup" aria-label="Filter cases">
            {FILTERS.map(([f, label]) => (
              <button
                key={f}
                type="button"
                role="radio"
                aria-checked={filter === f}
                onClick={() => setFilter(f)}
                className={`rounded-full border px-3 py-1 text-xs ${filter === f ? 'border-sky-400 bg-sky-500/25 text-sky-100' : 'border-white/15 text-slate-300 hover:bg-white/10'}`}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div className={`${only ? 'mt-6' : 'mt-4'} grid gap-4 sm:grid-cols-2 lg:grid-cols-3`}>
          {shown.map((c) => (
            <CaseCard key={c.id} c={c} basePath={c.relatedModule === only && embedded ? basePath : '/troubleshoot'} />
          ))}
        </div>

        <label className="mt-6 flex items-center gap-2 text-xs text-slate-400">
          <input type="checkbox" className="accent-sky-400" checked={unlockAll} onChange={(e) => setUnlockAll(e.target.checked)} />
          Practice mode: open every case without finishing the Learn modules first
        </label>
      </div>
    </div>
  )
}

function CaseCard({ c, basePath }: { c: Case; basePath: string }) {
  const status = useCaseStatus(c.id, c.relatedModule)
  const rec = useCaseProgress((s) => s.cases[c.id])
  const completed = useProgressStore((s) => s.completed)
  const mod = LEARN_MODULES[c.relatedModule]
  const prog = moduleProgress(c.relatedModule, completed)
  const locked = status === 'Locked'
  const body = (
    <>
      <div className="flex items-center gap-2 text-[11px]">
        <span className={`rounded border px-1.5 py-px ${DIFF[c.difficulty]}`}>{c.difficulty}</span>
        <span className="text-slate-400">{mod.title}</span>
        <span
          className={`ml-auto rounded-full px-2 py-px font-semibold ${
            status === 'Completed' ? 'bg-emerald-400/20 text-emerald-200' : status === 'New' ? 'bg-sky-400/20 text-sky-200' : 'bg-white/10 text-slate-400'
          }`}
        >
          {locked ? '🔒 Locked' : status}
        </span>
      </div>
      <h2 className="mt-2 text-base font-semibold text-white">{c.title}</h2>
      <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-400">
        {c.symptom.time}, {c.symptom.reporter}: “{c.symptom.message}”
      </p>
      <div className="mt-3 flex items-center gap-2 text-xs">
        {rec ? (
          <>
            <span className="text-slate-300">
              Best <b className="tabular-nums text-white">{rec.best}</b>/100
            </span>
            <RankBadge badge={rec.badge} />
            <span className="ml-auto text-slate-500">
              {rec.attempts} attempt{rec.attempts === 1 ? '' : 's'}
            </span>
          </>
        ) : locked ? (
          <span className="text-slate-400">
            Finish “{mod.title}” in Learn ({prog.done}/{prog.total} scenarios)
          </span>
        ) : (
          <span className="text-sky-300">Open the case →</span>
        )}
      </div>
    </>
  )
  const cls = 'block rounded-lg border p-4 transition'
  return locked ? (
    <div className={`${cls} border-white/10 bg-white/[0.02] opacity-70`} aria-disabled="true">
      {body}
    </div>
  ) : (
    <Link to={`${basePath}/${c.id}`} className={`${cls} border-white/15 bg-white/[0.04] hover:border-sky-400/50 hover:bg-sky-500/[0.06]`}>
      {body}
    </Link>
  )
}

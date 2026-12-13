import { useState, type ReactNode } from 'react'
import { useCaseStore } from '../../engine/caseEngine'
import type { Option } from '../../engine/caseTypes'
import type { DiagnosisAnswers } from '../../engine/scoring'

/** Root cause, evidence (from pinned clues) and the fix: immediate action + long-term prevention. */
export function DiagnosisForm({ onSubmit }: { onSubmit: (a: DiagnosisAnswers) => void }) {
  const caseDef = useCaseStore((s) => s.caseDef)!
  const run = useCaseStore((s) => s.run)!
  const setPhase = useCaseStore((s) => s.setPhase)
  const [a, setA] = useState<DiagnosisAnswers>({ diagnosisId: null, evidence: [...run.pinned], fixId: null, preventionId: null })
  const byId = Object.fromEntries(caseDef.clues.map((c) => [c.id, c]))
  const pool = run.pinned.length > 0 ? run.pinned : run.collected.map((c) => c.id)
  const ready = a.diagnosisId && a.fixId && a.preventionId

  return (
    <div role="dialog" aria-label="Diagnosis" className="absolute inset-0 z-50 overflow-y-auto bg-[#05070f]/92 p-4 backdrop-blur md:p-8">
      <div className="mx-auto max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-xl font-bold text-white">Your diagnosis</h2>
          <span className="text-xs text-slate-400">
            {run.steps} investigation step{run.steps === 1 ? '' : 's'} · {run.hintsUsed} hint{run.hintsUsed === 1 ? '' : 's'} · {run.pauses} pause{run.pauses === 1 ? '' : 's'}
          </span>
          <button type="button" onClick={() => setPhase('investigate')} className="ml-auto rounded-md border border-white/15 px-3 py-1 text-xs text-slate-200 hover:bg-white/10">
            ← Keep investigating
          </button>
        </div>

        <Part n="a" title="Root cause" sub="What is really going on?">
          <Choices name="diagnosis" options={caseDef.diagnosisOptions} value={a.diagnosisId} onChange={(v) => setA({ ...a, diagnosisId: v })} />
        </Part>

        <Part n="b" title="Evidence" sub={run.pinned.length > 0 ? 'Which of your pinned clues prove it?' : 'You pinned nothing, so here is every clue you collected. Which ones prove it?'}>
          {pool.length === 0 ? (
            <p className="text-sm text-slate-400">You have no clues yet. Go back and investigate: evidence is worth 20 points.</p>
          ) : (
            <div className="space-y-1.5">
              {pool.map((id) => (
                <label key={id} className="flex cursor-pointer items-start gap-2 rounded-md border border-white/10 bg-white/[0.03] p-2 text-sm text-slate-200 hover:bg-white/[0.06]">
                  <input
                    type="checkbox"
                    className="mt-1 accent-sky-400"
                    checked={a.evidence.includes(id)}
                    onChange={(e) => setA({ ...a, evidence: e.target.checked ? [...a.evidence, id] : a.evidence.filter((x) => x !== id) })}
                  />
                  {byId[id]?.text ?? id}
                </label>
              ))}
            </div>
          )}
        </Part>

        <Part n="c" title="The fix" sub="What do you do right now, and what stops it from happening again?">
          <h4 className="mb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">Immediate action</h4>
          <Choices name="fix" options={caseDef.fixOptions} value={a.fixId} onChange={(v) => setA({ ...a, fixId: v })} />
          <h4 className="mb-1 mt-4 text-xs font-semibold uppercase tracking-wider text-slate-400">Long-term prevention</h4>
          <Choices name="prevention" options={caseDef.preventionOptions} value={a.preventionId} onChange={(v) => setA({ ...a, preventionId: v })} />
        </Part>

        <div className="flex items-center justify-end gap-3 pb-6">
          {!ready && <span className="text-xs text-slate-400">Choose a root cause, an immediate action and a prevention.</span>}
          <button
            type="button"
            disabled={!ready}
            onClick={() => onSubmit(a)}
            className="rounded-lg bg-sky-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Submit diagnosis
          </button>
        </div>
      </div>
    </div>
  )
}

function Part({ n, title, sub, children }: { n: string; title: string; sub: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-white/10 bg-[#0a1024]/90 p-4">
      <h3 className="text-sm font-semibold text-white">
        <span className="mr-2 rounded bg-sky-500/20 px-1.5 py-0.5 text-xs text-sky-200">{n})</span>
        {title}
      </h3>
      <p className="mb-3 mt-0.5 text-xs text-slate-400">{sub}</p>
      {children}
    </section>
  )
}

function Choices({ name, options, value, onChange }: { name: string; options: Option[]; value: string | null; onChange: (id: string) => void }) {
  return (
    <div className="space-y-1.5" role="radiogroup">
      {options.map((o) => (
        <label
          key={o.id}
          className={`flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm transition ${
            value === o.id ? 'border-sky-400/60 bg-sky-500/15 text-white' : 'border-white/10 bg-white/[0.03] text-slate-200 hover:bg-white/[0.06]'
          }`}
        >
          <input type="radio" name={name} className="mt-1 accent-sky-400" checked={value === o.id} onChange={() => onChange(o.id)} />
          {o.text}
        </label>
      ))}
    </div>
  )
}

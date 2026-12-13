import { useNavigate } from 'react-router'
import { cases } from '../../data/cases'
import { useCaseStore } from '../../engine/caseEngine'
import { POINTS } from '../../engine/scoring'
import { getActiveSteps, getCurrentStep, useExplorerStore } from '../../store/useExplorerStore'
import { useCaseProgress } from '../../store/progressStore'
import { NextIcon, PauseIcon, PlayIcon, PrevIcon } from './icons'
import { RankBadge } from './RankBadge'

/** Score breakdown, "What really happened" replay, the SQL a DBA would run, retry / next. */
export function ResultsPage({ onRetry }: { onRetry: () => void }) {
  const caseDef = useCaseStore((s) => s.caseDef)!
  const result = useCaseStore((s) => s.result)!
  const answers = useCaseStore((s) => s.answers)!
  const rec = useCaseProgress((s) => s.cases[caseDef.id])
  const navigate = useNavigate()
  const idx = cases.findIndex((c) => c.id === caseDef.id)
  const next = cases[(idx + 1) % cases.length]
  const opt = (list: { id: string; text: string }[], id: string | null) => list.find((o) => o.id === id)?.text ?? '(none)'

  const lines: [string, number, number, string][] = [
    ['Root cause', result.rootCause, POINTS.rootCause, answers.diagnosisId === caseDef.correctDiagnosisId ? 'correct' : `correct answer: ${opt(caseDef.diagnosisOptions, caseDef.correctDiagnosisId)}`],
    ['Key evidence', result.evidence, POINTS.evidence, `${result.keyFound} of ${result.keyTotal} key clues${result.redHerringsPicked ? `, ${result.redHerringsPicked} red herring${result.redHerringsPicked > 1 ? 's' : ''} picked (-${POINTS.redHerring} each)` : ''}`],
    ['Immediate fix', result.fix, POINTS.fix, result.fix ? 'correct' : `correct answer: ${opt(caseDef.fixOptions, caseDef.correctFixId)}`],
    ['Long-term prevention', result.prevention, POINTS.prevention, result.prevention ? 'correct' : `correct answer: ${opt(caseDef.preventionOptions, caseDef.correctPreventionId)}`],
    ['Efficiency bonus', result.efficiency, POINTS.efficiency, `par is ${caseDef.parSteps} steps`],
  ]

  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-sky-400/30 bg-sky-500/[0.06] p-4 text-center">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">Case closed</div>
        <div className="mt-1 text-5xl font-bold tabular-nums text-white">
          {result.total}
          <span className="text-xl text-slate-400">/100</span>
        </div>
        <div className="mt-2">
          <RankBadge badge={result.badge} size="lg" />
        </div>
        {rec && (
          <p className="mt-2 text-xs text-slate-400">
            Best {rec.best} · {rec.attempts} attempt{rec.attempts === 1 ? '' : 's'}
          </p>
        )}
      </section>

      <section aria-label="Score breakdown">
        <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Score breakdown</h3>
        <table className="w-full text-xs">
          <tbody>
            {lines.map(([label, got, max, note]) => (
              <tr key={label} className="border-b border-white/5 align-top">
                <td className="py-1.5 pr-2 text-slate-200">
                  {label}
                  <div className="text-[11px] text-slate-500">{note}</div>
                </td>
                <td className={`py-1.5 text-right tabular-nums ${got === max ? 'text-emerald-300' : got > 0 ? 'text-amber-200' : 'text-red-300'}`}>
                  {got}/{max}
                </td>
              </tr>
            ))}
            {result.hintPenalty > 0 && (
              <tr className="border-b border-white/5">
                <td className="py-1.5 text-slate-200">Hints</td>
                <td className="py-1.5 text-right tabular-nums text-red-300">-{result.hintPenalty}</td>
              </tr>
            )}
            {result.pausePenalty > 0 && (
              <tr className="border-b border-white/5">
                <td className="py-1.5 text-slate-200">Pause time</td>
                <td className="py-1.5 text-right tabular-nums text-red-300">-{result.pausePenalty}</td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <ReplayCard />

      <section>
        <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">What really happened</h3>
        <p className="text-sm leading-relaxed text-slate-300">{caseDef.explanation}</p>
      </section>

      <section>
        <h3 className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">The SQL a DBA would run</h3>
        <div className="space-y-1.5">
          {caseDef.dbaSql.map((sql) => (
            <pre key={sql} className="overflow-x-auto rounded-md border border-white/10 bg-black/50 px-3 py-2 font-mono text-[11px] leading-relaxed text-sky-200">
              {sql}
            </pre>
          ))}
        </div>
      </section>

      <div className="flex flex-wrap gap-2 pb-4">
        <button type="button" onClick={onRetry} className="rounded-lg border border-white/20 px-4 py-2 text-sm text-slate-100 hover:bg-white/10">
          Retry case
        </button>
        <button type="button" onClick={() => navigate(`/troubleshoot/${next.id}`)} className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-semibold text-slate-950 hover:bg-sky-400">
          Next case: {next.title}
        </button>
        <button type="button" onClick={() => navigate('/troubleshoot')} className="rounded-lg px-3 py-2 text-sm text-slate-300 hover:text-white">
          All cases
        </button>
      </div>
    </div>
  )
}

/** Step-by-step replay of the case through the normal scenario engine (highlights, packets, explanations on). */
function ReplayCard() {
  const step = useExplorerStore((s) => getCurrentStep(s))
  const index = useExplorerStore((s) => s.stepIndex)
  const total = useExplorerStore((s) => getActiveSteps(s).length)
  const isPlaying = useExplorerStore((s) => s.isPlaying)
  const { play, pause, prev, next, goToStep } = useExplorerStore.getState()
  const btn = 'flex h-7 items-center gap-1 rounded-md border border-white/10 bg-white/5 px-2 text-xs text-slate-200 hover:bg-white/15 disabled:opacity-40'
  return (
    <section aria-label="Replay" className="rounded-lg border border-emerald-400/30 bg-emerald-400/[0.05] p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300">Replay: what really happened</h3>
        <span className="ml-auto text-[11px] text-slate-400">{index < 0 ? `${total} steps` : `Step ${index + 1} of ${total}`}</span>
      </div>
      <div className="mb-2 flex gap-1.5">
        <button type="button" className={btn} onClick={prev} disabled={index <= 0}>
          <PrevIcon /> Prev
        </button>
        {isPlaying ? (
          <button type="button" className={btn} onClick={pause}>
            <PauseIcon /> Pause
          </button>
        ) : (
          <button type="button" className={btn} onClick={play}>
            <PlayIcon /> Play
          </button>
        )}
        <button type="button" className={btn} onClick={() => (index < 0 ? goToStep(0) : next())} disabled={index >= total - 1}>
          Next <NextIcon />
        </button>
      </div>
      {step ? (
        <div>
          <h4 className="text-sm font-semibold text-white">{step.title}</h4>
          <p className="mt-1 text-xs leading-relaxed text-slate-300">{step.explanation}</p>
          {step.waitEvent && <p className="mt-1.5 font-mono text-[11px] text-amber-200">Wait event: {step.waitEvent}</p>}
          {step.whyItMatters && <p className="mt-1.5 text-xs text-emerald-100/90">Why this matters: {step.whyItMatters}</p>}
        </div>
      ) : (
        <p className="text-xs text-slate-400">Press Play to watch the case as an animated scenario.</p>
      )}
    </section>
  )
}

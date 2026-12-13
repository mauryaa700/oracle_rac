import type { Case } from '../../engine/caseTypes'

/** The incoming ticket: who reported it, what they see, when, and any error text. */
export function SymptomCard({ caseDef }: { caseDef: Case }) {
  const { symptom } = caseDef
  return (
    <section aria-label="Symptom" className="relative min-w-0 flex-1 overflow-hidden rounded-lg border border-amber-300/30 bg-[#1b1708]/80 px-4 py-2.5 pl-6">
      <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1.5 bg-[repeating-linear-gradient(180deg,#fbbf24_0_6px,transparent_6px_10px)]" />
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[11px] uppercase tracking-wider text-amber-300">
        <span className="font-semibold">Ticket</span>
        <span>{symptom.time}</span>
        <span className="normal-case tracking-normal text-amber-100/80">from {symptom.reporter}</span>
        <span className="ml-auto rounded border border-amber-300/30 px-1.5 py-px text-[10px] text-amber-200">{caseDef.difficulty}</span>
      </div>
      <p className="mt-1 text-sm leading-snug text-amber-50">“{symptom.message}”</p>
      {symptom.errorText && <p className="mt-1 font-mono text-xs text-red-300">{symptom.errorText}</p>}
    </section>
  )
}

import { useCaseStore } from '../../engine/caseEngine'

/** Clues collected so far. Pin the ones that prove your diagnosis: the diagnosis screen offers pinned clues as evidence. */
export function EvidenceNotebook() {
  const caseDef = useCaseStore((s) => s.caseDef)
  const run = useCaseStore((s) => s.run)
  const lastAdded = useCaseStore((s) => s.lastAdded)
  const pin = useCaseStore((s) => s.pin)
  if (!caseDef || !run) return null
  const byId = Object.fromEntries(caseDef.clues.map((c) => [c.id, c]))
  return (
    <section aria-label="Evidence notebook" className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between px-3 pb-1.5 pt-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">Evidence notebook</h3>
        <span className="text-[11px] text-slate-500">
          {run.collected.length} clue{run.collected.length === 1 ? '' : 's'} · {run.pinned.length} pinned
        </span>
      </div>
      <div className="scroll-thin min-h-0 flex-1 space-y-1.5 overflow-y-auto px-3 pb-3">
        {run.collected.length === 0 ? (
          <p className="rounded-md border border-dashed border-white/15 p-3 text-xs leading-relaxed text-slate-400">
            Nothing yet. Click a part of the database to inspect it, or run a query in the DBA Console. Every inspection and every query counts as one
            investigation step.
          </p>
        ) : (
          [...run.collected].reverse().map((c) => {
            const clue = byId[c.id]
            const pinned = run.pinned.includes(c.id)
            const fresh = lastAdded.includes(c.id)
            return (
              <div
                key={c.id}
                className={`group flex gap-2 rounded-md border p-2 text-xs leading-snug transition ${
                  pinned ? 'border-amber-300/50 bg-amber-300/[0.08]' : 'border-white/10 bg-white/[0.03]'
                } ${fresh ? 'ring-1 ring-sky-400/60' : ''}`}
              >
                <button
                  type="button"
                  onClick={() => pin(c.id)}
                  aria-pressed={pinned}
                  aria-label={pinned ? 'Unpin this clue' : 'Pin this clue as important'}
                  title={pinned ? 'Unpin' : 'Pin as important'}
                  className={`mt-px h-6 w-6 shrink-0 rounded text-sm leading-none transition ${pinned ? 'bg-amber-300/25 text-amber-200' : 'text-slate-500 hover:bg-white/10 hover:text-slate-200'}`}
                >
                  📌
                </button>
                <div className="min-w-0">
                  <p className="text-slate-100">{clue?.text ?? c.id}</p>
                  <p className="mt-0.5 text-[10px] text-slate-500">{c.source}</p>
                </div>
              </div>
            )
          })
        )}
      </div>
    </section>
  )
}

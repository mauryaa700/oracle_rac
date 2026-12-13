import { useEffect } from 'react'
import { useCaseStore } from '../../engine/caseEngine'

/** What a DBA would see for the clicked component only. Each inspection = one investigation step. */
export function InspectPopup() {
  const info = useCaseStore((s) => s.inspect)
  const lastAdded = useCaseStore((s) => s.lastAdded)
  const caseDef = useCaseStore((s) => s.caseDef)
  const close = useCaseStore((s) => s.closeInspect)
  useEffect(() => {
    if (!info) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [info, close])
  if (!info || !caseDef) return null
  const newClues = caseDef.clues.filter((c) => lastAdded.includes(c.id))
  return (
    <div
      role="dialog"
      aria-label={`Inspect: ${info.title}`}
      className="absolute left-3 top-3 z-50 w-[min(460px,calc(100%-1.5rem))] rounded-lg border border-sky-400/40 bg-[#0a1024]/95 shadow-2xl backdrop-blur"
    >
      <div className="flex items-start justify-between gap-2 border-b border-white/10 px-3 py-2">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-wider text-sky-300">Inspect</div>
          <h3 className="text-sm font-semibold text-white">{info.title}</h3>
          {info.subtitle && <p className="text-xs text-slate-400">{info.subtitle}</p>}
        </div>
        <button type="button" onClick={close} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white" aria-label="Close inspect popup">
          ✕
        </button>
      </div>
      <div className="max-h-[42vh] overflow-y-auto px-3 py-2">
        {info.rows.length > 0 && (
          <table className="w-full font-mono text-[11px]">
            <tbody>
              {info.rows.map(([k, v]) => (
                <tr key={k} className="border-b border-white/5 last:border-0">
                  <td className="py-1 pr-3 align-top text-slate-400">{k}</td>
                  <td className="py-1 text-slate-100">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {info.lines && (
          <pre className="mt-1.5 overflow-x-auto whitespace-pre rounded bg-black/40 p-2 font-mono text-[10.5px] leading-relaxed text-slate-200">{info.lines.join('\n')}</pre>
        )}
      </div>
      <div className="border-t border-white/10 px-3 py-1.5 text-[11px]">
        {newClues.length > 0 ? (
          <span className="text-sky-200">+ {newClues.length} clue{newClues.length === 1 ? '' : 's'} added to your notebook</span>
        ) : (
          <span className="text-slate-500">No new clue here.</span>
        )}
      </div>
    </div>
  )
}

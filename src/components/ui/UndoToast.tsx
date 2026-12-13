import { getWorldState, useExplorerStore } from '../../store/useExplorerStore'

/** Error toast over the diagram (ORA-01555 in the Undo Lab scenario). */
export function UndoToast() {
  const error = useExplorerStore((s) => getWorldState(s).undo?.error ?? null)
  if (!error) return null
  return (
    <div role="alert" className="pointer-events-none absolute right-3 top-16 z-50 w-[min(92%,460px)] animate-[oae-flash_0.6s_ease-out_2]">
      <div className="rounded-lg border border-red-400 bg-red-950/95 px-4 py-3 shadow-[0_0_30px_rgba(239,68,68,0.55)]">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-red-300">Session A · query failed</div>
        <div className="mt-0.5 break-words font-mono text-[12.5px] font-semibold text-red-100">{error}</div>
      </div>
    </div>
  )
}

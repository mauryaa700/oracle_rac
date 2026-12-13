import { Html } from '@react-three/drei'
import { componentById } from '../../data/components'
import { scenarioById } from '../../data/scenarios'
import { getWorldState, useExplorerStore } from '../../store/useExplorerStore'
import type { UndoWorldState, Vec3 } from '../../types'
import { addVec } from '../../utils/vec'
import { ITLPointer } from './ITLPointer'
import { dataBlockPosition } from './undo/undoLayout'

/**
 * Extra 3D overlays of the read consistency & undo module: the EMP 7839 data block card
 * (row value + ITL entry), the ITL pointer to undo, and the session badges.
 * Only mounted while a module 'undo' scenario is selected.
 */
export function UndoModuleLayer() {
  const isUndo = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'undo')
  const undo = useExplorerStore((s) => getWorldState(s).undo)
  const dimBlock = useExplorerStore((s) => s.activeIds !== null && !s.activeIds.includes('bufferCache'))
  if (!isUndo || !undo) return null
  return (
    <>
      <DataBlockCard undo={undo} dim={dimBlock} />
      <ITLPointer />
      <SessionBadges undo={undo} />
    </>
  )
}

function DataBlockCard({ undo, dim }: { undo: UndoWorldState; dim: boolean }) {
  const pos = addVec(dataBlockPosition(), [-1.55, 0.95, 0.2])
  const itlText =
    undo.itl === 'none'
      ? '— (no transaction)'
      : undo.itl === 'active'
        ? 'txn B · ACTIVE → undo'
        : `txn B · committed SCN ${undo.blockScn} → undo`
  const changed = undo.dataSal !== 5000
  return (
    <Html position={pos} center zIndexRange={[24, 0]} style={{ pointerEvents: 'none' }}>
      <div
        className={`oae-label w-48 rounded-md border bg-[#0a1024]/90 px-2 py-1.5 text-[10px] leading-snug text-slate-200 shadow-lg ${
          undo.warning ? 'border-amber-400 shadow-[0_0_16px_rgba(251,191,36,0.55)]' : changed ? 'border-red-400/70' : 'border-sky-400/50'
        }`}
        style={{ opacity: dim && !undo.warning ? 0.4 : 1, transition: 'opacity 400ms' }}
      >
        <div className="mb-0.5 font-semibold text-slate-100">EMP data block · current version</div>
        <div className="rounded bg-white/5 px-1 font-mono text-[9px] text-slate-300">
          header ITL: <span className={undo.itl === 'active' ? 'text-orange-300' : undo.itl === 'none' ? 'text-slate-500' : 'text-yellow-200'}>{itlText}</span>
        </div>
        <div className="mt-0.5 font-mono">
          7839 KING SAL = <b className={changed ? 'text-red-300' : 'text-emerald-300'}>{undo.dataSal}</b>
        </div>
        {undo.warning && (
          <div className="mt-1 rounded bg-amber-400/20 px-1 font-semibold text-amber-200">
            ⚠ changed at SCN {undo.blockScn} &gt; query SCN {undo.snapshotScn}
          </div>
        )}
      </div>
    </Html>
  )
}

function SessionBadges({ undo }: { undo: UndoWorldState }) {
  const a: Vec3 = addVec(componentById.sessionA.position, [0, 2.05, 0])
  const b: Vec3 = addVec(componentById.sessionB.position, [0, 2.05, 0])
  const failed = undo.aSees === 'ORA-01555'
  return (
    <>
      <Html position={a} center zIndexRange={[24, 0]} style={{ pointerEvents: 'none' }}>
        <div className="oae-label flex w-40 flex-col items-center gap-1">
          {undo.snapshotScn !== null && (
            <div className="whitespace-nowrap rounded-full border border-sky-300 bg-sky-500/25 px-2 py-0.5 text-[10px] font-bold text-sky-100 shadow-[0_0_12px_rgba(96,165,250,0.6)]">
              📸 snapshot SCN {undo.snapshotScn}
            </div>
          )}
          {undo.snapshotScn !== null && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
              <div
                className={`h-full rounded-full transition-all duration-700 ${failed ? 'bg-red-500' : 'bg-sky-400'}`}
                style={{ width: `${Math.round(undo.aProgress * 100)}%` }}
              />
            </div>
          )}
          {undo.aSees !== '?' && (
            <div className={`whitespace-nowrap rounded px-1.5 py-px text-[10px] font-bold ${failed ? 'bg-red-600 text-white' : 'bg-emerald-400 text-slate-950'}`}>
              {failed ? '✗ ORA-01555' : `7839 seen as ${undo.aSees} ✓`}
            </div>
          )}
        </div>
      </Html>
      {undo.bTxn !== 'none' && (
        <Html position={b} center zIndexRange={[24, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className={`oae-label whitespace-nowrap rounded-full border px-2 py-0.5 text-[10px] font-bold ${
              undo.bTxn === 'active' ? 'border-orange-300 bg-orange-500/25 text-orange-100' : 'border-yellow-300 bg-yellow-400/20 text-yellow-100'
            }`}
          >
            {undo.bTxn === 'active' ? '✎ txn open · row 7839 locked' : '✓ committed SCN 1005'}
          </div>
        </Html>
      )}
    </>
  )
}

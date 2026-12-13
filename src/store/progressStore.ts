import { create } from 'zustand'
import type { LearnModuleId } from '../engine/caseTypes'
import type { Badge } from '../engine/scoring'
import { useProgressStore } from './useProgressStore'

/**
 * Troubleshooting progress (best score, attempts and badge per case) and Learn
 * module completion. Saved in localStorage; every access is wrapped in try/catch
 * so private mode or a sandboxed frame just means nothing is remembered.
 */

/** Learn modules and the scenarios that complete them (scenario completion comes from useProgressStore). */
export const LEARN_MODULES: Record<LearnModuleId, { title: string; scenarios: string[] }> = {
  locks: { title: 'Locks & Deadlocks', scenarios: ['row-locks', 'blocking', 'deadlock', 'nowait'] },
  undo: { title: 'Read Consistency & Undo', scenarios: ['read-consistency', 'snapshot-too-old'] },
  commit: { title: 'Commit & Redo', scenarios: ['update-dml', 'commit'] },
  archiving: { title: 'Redo & Archiving', scenarios: ['commit', 'log-switch'] },
  dataguard: { title: 'Data Guard', scenarios: ['dg-tour', 'dg-commit', 'dg-modes', 'dg-gap'] },
  rac: { title: 'RAC', scenarios: ['rac-tour', 'rac-scan', 'rac-cachefusion', 'rac-crash'] },
  plans: { title: 'Execution Plans & Indexes', scenarios: ['plans-full-vs-index', 'plans-selectivity', 'plans-index-ignored', 'plans-reading'] },
}

export function moduleProgress(module: LearnModuleId, completed: Record<string, true>): { done: number; total: number; complete: boolean } {
  const ids = LEARN_MODULES[module].scenarios
  const done = ids.filter((id) => completed[id]).length
  return { done, total: ids.length, complete: done === ids.length }
}

export interface CaseRecord {
  best: number
  attempts: number
  badge: Badge
  lastScore: number
}

interface CaseProgressData {
  cases: Record<string, CaseRecord>
  /** Practice mode: every case open regardless of Learn progress. */
  unlockAll: boolean
}

const KEY = 'oracle-explorer-cases-v1'

function load(): CaseProgressData {
  try {
    const raw = window.localStorage.getItem(KEY)
    if (raw) {
      const p = JSON.parse(raw) as Partial<CaseProgressData>
      return { cases: p.cases ?? {}, unlockAll: !!p.unlockAll }
    }
  } catch {
    /* storage unavailable */
  }
  return { cases: {}, unlockAll: false }
}

function save(d: CaseProgressData) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(d))
  } catch {
    /* storage unavailable */
  }
}

interface CaseProgressState extends CaseProgressData {
  recordAttempt: (caseId: string, score: number, badge: Badge) => void
  setUnlockAll: (on: boolean) => void
  resetCases: () => void
}

export const useCaseProgress = create<CaseProgressState>((set, get) => ({
  ...load(),
  recordAttempt: (caseId, score, badge) => {
    const prev = get().cases[caseId]
    const better = !prev || score > prev.best
    const rec: CaseRecord = {
      best: better ? score : prev.best,
      badge: better ? badge : prev.badge,
      attempts: (prev?.attempts ?? 0) + 1,
      lastScore: score,
    }
    const cases = { ...get().cases, [caseId]: rec }
    set({ cases })
    save({ cases, unlockAll: get().unlockAll })
  },
  setUnlockAll: (on) => {
    set({ unlockAll: on })
    save({ cases: get().cases, unlockAll: on })
  },
  resetCases: () => {
    set({ cases: {} })
    save({ cases: {}, unlockAll: get().unlockAll })
  },
}))

export type CaseStatus = 'Locked' | 'New' | 'Completed'

/** Hook: status of a case for the library card. */
export function useCaseStatus(caseId: string, module: LearnModuleId): CaseStatus {
  const completed = useProgressStore((s) => s.completed)
  const rec = useCaseProgress((s) => s.cases[caseId])
  const unlockAll = useCaseProgress((s) => s.unlockAll)
  if (rec) return 'Completed'
  if (unlockAll || moduleProgress(module, completed).complete) return 'New'
  return 'Locked'
}

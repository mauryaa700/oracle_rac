import { useEffect } from 'react'
import { create } from 'zustand'
import { fullScanWork, indexShape, indexWork, type PlanSettings } from '../simulation/planSimulator'
import { getCurrentStep, getPlanSettings, useExplorerStore } from '../store/useExplorerStore'
import type { PlanStepSpec } from '../types'
import { scenarioById } from '../data/scenarios'

/**
 * Progress of the two viewports of the execution plans split view.
 *  left:  0 → 1   full table scan (share of blocks below the HWM read)
 *  right: 0 → 1   index walk root → branch → leaf
 *         1 → 2   following ROWIDs to the table (unique: one block; range: along the leaves)
 * Mutable (read every frame by the 3D scene), mirrored at ~12 Hz into a small store for the HUD.
 */
export const planAnim = { left: 0, right: 0, raceDone: false, racing: false }

export const usePlanAnimStore = create<{ left: number; right: number; raceDone: boolean; racing: boolean }>(() => ({
  left: 0,
  right: 0,
  raceDone: false,
  racing: false,
}))

const LEFT_TARGET = { idle: 0, scan: 1, done: 1 } as const
const RIGHT_TARGET = { idle: 0, walk: 1, rowid: 2, 'walk-rowid': 2, done: 2, ignored: 0 } as const

export function phaseTargets(spec: PlanStepSpec | undefined) {
  const left = spec?.left ?? 'idle'
  const right = spec?.right ?? 'idle'
  return {
    left: { from: left === 'scan' ? 0 : LEFT_TARGET[left], to: LEFT_TARGET[left] },
    right: { from: right === 'walk' || right === 'walk-rowid' ? 0 : right === 'rowid' ? 1 : RIGHT_TARGET[right], to: RIGHT_TARGET[right] },
  }
}

/** Race durations (seconds at 1x), proportional to the simulated elapsed time of each side. */
export function raceDurations(s: PlanSettings): { left: number; right: number } {
  const full = fullScanWork(s).elapsedMs
  const idx = indexWork(s)?.elapsedMs ?? 0
  const longest = Math.max(full, idx, 1)
  const scale = 7 / longest
  return { left: Math.max(0.8, full * scale), right: idx ? Math.max(0.8, idx * scale) : 0 }
}

interface Tween {
  key: 'left' | 'right'
  from: number
  to: number
  start: number
  duration: number
}

/** Drives planAnim from the current step (and from Race / Animate). Mount once in the plan viewport. */
export function usePlanDriver() {
  const scenarioId = useExplorerStore((s) => s.scenarioId)
  const stepIndex = useExplorerStore((s) => s.stepIndex)
  const raceNonce = useExplorerStore((s) => s.planRaceNonce)

  useEffect(() => {
    let tweens: Tween[] = []
    let raf = 0
    let lastPush = 0
    const push = (force = false) => {
      const now = performance.now()
      if (!force && now - lastPush < 80) return
      lastPush = now
      usePlanAnimStore.setState({ left: planAnim.left, right: planAnim.right, raceDone: planAnim.raceDone, racing: planAnim.racing })
    }
    const tick = () => {
      const now = performance.now()
      const speed = useExplorerStore.getState().speed || 1
      tweens = tweens.filter((t) => {
        const p = Math.min(1, ((now - t.start) / 1000) * speed / t.duration)
        planAnim[t.key] = t.from + (t.to - t.from) * p
        return p < 1
      })
      if (tweens.length === 0 && planAnim.racing) {
        planAnim.racing = false
        planAnim.raceDone = true
      }
      push(tweens.length === 0)
      if (tweens.length > 0) raf = requestAnimationFrame(tick)
    }
    const start = (next: Tween[]) => {
      cancelAnimationFrame(raf)
      tweens = next.filter((t) => t.duration > 0 && t.to !== t.from)
      for (const t of next) planAnim[t.key] = t.from
      if (tweens.length === 0) {
        for (const t of next) planAnim[t.key] = t.to
        planAnim.racing = false
        push(true)
        return
      }
      push(true)
      raf = requestAnimationFrame(tick)
    }

    const state = useExplorerStore.getState()
    const settings = getPlanSettings(state)
    const now = performance.now()
    if (raceNonce > 0 && raceNonceSeen !== raceNonce) {
      raceNonceSeen = raceNonce
      const d = raceDurations(settings)
      planAnim.racing = true
      planAnim.raceDone = false
      start([
        { key: 'left', from: 0, to: 1, start: now, duration: d.left },
        { key: 'right', from: 0, to: d.right ? 2 : 0, start: now, duration: d.right },
      ])
    } else if (scenarioById[state.scenarioId].planSandbox) {
      // Index Lab: show the finished access paths until "Animate" is pressed.
      planAnim.raceDone = false
      start([
        { key: 'left', from: 1, to: 1, start: now, duration: 0 },
        { key: 'right', from: 2, to: 2, start: now, duration: 0 },
      ])
    } else {
      const step = getCurrentStep(state)
      const t = phaseTargets(step?.plan)
      const dur = step?.travelSeconds ?? 2.5
      planAnim.raceDone = false
      planAnim.racing = false
      start([
        { key: 'left', from: t.left.from, to: t.left.to, start: now, duration: dur },
        { key: 'right', from: t.right.from, to: t.right.to, start: now, duration: dur },
      ])
    }
    return () => cancelAnimationFrame(raf)
  }, [scenarioId, stepIndex, raceNonce])
}
let raceNonceSeen = 0

export interface SideCounters {
  logicalReads: number
  physicalReads: number
  ioCalls: number
  elapsedMs: number
}

/** Counters of each side at the given progress (what has been read so far). */
export function countersAt(s: PlanSettings, left: number, right: number): { full: SideCounters; index: SideCounters | null } {
  const f = fullScanWork(s)
  const calls = Math.ceil(f.logicalReads / 8)
  const chunks = Math.max(0, Math.ceil(Math.min(1, left) * calls - 1e-9))
  const blocks = Math.min(f.logicalReads, chunks * 8)
  const share = f.logicalReads ? blocks / f.logicalReads : 0
  const full: SideCounters = {
    logicalReads: blocks,
    physicalReads: Math.round(f.physicalReads * share),
    ioCalls: Math.round(f.ioCalls * share),
    elapsedMs: f.elapsedMs * share,
  }
  const w = indexWork(s)
  if (!w) return { full, index: null }
  const height = indexShape(s.tableRows).height
  // 0..1: index blocks (root → leaf); 1..2: table visits (and further leaves of a range scan).
  const done = right <= 1 ? Math.ceil(right * height - 1e-9) : height + (right - 1) * (w.logicalReads - height)
  const logical = Math.max(0, Math.min(w.logicalReads, Math.round(done)))
  const r = w.logicalReads ? logical / w.logicalReads : 0
  return {
    full,
    index: { logicalReads: logical, physicalReads: Math.round(w.physicalReads * r), ioCalls: Math.round(w.ioCalls * r), elapsedMs: w.elapsedMs * r },
  }
}

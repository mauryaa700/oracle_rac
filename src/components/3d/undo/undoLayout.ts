import { componentById } from '../../../data/components'
import { BUFFER_CACHE, bufferCacheBlockPosition } from '../../../data/layout'
import type { UndoFrame, UndoSimulation } from '../../../simulation/undoSimulator'
import type { UndoRingPhase, Vec3 } from '../../../types'

/** Undo blocks sit in a flat ring on top of the undo tablespace cylinder. */
export const RING_SLOT = 0.46
export function ringRadius(n: number): number {
  return Math.max(1.25, (n * RING_SLOT * 1.45) / (2 * Math.PI))
}

/** Centre of the ring (top of the undo tablespace). */
export function ringCenter(): Vec3 {
  const p = componentById.undoTablespace.position
  return [p[0], p[1] + 0.95, p[2]]
}

/** World position of slot i of n (slot 0 at the front, going clockwise seen from above). */
export function slotPosition(i: number, n: number): Vec3 {
  const [cx, cy, cz] = ringCenter()
  const a = (i / n) * Math.PI * 2 + Math.PI / 2
  const r = ringRadius(n)
  return [cx + Math.cos(a) * r, cy, cz + Math.sin(a) * r]
}

/** The data block holding EMPNO 7839 in the buffer cache. */
export function dataBlockPosition(): Vec3 {
  return bufferCacheBlockPosition(BUFFER_CACHE.targetBlock)
}

/** Which simulator frame the ring shows for a phase (churn is animated by the packet progress). */
export function frameIndexFor(sim: UndoSimulation, phase: UndoRingPhase, progress: number): number {
  const p = sim.phaseFrame
  switch (phase) {
    case 'start':
      return p.start
    case 'bUpdate':
      return p.bUpdate
    case 'bCommit':
      return p.bCommit
    case 'churn':
      return p.bCommit + Math.round(Math.min(1, Math.max(0, progress)) * (p.churnEnd - p.bCommit))
    case 'final':
      return p.final
  }
}

/** Slot that holds (or held, until it was overwritten) B's before image in a frame. */
export function beforeImageSlot(sim: UndoSimulation, frameIndex: number): { index: number; lost: boolean } {
  const frame: UndoFrame = sim.frames[frameIndex]
  const i = frame.slots.findIndex((s) => s.holdsBeforeImage)
  if (i >= 0) return { index: i, lost: false }
  // Overwritten earlier? Find the frame where that happened.
  const lostAt = sim.frames.findIndex((f) => f.slots.some((s) => s.justOverwritten))
  if (lostAt < 0 || lostAt > frameIndex) return { index: -1, lost: false }
  return { index: sim.frames[lostAt].slots.findIndex((s) => s.justOverwritten), lost: true }
}

export const UNDO_COLORS = {
  free: '#1e293b',
  active: '#fb923c',
  unexpired: '#facc15',
  expired: '#64748b',
} as const

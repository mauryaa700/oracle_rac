/**
 * Undo ring-buffer simulator for the "Read Consistency & Undo" module.
 *
 * It is deliberately small and readable. It is a teaching model, not Oracle's
 * real space-management code, but it follows the same rules:
 *
 *  1. Every transaction writes the before image of what it changes into an undo
 *     block. While the transaction is open the undo is ACTIVE and can never be
 *     overwritten (it is needed for rollback).
 *  2. When the transaction commits, its undo is not deleted. It becomes
 *     UNEXPIRED and Oracle tries to keep it for UNDO_RETENTION seconds so that
 *     long queries can still build consistent-read (CR) copies from it.
 *  3. After UNDO_RETENTION the undo is EXPIRED: still there, but free to reuse.
 *  4. When a new transaction needs undo space, Oracle uses, in this order:
 *       a) a free (never used) block,
 *       b) the oldest EXPIRED block,
 *       c) with AUTOEXTEND: a new block (the tablespace grows, up to MAXSIZE),
 *       d) with RETENTION GUARANTEE: nothing. The new transaction fails with
 *          ORA-30036 rather than overwrite unexpired undo,
 *       e) otherwise the oldest UNEXPIRED block is overwritten ("stolen").
 *  5. With AUTOEXTEND, Oracle auto-tunes the retention to cover the longest
 *     running query, so the effective retention is max(UNDO_RETENTION, query time).
 *
 * At the end, Session A reaches the block for EMPNO 7839 and needs Session B's
 * before image (SAL = 5000). If that undo block was overwritten, the query
 * fails with ORA-01555: snapshot too old.
 */

/** Settings controlled by the Undo Lab sliders. */
export interface UndoLabSettings {
  /** Number of undo blocks in the ring: Small 4, Medium 8, Large 16. */
  ringSize: 4 | 8 | 16
  /** UNDO_RETENTION in (simulated) seconds. */
  retention: number
  /** How long Session A's query runs, in simulated seconds. */
  queryDuration: number
  /** Other transactions that commit while A's query runs. */
  otherTxns: number
  /** Undo tablespace can grow (AUTOEXTEND ON). */
  autoextend: boolean
  /** RETENTION GUARANTEE on the undo tablespace. */
  guarantee: boolean
}

export const DEFAULT_UNDO_LAB: UndoLabSettings = {
  ringSize: 8,
  retention: 900,
  queryDuration: 600,
  otherTxns: 12,
  autoextend: false,
  guarantee: false,
}

/** Fixed, comfortable settings for scenario 1 (nothing gets overwritten). */
export const READ_CONSISTENCY_SETTINGS: UndoLabSettings = {
  ringSize: 8,
  retention: 900,
  queryDuration: 120,
  otherTxns: 0,
  autoextend: false,
  guarantee: false,
}

/** The tablespace cannot grow beyond this many blocks (MAXSIZE). */
export const AUTOEXTEND_MAX = 24

export type UndoSlotStatus = 'free' | 'active' | 'unexpired' | 'expired'

export interface UndoSlot {
  /** Transaction that owns the undo in this block ('B', 'T1', ...), or null if never used. */
  owner: string | null
  status: UndoSlotStatus
  /** True while this block holds Session B's before image (SAL = 5000). */
  holdsBeforeImage: boolean
  /** True in the frame where this block was just overwritten (for the crumble animation). */
  justOverwritten?: boolean
}

export interface UndoFrame {
  /** Simulated time (seconds since Session A's query started). */
  t: number
  slots: UndoSlot[]
  /** Slot touched by this event. */
  focus: number | null
  /** Plain-English description of the event. */
  event: string
}

export interface UndoSimulation {
  settings: UndoLabSettings
  frames: UndoFrame[]
  /** Index of the frame after B's update, after B's commit and after the last other transaction. */
  phaseFrame: { start: number; bUpdate: number; bCommit: number; churnEnd: number; final: number }
  outcome: 'ok' | 'ora-01555'
  /** Effective retention used (auto-tuned with AUTOEXTEND). */
  effectiveRetention: number
  /** When B's before image was overwritten (null if it survived). */
  beforeImageLostAt: number | null
  /** Other transactions that failed with ORA-30036 (only with RETENTION GUARANTEE). */
  failedTxns: number
  /** How many blocks AUTOEXTEND added. */
  extendedBy: number
  log: string[]
}

/** mm:ss for the simulated clock. */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

interface Block {
  owner: string | null
  commitT: number | null // null = still active (or never used)
  holdsBeforeImage: boolean
}

const B_UPDATE_T = 5
const B_COMMIT_T = 10

export function simulateUndo(settings: UndoLabSettings): UndoSimulation {
  const { ringSize, queryDuration, otherTxns, autoextend, guarantee } = settings
  const effectiveRetention = autoextend ? Math.max(settings.retention, queryDuration) : settings.retention
  const ring: Block[] = Array.from({ length: ringSize }, () => ({ owner: null, commitT: null, holdsBeforeImage: false }))
  const frames: UndoFrame[] = []
  const log: string[] = []
  let head = -1 // last block handed out; the ring is searched from here, like a circular buffer
  let beforeImageLostAt: number | null = null
  let failedTxns = 0
  let extendedBy = 0

  const statusAt = (b: Block, t: number): UndoSlotStatus => {
    if (b.owner === null) return 'free'
    if (b.commitT === null) return 'active'
    return t - b.commitT >= effectiveRetention ? 'expired' : 'unexpired'
  }

  const snapshot = (t: number, event: string, focus: number | null, overwritten = false) => {
    frames.push({
      t,
      event,
      focus,
      slots: ring.map((b, i) => ({
        owner: b.owner,
        status: statusAt(b, t),
        holdsBeforeImage: b.holdsBeforeImage,
        justOverwritten: overwritten && i === focus,
      })),
    })
  }

  /** Walks the ring from the head and returns the first block matching `ok`. */
  const findFromHead = (ok: (b: Block) => boolean): number => {
    for (let k = 1; k <= ring.length; k++) {
      const i = (head + k) % ring.length
      if (ok(ring[i])) return i
    }
    return -1
  }

  /** Returns the block a new transaction gets at time t, or -1 if it must fail. */
  const allocate = (t: number, txn: string): number => {
    // a) free block
    let i = findFromHead((b) => b.owner === null)
    if (i >= 0) return i
    // b) oldest expired block
    i = oldest((b) => statusAt(b, t) === 'expired')
    if (i >= 0) {
      log.push(`${clock(t)}  ${txn} reuses expired undo of ${ring[i].owner}`)
      return i
    }
    // c) autoextend: grow the ring
    if (autoextend && ring.length < AUTOEXTEND_MAX) {
      ring.splice(head + 1, 0, { owner: null, commitT: null, holdsBeforeImage: false })
      extendedBy++
      log.push(`${clock(t)}  undo tablespace AUTOEXTENDs (${ring.length} blocks)`)
      return head + 1
    }
    // d) guarantee: never steal unexpired undo
    if (guarantee) return -1
    // e) steal the oldest unexpired block
    i = oldest((b) => statusAt(b, t) === 'unexpired')
    if (i >= 0) log.push(`${clock(t)}  ${txn} overwrites UNEXPIRED undo of ${ring[i].owner} (no free space)`)
    return i
  }

  const oldest = (ok: (b: Block) => boolean): number => {
    let best = -1
    ring.forEach((b, i) => {
      if (ok(b) && (best < 0 || (b.commitT ?? Infinity) < (ring[best].commitT ?? Infinity))) best = i
    })
    return best
  }

  // ── t = 0: Session A's query starts (snapshot SCN 1000) ──
  snapshot(0, 'Session A starts its query at SCN 1000', null)
  log.push(`${clock(0)}  Session A starts SELECT SUM(sal) (snapshot SCN 1000)`)
  const start = 0

  // ── B updates EMP 7839: its before image goes into an undo block ──
  const bSlot = allocate(B_UPDATE_T, 'B')
  ring[bSlot] = { owner: 'B', commitT: null, holdsBeforeImage: true }
  head = bSlot
  snapshot(B_UPDATE_T, 'Session B writes the before image SAL = 5000 to undo (ACTIVE)', bSlot)
  log.push(`${clock(B_UPDATE_T)}  B updates 7839: before image 5000 → undo block ${bSlot + 1}`)
  const bUpdate = frames.length - 1

  // ── B commits: undo becomes UNEXPIRED ──
  ring[bSlot].commitT = B_COMMIT_T
  snapshot(B_COMMIT_T, 'Session B commits (SCN 1005): its undo is now UNEXPIRED', bSlot)
  log.push(`${clock(B_COMMIT_T)}  B commits at SCN 1005, undo kept for ${clock(effectiveRetention)}`)
  const bCommit = frames.length - 1

  // ── other transactions, evenly spread over the rest of A's query ──
  const first = B_COMMIT_T + 5
  const last = Math.max(first, queryDuration - 5)
  for (let n = 1; n <= otherTxns; n++) {
    const t = otherTxns === 1 ? first : first + ((last - first) * (n - 1)) / (otherTxns - 1)
    const name = `T${n}`
    const i = allocate(t, name)
    if (i < 0) {
      failedTxns++
      snapshot(t, `${name} fails with ORA-30036: RETENTION GUARANTEE protects unexpired undo`, null)
      log.push(`${clock(t)}  ${name} fails: ORA-30036 unable to extend undo (guarantee)`)
      continue
    }
    // Keep B's slot index valid if the ring grew in front of it.
    const lostImage = ring[i].holdsBeforeImage
    ring[i] = { owner: name, commitT: null, holdsBeforeImage: false }
    head = i
    if (lostImage) {
      beforeImageLostAt = t
      log.push(`${clock(t)}  ✗ B's before image (5000) is overwritten by ${name}`)
    }
    snapshot(t, lostImage ? `${name} overwrites the block holding B's before image` : `${name} writes undo (ACTIVE)`, i, lostImage)
    ring[i].commitT = t + 1
    snapshot(t + 1, `${name} commits`, i)
  }
  const churnEnd = frames.length - 1

  // ── A reaches the 7839 block at the end of its query ──
  const outcome = beforeImageLostAt === null ? 'ok' : 'ora-01555'
  snapshot(
    queryDuration,
    outcome === 'ok' ? "Session A reaches block 7839: B's before image is still in undo" : "Session A reaches block 7839: the undo it needs is gone",
    ring.findIndex((b) => b.holdsBeforeImage),
  )
  log.push(
    outcome === 'ok'
      ? `${clock(queryDuration)}  A reaches 7839 and builds a CR copy with SAL = 5000 ✓`
      : `${clock(queryDuration)}  A reaches 7839: ORA-01555 snapshot too old ✗`,
  )

  return {
    settings,
    frames,
    phaseFrame: { start, bUpdate, bCommit, churnEnd, final: frames.length - 1 },
    outcome,
    effectiveRetention,
    beforeImageLostAt,
    failedTxns,
    extendedBy,
    log,
  }
}

/** Memoised: the same settings object always gives the same simulation. */
const cache = new Map<string, UndoSimulation>()
export function getUndoSimulation(settings: UndoLabSettings): UndoSimulation {
  const key = JSON.stringify(settings)
  let sim = cache.get(key)
  if (!sim) {
    sim = simulateUndo(settings)
    if (cache.size > 50) cache.clear()
    cache.set(key, sim)
  }
  return sim
}

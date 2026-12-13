/**
 * Row lock simulator for the "Locks & Deadlocks" module.
 *
 * A small, readable model of how Oracle row locking behaves (a teaching model,
 * not Oracle's real enqueue code), following the Database Concepts guide:
 *
 *  - Locks are taken at ROW level and stored in the data block itself: the row's
 *    lock byte points to an ITL (interested transaction list) slot in the block
 *    header, and the ITL slot names the transaction. There is no central lock list.
 *  - DML takes a TX lock (the transaction's row locks, mode 6 = exclusive) and a TM
 *    lock on the table in row-exclusive mode (SX, mode 3) so the table cannot be
 *    dropped or altered meanwhile.
 *  - Writers block writers on the SAME row only. Plain SELECT takes no locks and is
 *    never blocked: it reads the committed version (built from undo if needed).
 *  - Locks are released only by COMMIT or ROLLBACK (a killed session's transaction
 *    is rolled back). Never by time, and never escalated to table locks.
 *  - Waiters queue first-in, first-out behind the holder ("enq: TX - row lock contention").
 *  - A deadlock is a cycle in the wait-for graph. Each waiting session checks for
 *    deadlock every 3 seconds of waiting; the first session whose check finds the
 *    cycle gets ORA-00060 and ONLY ITS CURRENT STATEMENT is rolled back. Its
 *    transaction and its other locks stay; the session is not killed.
 *  - NOWAIT fails at once with ORA-00054; WAIT n gives up after n seconds with ORA-30006.
 *
 * The state is plain data: `applyLockAction` returns a new state and never mutates.
 */

/** A, B and C are the learn / lab sessions; D only appears in troubleshooting cases. */
export type SessionId = 'A' | 'B' | 'C' | 'D'
export type RowId = '7369' | '7499' | '7839' | '7902'

/** Sessions shown in the Learn scenarios and the Lock Lab. */
export const SESSIONS: SessionId[] = ['A', 'B', 'C']
/** Every session the simulator knows about (the engine always iterates over all of them). */
export const ALL_SESSIONS: SessionId[] = ['A', 'B', 'C', 'D']
export const ROWS: RowId[] = ['7369', '7499', '7839', '7902']
export const ROW_NAMES: Record<RowId, string> = { '7369': 'SMITH', '7499': 'ALLEN', '7839': 'KING', '7902': 'FORD' }
/** SID shown in V$SESSION / V$LOCK. */
export const SID: Record<SessionId, number> = { A: 101, B: 102, C: 103, D: 104 }
/** Seconds between deadlock checks of a waiting session. */
export const DEADLOCK_CHECK_SECONDS = 3
export const ITL_SLOTS = 3

export type WaitMode = 'wait' | 'nowait' | number

export type LockAction =
  | { type: 'update'; s: SessionId; row: RowId; value: number }
  | { type: 'selectForUpdate'; s: SessionId; row: RowId; wait: WaitMode }
  | { type: 'select'; s: SessionId }
  | { type: 'commit'; s: SessionId }
  | { type: 'rollback'; s: SessionId }
  | { type: 'kill'; s: SessionId }
  | { type: 'reconnect'; s: SessionId }
  | { type: 'tick'; seconds: number }

export interface Statement {
  kind: 'update' | 'selectForUpdate'
  row: RowId
  value?: number
  wait: WaitMode
}

export interface LockError {
  code: 'ORA-00060' | 'ORA-00054' | 'ORA-30006' | 'ORA-00028'
  message: string
  at: number
}

export interface RowState {
  /** Session whose transaction holds the row lock (via the ITL), or null. */
  owner: SessionId | null
  /** Value in the current block (may be uncommitted). */
  value: number
  /** Last committed value (what other sessions read). */
  committed: number
  /** Sessions waiting for this row, first come first served. */
  queue: SessionId[]
}

export interface SessionState {
  status: 'idle' | 'inTxn' | 'waiting' | 'killed'
  /** Rows locked by this session's transaction. */
  held: RowId[]
  /** Holds the TM lock on EMP in row-exclusive (SX) mode. */
  tm: boolean
  /** ITL slot used by this session's transaction in the EMP block. */
  itl: number | null
  waitingFor: RowId | null
  waitStart: number | null
  /** For WAIT n: when the statement gives up. */
  waitDeadline: number | null
  /** When this waiting session next checks the wait-for graph for a deadlock. */
  nextCheckAt: number | null
  /** The statement that is running (waiting) right now. */
  stmt: Statement | null
  /** Before images for ROLLBACK (row → value before this transaction changed it). */
  undo: Partial<Record<RowId, number>>
  lastError: LockError | null
  /** What the last plain SELECT returned (cr = rebuilt from undo because another txn changed it). */
  lastRead: Partial<Record<RowId, { value: number; cr: boolean }>> | null
}

export interface LockLogEntry {
  t: number
  s?: SessionId
  kind: 'info' | 'lock' | 'wait' | 'release' | 'error' | 'deadlock'
  text: string
}

export interface LockSimState {
  /** Simulated clock in seconds. */
  t: number
  rows: Record<RowId, RowState>
  sessions: Record<SessionId, SessionState>
  itl: (SessionId | null)[]
  /** Last deadlock Oracle detected (cycle + the session that got ORA-00060). */
  deadlock: { cycle: SessionId[]; victim: SessionId; at: number } | null
  log: LockLogEntry[]
}

const INITIAL_VALUES: Record<RowId, number> = { '7369': 800, '7499': 1600, '7839': 5000, '7902': 3000 }

function newSession(): SessionState {
  return { status: 'idle', held: [], tm: false, itl: null, waitingFor: null, waitStart: null, waitDeadline: null, nextCheckAt: null, stmt: null, undo: {}, lastError: null, lastRead: null }
}

export function createLockState(): LockSimState {
  const rows = {} as Record<RowId, RowState>
  for (const r of ROWS) rows[r] = { owner: null, value: INITIAL_VALUES[r], committed: INITIAL_VALUES[r], queue: [] }
  return { t: 0, rows, sessions: { A: newSession(), B: newSession(), C: newSession(), D: newSession() }, itl: Array(ITL_SLOTS).fill(null), deadlock: null, log: [] }
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

// ─────────────────────────────── wait-for graph ───────────────────────────────

/** Edges "s is waiting for owner": a waiter waits for the transaction holding the row. */
export function waitForEdges(state: LockSimState): { from: SessionId; to: SessionId; row: RowId }[] {
  const edges: { from: SessionId; to: SessionId; row: RowId }[] = []
  for (const s of ALL_SESSIONS) {
    const row = state.sessions[s].waitingFor
    const owner = row ? state.rows[row].owner : null
    if (row && owner && owner !== s) edges.push({ from: s, to: owner, row })
  }
  return edges
}

/** Depth-first search: the cycle that contains `start`, or null. */
export function findCycleFrom(state: LockSimState, start: SessionId): SessionId[] | null {
  const next = new Map(waitForEdges(state).map((e) => [e.from, e.to]))
  const path: SessionId[] = []
  const seen = new Set<SessionId>()
  let cur: SessionId | undefined = start
  while (cur && !seen.has(cur)) {
    seen.add(cur)
    path.push(cur)
    cur = next.get(cur)
    if (cur === start) return path
  }
  return null
}

/** Any cycle in the wait-for graph (each session has at most one outgoing edge). */
export function findAnyCycle(state: LockSimState): SessionId[] | null {
  for (const s of ALL_SESSIONS) {
    const c = findCycleFrom(state, s)
    if (c) return c
  }
  return null
}

// ─────────────────────────────── helpers ───────────────────────────────

function log(state: LockSimState, kind: LockLogEntry['kind'], text: string, s?: SessionId) {
  state.log.push({ t: state.t, s, kind, text })
}

function takeItl(state: LockSimState, s: SessionId) {
  const ses = state.sessions[s]
  if (ses.itl !== null) return
  const free = state.itl.indexOf(null)
  // Real blocks add ITL slots dynamically (up to MAXTRANS); 3 sessions never run out here.
  const slot = free >= 0 ? free : state.itl.push(null) - 1
  state.itl[slot] = s
  ses.itl = slot
}

/** The row lock is granted: perform the statement's change. */
function acquire(state: LockSimState, s: SessionId, stmt: Statement) {
  const ses = state.sessions[s]
  const row = state.rows[stmt.row]
  if (row.owner !== s) {
    row.owner = s
    ses.held.push(stmt.row)
    takeItl(state, s)
  }
  if (!(stmt.row in ses.undo)) ses.undo[stmt.row] = row.value
  if (stmt.kind === 'update' && stmt.value !== undefined) row.value = stmt.value
  ses.tm = true
  ses.status = 'inTxn'
  ses.stmt = null
  ses.waitingFor = null
  ses.waitStart = null
  ses.waitDeadline = null
  ses.nextCheckAt = null
  log(
    state,
    'lock',
    stmt.kind === 'update' ? `${s} locks ${stmt.row} and sets SAL = ${stmt.value}` : `${s} locks ${stmt.row} (SELECT … FOR UPDATE)`,
    s,
  )
}

/** Stop waiting without running the statement (error or kill). */
function stopWaiting(state: LockSimState, s: SessionId) {
  const ses = state.sessions[s]
  if (ses.waitingFor) {
    const q = state.rows[ses.waitingFor].queue
    state.rows[ses.waitingFor].queue = q.filter((x) => x !== s)
  }
  ses.waitingFor = null
  ses.waitStart = null
  ses.waitDeadline = null
  ses.nextCheckAt = null
  ses.stmt = null
  ses.status = ses.held.length > 0 ? 'inTxn' : 'idle'
  // The TM lock is kept only while the transaction still holds row locks.
  ses.tm = ses.held.length > 0
}

/** End the transaction: COMMIT keeps the values, ROLLBACK restores the before images. */
function endTransaction(state: LockSimState, s: SessionId, mode: 'commit' | 'rollback') {
  const ses = state.sessions[s]
  const released = [...ses.held]
  for (const r of released) {
    const row = state.rows[r]
    if (mode === 'commit') row.committed = row.value
    else row.value = ses.undo[r] ?? row.value
    row.owner = null
  }
  if (ses.itl !== null) state.itl[ses.itl] = null
  ses.held = []
  ses.undo = {}
  ses.itl = null
  ses.tm = false
  ses.status = ses.status === 'killed' ? 'killed' : 'idle'
  if (released.length) log(state, 'release', `${s} ${mode === 'commit' ? 'commits' : 'rolls back'}: releases ${released.join(', ')}`, s)
  // Hand each released row to the first waiter in its queue (FIFO).
  for (const r of released) grantNext(state, r)
}

function grantNext(state: LockSimState, r: RowId) {
  const row = state.rows[r]
  while (!row.owner && row.queue.length > 0) {
    const next = row.queue.shift()!
    const ses = state.sessions[next]
    if (!ses.stmt || ses.waitingFor !== r) continue
    acquire(state, next, ses.stmt)
  }
}

// ─────────────────────────────── statements ───────────────────────────────

function runStatement(state: LockSimState, s: SessionId, stmt: Statement) {
  const ses = state.sessions[s]
  const row = state.rows[stmt.row]
  ses.lastError = null
  // TM lock (row-exclusive) is taken on the table before the row lock.
  ses.tm = true
  if (!row.owner || row.owner === s) {
    acquire(state, s, stmt)
    return
  }
  if (stmt.wait === 'nowait') {
    ses.tm = ses.held.length > 0
    ses.lastError = { code: 'ORA-00054', message: 'ORA-00054: resource busy and acquire with NOWAIT specified or timeout expired', at: state.t }
    log(state, 'error', `${s}: ORA-00054 on ${stmt.row} (held by ${row.owner}), no waiting`, s)
    return
  }
  ses.status = 'waiting'
  ses.stmt = stmt
  ses.waitingFor = stmt.row
  ses.waitStart = state.t
  ses.waitDeadline = typeof stmt.wait === 'number' ? state.t + stmt.wait : null
  ses.nextCheckAt = state.t + DEADLOCK_CHECK_SECONDS
  row.queue.push(s)
  log(state, 'wait', `${s} waits for ${stmt.row} held by ${row.owner} (enq: TX - row lock contention)`, s)
}

// ─────────────────────────────── time ───────────────────────────────

function advance(state: LockSimState, seconds: number) {
  const end = state.t + seconds
  for (let guard = 0; guard < 1000; guard++) {
    // Earliest pending event: a WAIT n deadline or a deadlock check (ties: deadline first, then A, B, C).
    let best: { at: number; s: SessionId; kind: 'deadline' | 'check' } | null = null
    for (const s of ALL_SESSIONS) {
      const ses = state.sessions[s]
      if (ses.status !== 'waiting') continue
      const candidates: { at: number; kind: 'deadline' | 'check' }[] = []
      if (ses.waitDeadline !== null) candidates.push({ at: ses.waitDeadline, kind: 'deadline' })
      if (ses.nextCheckAt !== null) candidates.push({ at: ses.nextCheckAt, kind: 'check' })
      for (const c of candidates) if (c.at <= end + 1e-9 && (!best || c.at < best.at - 1e-9)) best = { ...c, s }
    }
    if (!best) break
    state.t = Math.max(state.t, best.at)
    const ses = state.sessions[best.s]
    if (best.kind === 'deadline') {
      const row = ses.waitingFor
      stopWaiting(state, best.s)
      ses.lastError = { code: 'ORA-30006', message: 'ORA-30006: resource busy; acquire with WAIT timeout expired', at: state.t }
      log(state, 'error', `${best.s}: ORA-30006, gave up waiting for ${row} after the WAIT timeout`, best.s)
      continue
    }
    const cycle = findCycleFrom(state, best.s)
    if (!cycle) {
      ses.nextCheckAt = best.at + DEADLOCK_CHECK_SECONDS
      continue
    }
    // Deadlock: roll back only the victim's current statement. Its transaction and other locks stay.
    state.deadlock = { cycle, victim: best.s, at: state.t }
    log(state, 'deadlock', `Deadlock detected: ${[...cycle, cycle[0]].join(' → ')}. Trace file written, alert log updated.`)
    stopWaiting(state, best.s)
    ses.lastError = { code: 'ORA-00060', message: 'ORA-00060: deadlock detected while waiting for resource', at: state.t }
    log(state, 'error', `${best.s}: ORA-00060, its current statement is rolled back; it still holds ${ses.held.join(', ') || 'no rows'}`, best.s)
  }
  state.t = end
}

// ─────────────────────────────── public API ───────────────────────────────

export function applyLockAction(prev: LockSimState, action: LockAction): LockSimState {
  const state = clone(prev)
  if (action.type === 'tick') {
    advance(state, action.seconds)
    return state
  }
  const s = action.s
  const ses = state.sessions[s]
  if (action.type === 'reconnect') {
    state.sessions[s] = newSession()
    log(state, 'info', `${s} connects again (new session)`, s)
    return state
  }
  if (ses.status === 'killed' && action.type !== 'kill') {
    ses.lastError = { code: 'ORA-00028', message: 'ORA-00028: your session has been killed', at: state.t }
    return state
  }
  if (ses.status === 'waiting' && action.type !== 'kill') {
    // A waiting session is blocked inside its statement: it cannot send anything else.
    log(state, 'info', `${s} is still waiting; it cannot run another statement`, s)
    return state
  }
  switch (action.type) {
    case 'update':
      runStatement(state, s, { kind: 'update', row: action.row, value: action.value, wait: 'wait' })
      break
    case 'selectForUpdate':
      runStatement(state, s, { kind: 'selectForUpdate', row: action.row, wait: action.wait })
      break
    case 'select': {
      ses.lastError = null
      const read: NonNullable<SessionState['lastRead']> = {}
      for (const r of ROWS) {
        const row = state.rows[r]
        const own = row.owner === s
        read[r] = { value: own ? row.value : row.committed, cr: !!row.owner && !own && row.value !== row.committed }
      }
      ses.lastRead = read
      log(state, 'info', `${s} runs SELECT: no locks, never blocked`, s)
      break
    }
    case 'commit':
      ses.lastError = null
      endTransaction(state, s, 'commit')
      break
    case 'rollback':
      ses.lastError = null
      endTransaction(state, s, 'rollback')
      break
    case 'kill': {
      // ALTER SYSTEM KILL SESSION: the session's transaction is rolled back, then its locks are released.
      stopWaiting(state, s)
      ses.status = 'killed'
      log(state, 'info', `DBA: ALTER SYSTEM KILL SESSION '${SID[s]},…' (session ${s})`, s)
      endTransaction(state, s, 'rollback')
      ses.lastError = { code: 'ORA-00028', message: 'ORA-00028: your session has been killed', at: state.t }
      break
    }
  }
  return state
}

export function replayLockActions(actions: LockAction[], from: LockSimState = createLockState()): LockSimState {
  return actions.reduce(applyLockAction, from)
}

// ─────────────────────────────── V$ views ───────────────────────────────

export interface VSessionRow {
  sid: number
  session: SessionId
  status: 'ACTIVE' | 'INACTIVE' | 'KILLED'
  event: string
  blockingSession: number | null
  secondsInWait: number
}

export function vSession(state: LockSimState): VSessionRow[] {
  return SESSIONS.map((s) => {
    const ses = state.sessions[s]
    const owner = ses.waitingFor ? state.rows[ses.waitingFor].owner : null
    return {
      sid: SID[s],
      session: s,
      status: ses.status === 'killed' ? 'KILLED' : ses.status === 'waiting' ? 'ACTIVE' : 'INACTIVE',
      event: ses.status === 'waiting' ? 'enq: TX - row lock contention' : 'SQL*Net message from client',
      blockingSession: owner ? SID[owner] : null,
      secondsInWait: ses.waitStart !== null ? Math.floor(state.t - ses.waitStart + 1e-6) : 0,
    }
  })
}

export interface VLockRow {
  sid: number
  session: SessionId
  type: 'TX' | 'TM'
  /** 0 none, 3 row-exclusive (SX), 6 exclusive (X). */
  lmode: number
  request: number
  /** 1 = this lock is blocking another session. */
  block: 0 | 1
  note: string
}

export function vLock(state: LockSimState): VLockRow[] {
  const rows: VLockRow[] = []
  for (const s of SESSIONS) {
    const ses = state.sessions[s]
    if (ses.tm) rows.push({ sid: SID[s], session: s, type: 'TM', lmode: 3, request: 0, block: 0, note: 'EMP, row-exclusive (SX)' })
    if (ses.held.length > 0) {
      const blocking = ALL_SESSIONS.some((o) => state.sessions[o].waitingFor && ses.held.includes(state.sessions[o].waitingFor!))
      rows.push({ sid: SID[s], session: s, type: 'TX', lmode: 6, request: 0, block: blocking ? 1 : 0, note: `own transaction (rows ${ses.held.join(', ')})` })
    }
    if (ses.status === 'waiting' && ses.waitingFor) {
      const owner = state.rows[ses.waitingFor].owner
      rows.push({ sid: SID[s], session: s, type: 'TX', lmode: 0, request: 6, block: 0, note: `wants ${owner}'s transaction (row ${ses.waitingFor})` })
    }
  }
  return rows
}

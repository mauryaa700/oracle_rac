import { ALL_SESSIONS, type LockSimState, type SessionId } from '../simulation/lockSimulator'
import type { Case, CaseSession, CaseState } from './caseTypes'

/**
 * Read-only "V$ views" of a running case, computed from the simulator state.
 * Used by the console query generators and the Inspect popups.
 */

// ─────────────────────────────── clock ───────────────────────────────

function parseStart(c: Case): { date: string; seconds: number } {
  const [date, time] = c.clockStart.split(' ')
  const [h, m, s] = time.split(':').map(Number)
  return { date, seconds: h * 3600 + m * 60 + (s || 0) }
}

const pad = (n: number) => String(n).padStart(2, '0')

function hms(total: number): string {
  const t = ((Math.floor(total) % 86400) + 86400) % 86400
  return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`
}

/** Wall clock HH:MM:SS at case time t (seconds after the case opened). */
export function clockAt(c: Case, t: number): string {
  return hms(parseStart(c).seconds + t)
}

/** HH:MM at `offsetSeconds` from the case start (negative = earlier). */
export function hmAt(c: Case, offsetSeconds: number): string {
  return clockAt(c, offsetSeconds).slice(0, 5)
}

/** Alert-log style timestamp (Oracle 12.2+ format). */
export function alertStamp(c: Case, t: number): string {
  return `${parseStart(c).date}T${clockAt(c, t)}.${String(Math.floor((t * 1000) % 1000)).padStart(3, '0')}000+00:00`
}

/** "4m 05s" / "1h 02m". */
export function duration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  if (s < 60) return `${s}s`
  if (s < 3600) return `${Math.floor(s / 60)}m ${pad(s % 60)}s`
  return `${Math.floor(s / 3600)}h ${pad(Math.floor((s % 3600) / 60))}m`
}

// ─────────────────────────────── sessions ───────────────────────────────

export interface SessionRow {
  key: string
  sid: number
  serial: number
  username: string
  program: string
  machine: string
  status: 'ACTIVE' | 'INACTIVE' | 'KILLED'
  event: string
  waitClass: string
  blockingSession: number | null
  secondsInWait: number
  sqlId: string
  cpuPct: number
  /** Rows / tables this session's transaction has locked (from the lock simulator). */
  holds: string[]
  component?: string
}

export function visibleSessions(c: Case, s: CaseState): CaseSession[] {
  return c.sessions.filter((x) => x.joinsAt === undefined || s.joined.includes(x.key))
}

function sessionForLock(c: Case, id: SessionId): CaseSession | undefined {
  return c.sessions.find((x) => x.lock === id)
}

/** Last moment a lock-sim session did something (for idle time of INACTIVE sessions). */
function lastActivity(lock: LockSimState, id: SessionId): number {
  for (let i = lock.log.length - 1; i >= 0; i--) if (lock.log[i].s === id) return lock.log[i].t
  return 0
}

export function sessionRows(c: Case, s: CaseState): SessionRow[] {
  return visibleSessions(c, s).map((d) => {
    const base = {
      key: d.key,
      sid: d.sid,
      serial: d.serial,
      username: d.username,
      program: d.program,
      machine: d.machine,
      sqlId: d.sqlId ?? '',
      cpuPct: d.cpuPct ?? 0,
      component: d.component,
    }
    if (d.lock && s.lockSim) {
      const lock = s.lockSim
      const ses = lock.sessions[d.lock]
      const owner = ses.waitingFor ? lock.rows[ses.waitingFor].owner : null
      const holds = ses.held.map((r) => `EMP row ${r}`)
      if (ses.status === 'killed')
        return { ...base, status: 'KILLED' as const, event: 'SQL*Net message from client', waitClass: 'Idle', blockingSession: null, secondsInWait: 0, holds: [] }
      if (ses.status === 'waiting')
        return {
          ...base,
          status: 'ACTIVE' as const,
          event: 'enq: TX - row lock contention',
          waitClass: 'Application',
          blockingSession: owner ? (sessionForLock(c, owner)?.sid ?? null) : null,
          secondsInWait: Math.floor(lock.t - (ses.waitStart ?? lock.t) + 1e-6),
          holds,
        }
      return {
        ...base,
        status: 'INACTIVE' as const,
        event: 'SQL*Net message from client',
        waitClass: 'Idle',
        blockingSession: null,
        secondsInWait: Math.floor(lock.t - lastActivity(lock, d.lock) + (d.idleOffset ?? 0) + 1e-6),
        holds,
      }
    }
    return {
      ...base,
      status: d.status ?? 'ACTIVE',
      event: d.event ?? 'SQL*Net message from client',
      waitClass: d.waitClass ?? (d.event ? 'Other' : 'Idle'),
      blockingSession: d.blockingSid ?? null,
      secondsInWait: Math.floor((d.secondsInWait ?? 0) + (d.waitGrows ? s.t : 0)),
      holds: [],
    }
  })
}

export function sessionRow(c: Case, s: CaseState, key: string): SessionRow | undefined {
  return sessionRows(c, s).find((r) => r.key === key)
}

// ─────────────────────────────── locks ───────────────────────────────

export interface LockRow {
  sid: number
  type: 'TX' | 'TM'
  id1: number
  id2: number
  lmode: number
  request: number
  ctime: number
  block: 0 | 1
}

/** TX lock ids: ID1 = undo segment << 16 | slot, ID2 = sequence (deterministic per ITL slot). */
function txIds(slot: number, id: SessionId): [number, number] {
  const usn = 7 + slot
  return [usn * 65536 + 20 + ALL_SESSIONS.indexOf(id), 4807 + slot * 113]
}

export function lockRows(c: Case, s: CaseState): LockRow[] {
  const rows: LockRow[] = []
  const lock = s.lockSim
  const empId = c.data.objects?.EMP ?? 73181
  if (lock) {
    for (const id of ALL_SESSIONS) {
      const d = sessionForLock(c, id)
      if (!d || (d.joinsAt !== undefined && !s.joined.includes(d.key))) continue
      const ses = lock.sessions[id]
      const since = lastActivity(lock, id)
      if (ses.tm) rows.push({ sid: d.sid, type: 'TM', id1: empId, id2: 0, lmode: 3, request: 0, ctime: Math.floor(lock.t - since), block: 0 })
      if (ses.held.length > 0 && ses.itl !== null) {
        const [id1, id2] = txIds(ses.itl, id)
        const blocking = ALL_SESSIONS.some((o) => lock.sessions[o].waitingFor && ses.held.includes(lock.sessions[o].waitingFor!))
        const firstLock = lock.log.find((e) => e.s === id && e.kind === 'lock')?.t ?? 0
        rows.push({ sid: d.sid, type: 'TX', id1, id2, lmode: 6, request: 0, ctime: Math.floor(lock.t - firstLock), block: blocking ? 1 : 0 })
      }
      if (ses.status === 'waiting' && ses.waitingFor) {
        const owner = lock.rows[ses.waitingFor].owner
        const os = owner ? lock.sessions[owner] : null
        const [id1, id2] = os && os.itl !== null && owner ? txIds(os.itl, owner) : [0, 0]
        rows.push({ sid: d.sid, type: 'TX', id1, id2, lmode: 0, request: 6, ctime: Math.floor(lock.t - (ses.waitStart ?? lock.t)), block: 0 })
      }
    }
  }
  for (const x of c.data.extraLocks ?? []) {
    const d = c.sessions.find((y) => y.key === x.sessionKey)
    if (!d || (d.joinsAt !== undefined && !s.joined.includes(d.key))) continue
    rows.push({ sid: d.sid, type: x.type, id1: x.id1, id2: x.id2, lmode: x.lmode, request: x.request, ctime: Math.floor(x.since + s.t), block: x.block })
  }
  return rows
}

/** Lock mode names as in the Concepts guide. */
export const LOCK_MODE: Record<number, string> = { 0: 'none', 2: 'row share (SS)', 3: 'row exclusive (SX)', 4: 'share (S)', 5: 'share row exclusive (SSX)', 6: 'exclusive (X)' }

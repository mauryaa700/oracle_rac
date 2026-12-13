import { create } from 'zustand'
import { componentById } from '../data/components'
import { runConsoleQuery } from '../data/consoleQueries'
import { applyLockAction } from '../simulation/lockSimulator'
import { tick as tickDg } from '../simulation/dataGuardSimulator'
import { tick as tickRac } from '../simulation/racSimulator'
import type { Case, CaseState, ConsoleResult, InspectInfo } from './caseTypes'
import { alertStamp, duration, sessionRow, sessionRows } from './caseViews'
import { MAX_HINTS, scoreCase, type DiagnosisAnswers, type ScoreBreakdown } from './scoring'

/**
 * Case engine: loads a case, initialises the simulators from its initial state,
 * runs the scripted timeline as the simulated clock moves, and tracks investigation
 * steps, clues, pins, hints and pauses. The functions are pure (state in, state out);
 * `useCaseStore` wraps them for the UI.
 */

export interface CollectedClue {
  id: string
  /** Where it came from ("Inspect: Session A", "SQL: V$SESSION"). */
  source: string
  /** Case time (s) when it was found. */
  at: number
}

export interface CaseRun {
  caseId: string
  state: CaseState
  /** Timeline events already applied. */
  fired: number
  collected: CollectedClue[]
  pinned: string[]
  /** Investigation steps: every Inspect and every console query. */
  steps: number
  hintsUsed: number
  pauses: number
  paused: boolean
  /** Messages from timeline events, newest last. */
  messages: { at: number; text: string }[]
}

const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T

export function createRun(c: Case): CaseRun {
  const init = clone(c.initialState)
  const run: CaseRun = {
    caseId: c.id,
    state: { t: 0, ...init, alertLog: [...(c.data.alertLog ?? [])], joined: [] },
    fired: 0,
    collected: [],
    pinned: [],
    steps: 0,
    hintsUsed: 0,
    pauses: 0,
    paused: false,
    messages: [],
  }
  return fireEvents(c, run)
}

function fireEvents(c: Case, run: CaseRun): CaseRun {
  const events = [...(c.timeline ?? [])].sort((a, b) => a.at - b.at)
  let { fired } = run
  let state = run.state
  const messages = [...run.messages]
  while (fired < events.length && events[fired].at <= state.t + 1e-9) {
    const e = events[fired]
    if (e.lockActions && state.lockSim) {
      let lock = state.lockSim
      for (const a of e.lockActions) lock = applyLockAction(lock, a)
      state = withLock(c, state, lock, state.t)
    }
    if (e.join) state = { ...state, joined: [...state.joined, ...e.join.filter((k) => !state.joined.includes(k))] }
    if (e.alert) state = { ...state, alertLog: [...state.alertLog, alertStamp(c, e.at), ...e.alert] }
    if (e.message) messages.push({ at: e.at, text: e.message })
    fired++
  }
  return { ...run, state, fired, messages }
}

/** New lock state: deadlocks the simulator detected are written to the alert log, like Oracle does. */
function withLock(c: Case, state: CaseState, lock: NonNullable<CaseState['lockSim']>, caseTimeOfPrev: number): CaseState {
  const prev = state.lockSim
  let alertLog = state.alertLog
  if (prev && lock.deadlock && lock.deadlock !== prev.deadlock && lock.deadlock.at !== prev.deadlock?.at) {
    const trace = c.data.traceFile?.name ?? '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace/ORCL_ora_23451.trc'
    const at = caseTimeOfPrev + (lock.deadlock.at - prev.t)
    alertLog = [
      ...alertLog,
      alertStamp(c, at),
      'ORA-00060: Deadlock detected. See Note 60.1 at My Oracle Support for Troubleshooting ORA-60 Errors. More info in file',
      `${trace}.`,
    ]
  }
  return { ...state, lockSim: lock, alertLog }
}

/** Moves the simulated clock forward (waits grow, redo fills, ARCn retries, timeline fires). */
export function advanceRun(c: Case, run: CaseRun, dt: number): CaseRun {
  if (run.paused || dt <= 0) return run
  let state: CaseState = { ...run.state, t: run.state.t + dt }
  if (state.lockSim) state = withLock(c, state, applyLockAction(state.lockSim, { type: 'tick', seconds: dt }), run.state.t)
  if (state.redo) state = advanceRedo(c, state, run.state.t, dt)
  if (state.dg) state = { ...state, dg: tickDg(state.dg, dt) }
  if (state.rac) state = { ...state, rac: tickRac(state.rac, dt) }
  if (state.archive?.arcnFailing) {
    const r = state.archive.retrySeconds
    if (Math.floor(state.t / r) > Math.floor(run.state.t / r)) {
      const seq = state.redo?.groups.filter((g) => g.archived === 'NO' && g.status !== 'CURRENT').map((g) => g.sequence).sort((a, b) => a - b)[0] ?? 0
      const grp = state.redo?.groups.find((g) => g.sequence === seq)?.group ?? 1
      state = {
        ...state,
        alertLog: [
          ...state.alertLog,
          alertStamp(c, state.t),
          `ARC1 (PID:4417): Error 19809 Creating archive log file to '${state.archive.destination}/ORCL/archivelog/${c.clockStart.slice(0, 10).replace(/-/g, '_')}/o1_mf_1_${seq}_.arc'`,
          `ORA-16038: log ${grp} sequence# ${seq} cannot be archived`,
          'ORA-19809: limit exceeded for recovery files',
          `ORA-00312: online log ${grp} thread 1: '/u02/oradata/ORCL/redo0${grp}a.log'`,
        ],
      }
    }
  }
  return fireEvents(c, { ...run, state })
}

/** Redo flows into the CURRENT group; when it is full LGWR switches (if the next group may be reused). */
function advanceRedo(c: Case, state: CaseState, t0: number, dt: number): CaseState {
  const redo = clone(state.redo!)
  if (redo.switchBlocked) return state
  const cur = redo.groups.find((g) => g.status === 'CURRENT')
  if (!cur) return state
  cur.fill += (redo.redoMbPerSec * dt) / cur.sizeMb
  let alertLog = state.alertLog
  if (cur.fill >= 1) {
    const order = [...redo.groups].sort((a, b) => a.group - b.group)
    const next = order[(order.indexOf(cur) + 1) % order.length]
    // Earlier ACTIVE groups have been checkpointed by now.
    for (const g of redo.groups) if (g.status === 'ACTIVE') g.status = 'INACTIVE'
    cur.status = 'ACTIVE'
    cur.fill = 1
    cur.archived = redo.logMode === 'ARCHIVELOG' ? 'YES' : 'NO'
    next.status = 'CURRENT'
    next.sequence = cur.sequence + 1
    next.archived = 'NO'
    next.fill = 0
    const at = t0 + dt
    alertLog = [
      ...alertLog,
      alertStamp(c, at),
      `Thread 1 advanced to log sequence ${next.sequence} (LGWR switch),  current SCN: ${8_410_220_000 + Math.floor(at * 3100)}`,
      `  Current log# ${next.group} seq# ${next.sequence} mem# 0: /u02/oradata/ORCL/redo0${next.group}a.log`,
    ]
  }
  return { ...state, redo, alertLog }
}

function collect(run: CaseRun, ids: string[] | undefined, source: string): { run: CaseRun; added: string[] } {
  if (!ids?.length) return { run, added: [] }
  const have = new Set(run.collected.map((c) => c.id))
  const added = ids.filter((id) => !have.has(id))
  return {
    run: { ...run, collected: [...run.collected, ...added.map((id) => ({ id, source, at: run.state.t }))] },
    added,
  }
}

/** Generic Inspect for a component the case does not describe: it looks normal. */
export function defaultInspect(componentId: string): InspectInfo {
  const comp = componentById[componentId]
  const name = comp?.name ?? componentId
  const rows: [string, string][] =
    comp?.family === 'process'
      ? [['Status', 'Running'], ['Errors in the last hour', '0']]
      : comp?.family === 'memory'
        ? [['State', 'Normal'], ['Resize operations (last hour)', '0']]
        : comp?.family === 'file'
          ? [['Status', 'ONLINE'], ['I/O errors', '0']]
          : [['Status', 'Normal']]
  return { title: name, subtitle: 'Nothing unusual here.', rows }
}

export function inspectComponent(c: Case, run: CaseRun, componentId: string): { run: CaseRun; info: InspectInfo; added: string[] } {
  const def = c.inspectables[componentId]
  const info = def ? (typeof def === 'function' ? def(run.state) : def) : defaultInspect(componentId)
  const counted = { ...run, steps: run.steps + 1 }
  const { run: next, added } = collect(counted, info.clues, `Inspect: ${componentById[componentId]?.name ?? componentId}`)
  return { run: next, info, added }
}

export function runQuery(c: Case, run: CaseRun, sql: string): { run: CaseRun; result: ConsoleResult; added: string[] } {
  const parsed = runConsoleQuery(c, run.state, sql)
  if (!parsed.source) return { run, result: parsed.result, added: [] }
  const counted = { ...run, steps: run.steps + 1 }
  if (parsed.result.error) return { run: counted, result: parsed.result, added: [] }
  const rule = c.consoleQueries[parsed.source]
  const ids = [...(rule?.clues ?? [])]
  for (const rc of rule?.rowClues ?? []) if (parsed.matched.some((r) => (r[rc.column] ?? '').toLowerCase() === rc.equals.toLowerCase())) ids.push(rc.clue)
  const label = parsed.source === 'alert' ? 'alert log' : parsed.source === 'trace' ? 'trace file' : parsed.source === 'xplan' ? 'DBMS_XPLAN.DISPLAY_CURSOR' : parsed.source === 'dgmgrl' ? 'DGMGRL' : parsed.source === 'cluster' ? 'srvctl / crsctl' : parsed.source.toUpperCase()
  const { run: next, added } = collect(counted, ids, `Console: ${label}`)
  return { run: next, result: parsed.result, added }
}

export function takeHint(c: Case, run: CaseRun): { run: CaseRun; hint: string | null } {
  if (run.hintsUsed >= MAX_HINTS) return { run, hint: null }
  return { run: { ...run, hintsUsed: run.hintsUsed + 1 }, hint: c.hints[run.hintsUsed] }
}

export function togglePause(run: CaseRun): CaseRun {
  return run.paused ? { ...run, paused: false } : { ...run, paused: true, pauses: run.pauses + 1 }
}

export function togglePin(run: CaseRun, clueId: string): CaseRun {
  return { ...run, pinned: run.pinned.includes(clueId) ? run.pinned.filter((x) => x !== clueId) : [...run.pinned, clueId] }
}

export function score(c: Case, run: CaseRun, answers: DiagnosisAnswers): ScoreBreakdown {
  return scoreCase({ caseDef: c, answers, steps: run.steps, hintsUsed: run.hintsUsed, pauses: run.pauses })
}

// ─────────────────────────────── inspect helpers used by cases.ts ───────────────────────────────

/** Inspect popup for one session (V$SESSION columns a DBA looks at first). */
export function inspectSession(c: Case, s: CaseState, key: string, clues?: string[]): InspectInfo {
  const r = sessionRow(c, s, key)
  const d = c.sessions.find((x) => x.key === key)
  if (!r || !d) return { title: 'Session', subtitle: 'Not connected yet.', rows: [] }
  return {
    title: `Session SID ${r.sid} (${r.username})`,
    subtitle: `${r.program} on ${r.machine}`,
    rows: [
      ['SID, SERIAL#', `${r.sid}, ${r.serial}`],
      ['STATUS', r.status],
      ['EVENT', r.event],
      ['WAIT_CLASS', r.waitClass],
      ['SECONDS_IN_WAIT', `${r.secondsInWait} (${duration(r.secondsInWait)})`],
      ['BLOCKING_SESSION', r.blockingSession === null ? '(null)' : String(r.blockingSession)],
      ['SQL_ID', r.sqlId || '(none: no SQL running)'],
      ['CPU', `${r.cpuPct}% of one core`],
      ...(d.lock ? ([['Open transaction', r.holds.length ? `yes: TX lock (mode X) on ${r.holds.join(', ')}` : 'none']] as [string, string][]) : []),
    ],
    lines: d.sqlText ? [`Last SQL: ${d.sqlText}`] : undefined,
    clues,
  }
}

/** One popup listing several sessions (the "other sessions" avatars). */
export function inspectSessions(c: Case, s: CaseState, keys: string[], clues?: string[], title = 'Other sessions'): InspectInfo {
  const rows = sessionRows(c, s).filter((r) => keys.includes(r.key))
  return {
    title,
    subtitle: `${rows.length} session${rows.length === 1 ? '' : 's'} connected`,
    rows: [],
    lines: [
      'SID  USERNAME     STATUS    EVENT                                  SECS  BLOCKER  CPU%',
      ...rows.map(
        (r) =>
          `${String(r.sid).padEnd(4)} ${r.username.padEnd(12)} ${r.status.padEnd(9)} ${r.event.padEnd(38)} ${String(r.secondsInWait).padStart(4)}  ${String(r.blockingSession ?? '').padStart(7)}  ${String(r.cpuPct).padStart(4)}`,
      ),
    ],
    clues,
  }
}

// ─────────────────────────────── store ───────────────────────────────

export type CasePhase = 'investigate' | 'diagnose' | 'results'

export interface ConsoleEntry {
  input: string
  result: ConsoleResult
  at: string
  added: string[]
}

interface CaseStore {
  caseDef: Case | null
  run: CaseRun | null
  phase: CasePhase
  inspect: InspectInfo | null
  /** Clues added by the last action (for a short "New clue" flash). */
  lastAdded: string[]
  hints: string[]
  console: ConsoleEntry[]
  result: ScoreBreakdown | null
  answers: DiagnosisAnswers | null
  start: (c: Case) => void
  tick: (dt: number) => void
  inspectComponent: (id: string) => void
  closeInspect: () => void
  query: (sql: string) => void
  pin: (clueId: string) => void
  hint: () => void
  togglePause: () => void
  setPhase: (p: CasePhase) => void
  submit: (answers: DiagnosisAnswers) => ScoreBreakdown | null
  leave: () => void
}

export const useCaseStore = create<CaseStore>((set, get) => ({
  caseDef: null,
  run: null,
  phase: 'investigate',
  inspect: null,
  lastAdded: [],
  hints: [],
  console: [],
  result: null,
  answers: null,
  start: (c) => set({ caseDef: c, run: createRun(c), phase: 'investigate', inspect: null, lastAdded: [], hints: [], console: [], result: null, answers: null }),
  tick: (dt) => {
    const { caseDef, run, phase } = get()
    if (!caseDef || !run || phase !== 'investigate') return
    set({ run: advanceRun(caseDef, run, dt) })
  },
  inspectComponent: (id) => {
    const { caseDef, run, phase } = get()
    if (!caseDef || !run || phase !== 'investigate') return
    const r = inspectComponent(caseDef, run, id)
    set({ run: r.run, inspect: r.info, lastAdded: r.added })
  },
  closeInspect: () => set({ inspect: null }),
  query: (sql) => {
    const { caseDef, run } = get()
    if (!caseDef || !run) return
    const r = runQuery(caseDef, run, sql)
    const at = alertStamp(caseDef, run.state.t).slice(11, 19)
    set({ run: r.run, console: [...get().console, { input: sql, result: r.result, at, added: r.added }].slice(-30), lastAdded: r.added })
  },
  pin: (clueId) => {
    const run = get().run
    if (run) set({ run: togglePin(run, clueId) })
  },
  hint: () => {
    const { caseDef, run } = get()
    if (!caseDef || !run) return
    const r = takeHint(caseDef, run)
    if (r.hint) set({ run: r.run, hints: [...get().hints, r.hint] })
  },
  togglePause: () => {
    const run = get().run
    if (run) set({ run: togglePause(run) })
  },
  setPhase: (phase) => set({ phase, inspect: null }),
  submit: (answers) => {
    const { caseDef, run } = get()
    if (!caseDef || !run) return null
    const result = score(caseDef, run, answers)
    set({ result, answers, phase: 'results', inspect: null })
    return result
  },
  leave: () => set({ caseDef: null, run: null, phase: 'investigate', inspect: null, console: [], hints: [], result: null, answers: null, lastAdded: [] }),
}))

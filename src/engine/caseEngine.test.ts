import { describe, expect, it } from 'vitest'
import { caseById, cases } from '../data/cases'
import { runConsoleQuery } from '../data/consoleQueries'
import { getUndoSimulation } from '../simulation/undoSimulator'
import { advanceRun, createRun, inspectComponent, runQuery, takeHint, togglePause } from './caseEngine'
import { sessionRows } from './caseViews'

const case1 = caseById['order-screen-hanging']

describe('case engine', () => {
  it('loads every case and every inspectable without errors', () => {
    for (const c of cases) {
      let run = createRun(c)
      run = advanceRun(c, run, 70)
      for (const id of Object.keys(c.inspectables)) expect(inspectComponent(c, run, id).info.title).toBeTruthy()
      const clueIds = new Set(c.clues.map((x) => x.id))
      for (const q of Object.values(c.consoleQueries)) for (const id of [...(q?.clues ?? []), ...(q?.rowClues ?? []).map((r) => r.clue)]) expect(clueIds.has(id)).toBe(true)
      expect(c.clues.some((x) => x.isKey)).toBe(true)
      expect(c.diagnosisOptions.some((o) => o.id === c.correctDiagnosisId)).toBe(true)
      expect(c.fixOptions.some((o) => o.id === c.correctFixId)).toBe(true)
      expect(c.preventionOptions.some((o) => o.id === c.correctPreventionId)).toBe(true)
    }
  })

  it('case 1: waiters are blocked by SID 142, which is INACTIVE and idle; waits grow with time', () => {
    let run = createRun(case1)
    const rows = sessionRows(case1, run.state)
    const a = rows.find((r) => r.sid === 142)!
    expect(a.status).toBe('INACTIVE')
    expect(a.event).toBe('SQL*Net message from client')
    expect(a.secondsInWait).toBeGreaterThan(38 * 60)
    const b = rows.find((r) => r.sid === 187)!
    expect(b).toMatchObject({ status: 'ACTIVE', event: 'enq: TX - row lock contention', blockingSession: 142 })
    const before = b.secondsInWait
    run = advanceRun(case1, run, 30)
    const after = sessionRows(case1, run.state)
    expect(after.find((r) => r.sid === 187)!.secondsInWait).toBe(before + 30)
    // Session D joined at t = 20 and queued behind the others.
    expect(after.find((r) => r.sid === 219)).toMatchObject({ event: 'enq: TX - row lock contention', blockingSession: 142 })
    expect(run.state.lockSim!.rows['7839'].queue).toEqual(['B', 'C', 'D'])
  })

  it('case 1: console queries come from the simulator and unlock clues', () => {
    const run = createRun(case1)
    const r = runQuery(case1, run, 'select sid, blocking_session from v$session where blocking_session is not null;')
    expect(r.result.rows).toEqual([['187', '142'], ['203', '142']])
    expect(r.added).toEqual(['c1-blocked'])
    expect(r.run.steps).toBe(1)
    const l = runQuery(case1, r.run, 'SELECT * FROM v$lock WHERE block = 1')
    expect(l.result.rows!.length).toBe(1)
    expect(l.result.rows![0][0]).toBe('142')
    expect(l.added).toEqual(['c1-txlock'])
    expect(runQuery(case1, l.run, 'drop table emp').result.error).toBe(true)
    expect(runConsoleQuery(case1, run.state, 'select * from dual').result.message).toMatch(/diagnostic queries only/)
    expect(runConsoleQuery(case1, run.state, 'select foo from v$session').result.message).toMatch(/ORA-00904/)
  })

  it('hints are capped at 3 and pausing counts each use and stops the clock', () => {
    let run = createRun(case1)
    for (let i = 0; i < 5; i++) run = takeHint(case1, run).run
    expect(run.hintsUsed).toBe(3)
    run = togglePause(run)
    const t = run.state.t
    run = advanceRun(case1, run, 10)
    expect(run.state.t).toBe(t)
    run = togglePause(togglePause(run))
    expect(run.pauses).toBe(2)
  })

  it('case 2: the undo simulation really ends in ORA-01555 and V$UNDOSTAT shows it', () => {
    const c = caseById['nightly-report-01555']
    expect(getUndoSimulation(c.initialState.undoSim!.settings).outcome).toBe('ora-01555')
    const r = runConsoleQuery(c, createRun(c).state, 'select begin_time, maxquerylen, tuned_undoretention, ssolderrcnt from v$undostat where ssolderrcnt > 0')
    expect(r.result.rows).toEqual([['02:50', '7080', expect.any(String), '1']])
    expect(Number(r.result.rows![0][2])).toBeLessThan(7080 / 2)
  })

  it('case 3: a new deadlock during the case is detected by the simulator and written to the alert log', () => {
    const c = caseById['random-ora-00060']
    let run = createRun(c)
    const before = run.state.alertLog.length
    for (let i = 0; i < 60 * 4; i++) run = advanceRun(c, run, 0.25)
    expect(run.state.alertLog.length).toBe(before + 3)
    expect(run.state.alertLog.at(-2)).toMatch(/ORA-00060: Deadlock detected/)
    // The victim's statement was rolled back; the session itself is still there.
    expect(run.state.lockSim!.sessions.A.status).not.toBe('killed')
  })

  it('case 6: ARCn retries write to the alert log, waits keep growing', () => {
    const c = caseById['archiver-stuck']
    let run = createRun(c)
    const lines = run.state.alertLog.length
    run = advanceRun(c, run, 61)
    expect(run.state.alertLog.length).toBeGreaterThan(lines)
    expect(run.state.alertLog.join('\n')).toMatch(/ORA-19809/)
    const v = runConsoleQuery(c, run.state, "select group#, archived, status from v$log")
    expect(v.result.rows!.every((r) => r[1] === 'NO')).toBe(true)
  })

  it('case 5: redo keeps flowing and LGWR switches groups', () => {
    const c = caseById['slow-save']
    let run = createRun(c)
    run = advanceRun(c, run, 200)
    expect(run.state.redo!.groups.find((g) => g.status === 'CURRENT')!.group).toBe(2)
    expect(run.state.alertLog.join('\n')).toMatch(/advanced to log sequence 8812/)
  })

  it('case 7: DISPLAY_CURSOR and DBA_IND_EXPRESSIONS unlock the plan clues', () => {
    const c = caseById['slow-customer-lookup']
    let run = createRun(c)
    const r1 = runQuery(c, run, "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR('7h35uxf5uhmm1'))")
    expect(r1.result.text?.join('\n')).toContain('TABLE ACCESS FULL| CUSTOMERS')
    expect(r1.added).toContain('c7-plan')
    run = r1.run
    const r2 = runQuery(c, run, "SELECT * FROM dba_ind_expressions WHERE table_name = 'CUSTOMERS'")
    expect(r2.result.message).toBe('no rows selected')
    expect(r2.added).toContain('c7-nofbi')
    expect(runConsoleQuery(c, run.state, "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR('nope'))").result.text?.join(' ')).toContain('cannot fetch plan')
  })

  it('Data Guard case A: apply stopped, transport lag ~0 and no MRP0', () => {
    const c = caseById['dg-standby-old-data']
    let run = createRun(c)
    const stats = runQuery(c, run, 'SELECT name, value FROM v$dataguard_stats')
    expect(stats.result.rows?.[0][1]).toMatch(/^\+00 00:00:0[01]$/)
    expect(stats.result.rows?.[1][1]).toMatch(/^\+00 0[3-9]:/)
    expect(stats.added).toContain('ga-lag')
    run = stats.run
    const proc = runQuery(c, run, 'SELECT name, role FROM v$dataguard_process')
    expect(proc.result.rows?.some((r) => r[0] === 'MRP0')).toBe(false)
    expect(proc.result.rows?.some((r) => r[0] === 'rfs')).toBe(true)
    const broker = runQuery(c, proc.run, 'DGMGRL> SHOW CONFIGURATION')
    expect(broker.result.text?.join('\n')).toContain('Configuration')
    // The case clock keeps the apply lag growing.
    const later = advanceRun(c, proc.run, 60)
    expect(later.state.dg!.primaryScn).toBeGreaterThan(run.state.dg!.primaryScn)
  })

  it('Data Guard case C: V$ARCHIVE_GAP shows the deleted sequences and the gap stays open', () => {
    const c = caseById['dg-gap-deleted-logs']
    let run = createRun(c)
    const gap = runQuery(c, run, 'SELECT * FROM v$archive_gap')
    expect(gap.result.rows).toHaveLength(1)
    expect(gap.added).toContain('gc-gap')
    run = advanceRun(c, gap.run, 120)
    expect(runConsoleQuery(c, run.state, 'SELECT * FROM v$archive_gap').result.rows).toHaveLength(1)
    const logs = runQuery(c, run, "SELECT sequence#, deleted FROM v$archived_log WHERE deleted = 'YES'")
    expect(logs.added).toContain('gc-deleted')
  })

  it('Data Guard case B: SYNC commit time comes from the WAN round trip', () => {
    const c = caseById['dg-slow-commits-sync']
    const run = createRun(c)
    expect(run.state.dg!.lastCommitMs).toBeCloseTo(1 + 2 * 38 + 0.5, 1)
    const ev = runQuery(c, run, 'SELECT event, average_wait FROM v$system_event ORDER BY time_waited DESC')
    expect(ev.added).toEqual(expect.arrayContaining(['gb-wait', 'gb-syncwait']))
  })

  it('RAC case A: gc buffer busy waits lead the cluster waits; node2 stays healthy', () => {
    const c = caseById['rac-slower-after-node2']
    const run = createRun(c)
    const ev = runQuery(c, run, "SELECT inst_id, event, total_waits, average_wait FROM gv$system_event WHERE event LIKE 'gc%'")
    expect(ev.added).toContain('ra-waits')
    expect(ev.result.rows?.some((r) => r[1] === 'gc buffer busy acquire')).toBe(true)
    const v = runConsoleQuery(c, run.state, 'SELECT event, total_waits FROM v$system_event')
    expect(v.result.message).toContain('only the instance you are connected to')
    const later = advanceRun(c, run, 30)
    expect(later.state.rac!.stats.icBlocks).toBeGreaterThan(run.state.rac!.stats.icBlocks)
  })

  it('RAC case B: the clusterware alert log shows the CSS eviction; crsctl only allows read-only commands', () => {
    const c = caseById['rac-node2-reboots-night']
    const run = createRun(c)
    expect(run.state.rac!.nodes.every((n) => n.state === 'UP')).toBe(true)
    const alert = runQuery(c, run, 'show alert log')
    expect(alert.result.text?.join('\n')).toContain('CRS-1607')
    expect(alert.added).toContain('rb-crs')
    const res = runQuery(c, run, 'crsctl stat res -t')
    expect(res.added).toContain('rb-healthy')
    expect(runConsoleQuery(c, run.state, 'srvctl relocate service -d orcl -s OLTP -i orcl1 -t orcl2').result.error).toBe(true)
  })

  it('RAC case C: node1 is down, orcl2 is open and the VIP has failed over', () => {
    const c = caseById['rac-connections-lost']
    const run = createRun(c)
    const inst = runQuery(c, run, 'SELECT inst_id, instance_name, status FROM gv$instance')
    expect(inst.result.rows).toEqual([['2', 'orcl2', 'OPEN']])
    expect(run.state.rac!.nodes[0].vipHost).toBe(2)
    expect(run.state.rac!.sessions.filter((x) => x.via === 'host').every((x) => x.status === 'HUNG')).toBe(true)
  })
})

import type { Case, CaseState, InspectInfo } from '../engine/caseTypes'
import type { CameraTarget } from '../types'
import { inspectSession, inspectSessions } from '../engine/caseEngine'
import { sessionRows } from '../engine/caseViews'
import { replayLockActions } from '../simulation/lockSimulator'
import { dgCases } from './dgCases'
import { racCases } from './racCases'
import { getUndoSimulation, type UndoLabSettings } from '../simulation/undoSimulator'

/**
 * Troubleshooting cases. Each case is data: the symptom, the starting state of the
 * simulators, the sessions, the clues, the answer options and the hints. The few
 * functions in here only read the case state to fill an Inspect popup.
 * To add a case, append an object to `cases` below; nothing else needs to change.
 */

/** Starting viewpoints. */
const SESSIONS_VIEW = { position: [2.5, 10.5, 19], lookAt: [2, 6.2, 0] } satisfies CameraTarget
const REDO_VIEW = { position: [4, 7, 21], lookAt: [-2.5, 1.5, 0] } satisfies CameraTarget

const TRACE_DIR = '/u01/app/oracle/diag/rdbms/orcl/ORCL/trace'

// ═════════════════════════════ Case 1 ═════════════════════════════
// Session A changed row 7839 before lunch and never committed. Lock simulator time 0 = that UPDATE.

const case1: Case = {
  id: 'order-screen-hanging',
  title: 'The order screen is hanging',
  difficulty: 'Beginner',
  relatedModule: 'locks',
  symptom: {
    reporter: 'Sales team',
    time: '10:42 AM',
    message: 'The order screen is hanging. No error, it just spins. It started about five minutes ago and now three of us are stuck.',
  },
  clockStart: '2026-12-14 10:42:00',
  scene: { hostScenarioId: 'lock-lab', show: ['otherSessions'], camera: SESSIONS_VIEW },
  initialState: {
    lockSim: replayLockActions([
      { type: 'update', s: 'A', row: '7839', value: 5500 },
      { type: 'tick', seconds: 2280 },
      { type: 'update', s: 'B', row: '7839', value: 5200 },
      { type: 'tick', seconds: 140 },
      { type: 'update', s: 'C', row: '7839', value: 5350 },
      { type: 'tick', seconds: 95 },
    ]),
  },
  sessions: [
    { key: 'jsmith', sid: 142, serial: 30871, username: 'JSMITH', program: 'OrderEntry.exe', machine: 'SALES\\PC-0417', lock: 'A', component: 'sessionA', sqlText: 'UPDATE emp SET sal = 5500 WHERE empno = 7839   (no COMMIT yet)' },
    { key: 'app1', sid: 187, serial: 11903, username: 'ORDERS_APP', program: 'JDBC Thin Client', machine: 'appsrv01', lock: 'B', component: 'sessionB', sqlId: '9babjv8yq8ru3', sqlText: 'UPDATE emp SET sal = :1 WHERE empno = :2' },
    { key: 'app2', sid: 203, serial: 4471, username: 'ORDERS_APP', program: 'JDBC Thin Client', machine: 'appsrv01', lock: 'C', component: 'sessionC', sqlId: '9babjv8yq8ru3', sqlText: 'UPDATE emp SET sal = :1 WHERE empno = :2' },
    { key: 'app3', sid: 219, serial: 28140, username: 'ORDERS_APP', program: 'JDBC Thin Client', machine: 'appsrv02', lock: 'D', component: 'otherSessions', sqlId: '9babjv8yq8ru3', joinsAt: 20 },
    {
      key: 'rpt',
      sid: 77,
      serial: 51288,
      username: 'REPORTS',
      program: 'rptsrv.exe',
      machine: 'rptsrv02',
      component: 'otherSessions',
      status: 'ACTIVE',
      event: 'db file scattered read',
      waitClass: 'User I/O',
      secondsInWait: 0,
      cpuPct: 96,
      sqlId: 'f3yfg50ga0r8n',
      sqlText: 'SELECT region, SUM(amount) FROM sales_history GROUP BY region',
    },
  ],
  data: {
    systemEvents: [
      { event: 'db file sequential read', waitClass: 'User I/O', perSec: 95, avgMs: 0.6, totalAtStart: 14_200_000 },
      { event: 'db file scattered read', waitClass: 'User I/O', perSec: 38, avgMs: 1.6, totalAtStart: 2_900_000 },
      { event: 'log file sync', waitClass: 'Commit', perSec: 11, avgMs: 0.9, totalAtStart: 1_800_000 },
      { event: 'enq: TX - row lock contention', waitClass: 'Application', perSec: 0, avgMs: 2900, totalAtStart: 37 },
      { event: 'log file parallel write', waitClass: 'System I/O', perSec: 13, avgMs: 0.5, totalAtStart: 2_050_000 },
    ],
    sysmetric: [
      { name: 'Host CPU Utilization (%)', value: 41.3, unit: '% Busy/(Idle+Busy)' },
      { name: 'Average Active Sessions', value: 3.9, unit: 'Active Sessions' },
      { name: 'User Commits Per Sec', value: 9.6, unit: 'Commits Per Second' },
      { name: 'Buffer Cache Hit Ratio', value: 97.8, unit: '% (LogRead - PhyRead)/LogRead' },
    ],
  },
  timeline: [
    { at: 20, lockActions: [{ type: 'update', s: 'D', row: '7839', value: 5600 }], join: ['app3'], message: 'Another sales rep calls: their order screen just froze too.' },
    { at: 75, message: 'The sales manager asks for an update: orders are piling up.' },
  ],
  inspectables: {
    sessionA: (s) => inspectSession(case1, s, 'jsmith', ['c1-idle']),
    sessionB: (s) => inspectSession(case1, s, 'app1', ['c1-blocked']),
    sessionC: (s) => inspectSession(case1, s, 'app2', ['c1-blocked']),
    otherSessions: (s) => inspectSessions(case1, s, ['app3', 'rpt'], ['c1-cpu']),
    tableShelf: {
      title: 'EMP data block (buffer cache)',
      subtitle: 'Block header and row directory',
      rows: [
        ['ITL slots', '3 (1 in use)'],
        ['ITL slot 1', 'transaction 0x0009.014.000012c7, not committed'],
        ['Row 7839 lock byte', '1 (points to ITL slot 1)'],
        ['Other rows', 'lock byte 0'],
      ],
      clues: ['c1-itl'],
    },
    row7839: { title: 'EMP row 7839 (KING)', rows: [['Lock byte', '1 → ITL slot 1 (open transaction)'], ['SAL in block', '5500 (uncommitted)'], ['Committed SAL', '5000']], clues: ['c1-itl'] },
  },
  consoleQueries: {
    'v$session': {
      rowClues: [
        { clue: 'c1-blocked', column: 'EVENT', equals: 'enq: TX - row lock contention' },
        { clue: 'c1-idle', column: 'SID', equals: '142' },
        { clue: 'c1-cpu', column: 'SID', equals: '77' },
      ],
    },
    'v$lock': { rowClues: [{ clue: 'c1-txlock', column: 'BLOCK', equals: '1' }] },
    'v$sysmetric': { clues: ['c1-hostcpu'] },
    alert: { clues: ['c1-noerror'] },
  },
  clues: [
    { id: 'c1-blocked', text: "Order sessions (SID 187, 203, …) wait on 'enq: TX - row lock contention' with BLOCKING_SESSION = 142.", isKey: true, isRedHerring: false },
    { id: 'c1-idle', text: "SID 142 (JSMITH, OrderEntry.exe) is INACTIVE on 'SQL*Net message from client', idle for more than 38 minutes, with an open transaction.", isKey: true, isRedHerring: false },
    { id: 'c1-txlock', text: 'V$LOCK: SID 142 holds a TX lock in mode 6 with BLOCK = 1; the order sessions REQUEST mode 6 on the same TX.', isKey: true, isRedHerring: false },
    { id: 'c1-itl', text: "EMP row 7839's lock byte points to ITL slot 1: a transaction that has not committed.", isKey: false, isRedHerring: false },
    { id: 'c1-cpu', text: 'SID 77 (REPORTS, rptsrv.exe) is ACTIVE and using about 96% of one CPU core.', isKey: false, isRedHerring: true },
    { id: 'c1-hostcpu', text: 'Host CPU is 41% busy: there is CPU headroom.', isKey: false, isRedHerring: false },
    { id: 'c1-noerror', text: 'Alert log: no errors this morning.', isKey: false, isRedHerring: false },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'An uncommitted transaction in an idle session holds the row lock, and the order sessions are queued behind it' },
    { id: 'd2', text: 'The reporting session uses all the CPU and slows everyone down' },
    { id: 'd3', text: 'Oracle escalated the row locks to a table lock on EMP' },
    { id: 'd4', text: 'A deadlock between the order sessions' },
    { id: 'd5', text: 'The buffer cache is too small, so the updates wait for disk reads' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: "Ask JSMITH to COMMIT or ROLLBACK. If they can't be reached, kill SID 142 (ALTER SYSTEM KILL SESSION '142,30871'): its transaction is rolled back and the lock is released" },
    { id: 'f2', text: 'Kill the reporting session, SID 77' },
    { id: 'f3', text: 'Kill the waiting order sessions 187 and 203' },
    { id: 'f4', text: 'Restart the database' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Keep transactions short: commit right after the change, and add an idle timeout in the app (or a Resource Manager MAX_IDLE_BLOCKER_TIME)' },
    { id: 'p2', text: 'Run reports only outside business hours' },
    { id: 'p3', text: 'Raise INITRANS on EMP so more transactions fit in the block' },
    { id: 'p4', text: 'Add CPUs to the server' },
  ],
  correctPreventionId: 'p1',
  hints: [
    '"It just spins" with no error usually means the sessions are waiting, not failing. Find out what the order sessions are waiting on.',
    'V$SESSION has a BLOCKING_SESSION column. Look at the waiting sessions, then look at the session they point to.',
    'SID 142 is INACTIVE (its user is not doing anything) but its open transaction holds the TX lock on row 7839 (BLOCK = 1 in V$LOCK).',
  ],
  parSteps: 4,
  replayScenarioId: 'blocking',
  replayOptions: { lockRelease: 'kill' },
  explanation:
    "JSMITH updated EMP 7839 in the order entry tool at about 10:04 and went to lunch without committing. The UPDATE took a TX lock on the row (lock byte → ITL slot) and a TM lock in row-exclusive mode on EMP. Every order session that updates the same row queues behind it on 'enq: TX - row lock contention', first come first served. JSMITH's session shows INACTIVE because it is waiting for its client, yet the lock stays until COMMIT or ROLLBACK: Oracle never releases a row lock on a timer and never escalates it. The reporting session's high CPU is real but unrelated: plain queries take no row locks and block nobody.",
  dbaSql: [
    'SELECT sid, serial#, username, status, event, blocking_session, seconds_in_wait\n  FROM v$session WHERE blocking_session IS NOT NULL;',
    'SELECT sid, serial#, username, status, last_call_et, machine, program\n  FROM v$session WHERE sid = 142;',
    'SELECT sid, type, id1, id2, lmode, request, ctime, block\n  FROM v$lock WHERE block = 1 OR request > 0;',
    "ALTER SYSTEM KILL SESSION '142,30871' IMMEDIATE;  -- only if the user can't commit or roll back",
  ],
}

// ═════════════════════════════ Case 2 ═════════════════════════════

/** Fed to the undo ring simulator (same model as the Undo Lab): small ring, heavy batch, long query. */
const CASE2_UNDO: UndoLabSettings = { ringSize: 4, retention: 900, queryDuration: 1800, otherTxns: 12, autoextend: false, guarantee: false }

function undoRingInspect(s: CaseState): InspectInfo {
  const u = s.undoSim!
  const sim = getUndoSimulation(u.settings)
  const stolen = sim.frames.filter((f) => f.slots.some((x) => x.justOverwritten)).length
  return {
    title: `Undo tablespace ${u.tablespace}`,
    subtitle: 'Undo extents during last night’s batch window',
    rows: [
      ['Size', `${(u.sizeMb / 1024).toFixed(1)} GB (fixed)`],
      ['Used', `${u.usedPct}%`],
      ['AUTOEXTENSIBLE', u.autoextend ? 'YES' : 'NO'],
      ['UNDO_RETENTION', `${u.undoRetention} s`],
      ['RETENTION', u.guarantee ? 'GUARANTEE' : 'NOGUARANTEE'],
      ['Unexpired extents reused (simulated batch)', `${stolen}`],
      ['Simulation outcome for the report', sim.outcome === 'ora-01555' ? 'before image overwritten → ORA-01555' : 'before image kept'],
    ],
    lines: ['The ring wrapped several times while the report ran: new transactions reused unexpired undo.'],
    clues: ['c2-nogrow', 'c2-ring'],
    tone: 'warning',
  }
}

const case2: Case = {
  id: 'nightly-report-01555',
  title: 'Nightly report fails with ORA-01555',
  difficulty: 'Beginner',
  relatedModule: 'undo',
  symptom: {
    reporter: 'Finance team',
    time: '08:15 AM',
    message: 'The nightly sales report failed again. It ran for almost two hours and then died. Third time this week.',
    errorText: 'ORA-01555: snapshot too old: rollback segment number 9 with name "_SYSSMU9_2847123546$" too small',
  },
  clockStart: '2026-12-14 08:15:00',
  scene: { hostScenarioId: 'snapshot-too-old' },
  initialState: {
    undoSim: {
      settings: CASE2_UNDO,
      tablespace: 'UNDOTBS1',
      sizeMb: 2048,
      usedPct: 100,
      autoextend: false,
      maxSizeMb: 2048,
      undoRetention: 900,
      guarantee: false,
      tunedRetention: 2700,
      undoBlocksPer10Min: 52_000,
      txnPer10Min: 48_000,
      longQuery: { startedMinAgo: 435, ranSeconds: 7080, sqlId: '7h35uxf5uhmm1', failed: true },
    },
  },
  sessions: [
    { key: 'rpt', sid: 58, serial: 9021, username: 'FIN_RPT', program: 'sqlplus@rptsrv01', machine: 'rptsrv01', component: 'sessionA', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 18_986, waitGrows: true, sqlId: '7h35uxf5uhmm1', sqlText: 'SELECT … FROM sales s JOIN order_lines l … (nightly sales report, last run 01:00:12 → 02:58:12)' },
    { key: 'oltp1', sid: 133, serial: 771, username: 'ORDERS_APP', program: 'JDBC Thin Client', machine: 'appsrv01', component: 'otherSessions', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 3, waitGrows: false },
    { key: 'oltp2', sid: 151, serial: 6402, username: 'ORDERS_APP', program: 'JDBC Thin Client', machine: 'appsrv02', component: 'otherSessions', status: 'ACTIVE', event: 'db file sequential read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 4 },
  ],
  data: {
    parameters: { undo_retention: '900', undo_tablespace: 'UNDOTBS1', undo_management: 'AUTO' },
    dataFiles: [
      { file: '/u02/oradata/ORCL/system01.dbf', tablespace: 'SYSTEM', mb: 1024, autoextensible: 'YES', maxMb: 32767 },
      { file: '/u02/oradata/ORCL/sysaux01.dbf', tablespace: 'SYSAUX', mb: 3072, autoextensible: 'YES', maxMb: 32767 },
      { file: '/u02/oradata/ORCL/undotbs01.dbf', tablespace: 'UNDOTBS1', mb: 2048, autoextensible: 'NO', maxMb: 0 },
      { file: '/u02/oradata/ORCL/users01.dbf', tablespace: 'USERS', mb: 30720, autoextensible: 'YES', maxMb: 32767 },
    ],
    alertLog: [
      '2026-12-14T02:58:12.418000+00:00',
      'ORA-01555 caused by SQL statement below (SQL ID: 7h35uxf5uhmm1, Query Duration=7080 sec, SCN: 0x00000000a1b2c3d4):',
      'SELECT r.region, SUM(l.amount) FROM sales s JOIN order_lines l ON l.sale_id = s.sale_id …',
      '2026-12-14T04:05:31.102000+00:00',
      'BATCH_LOAD: job completed (1,912,400 rows updated)',
    ],
    sysmetric: [
      { name: 'User Commits Per Sec', value: 6.1, unit: 'Commits Per Second' },
      { name: 'Host CPU Utilization (%)', value: 12.4, unit: '% Busy/(Idle+Busy)' },
      { name: 'Average Active Sessions', value: 0.7, unit: 'Active Sessions' },
    ],
  },
  inspectables: {
    undoTablespace: undoRingInspect,
    sessionA: (s) => ({ ...inspectSession(case2, s, 'rpt'), lines: ['Scheduler log: FIN_NIGHTLY_REPORT started 01:00:12, failed 02:58:12 (7080 s): ORA-01555'], clues: ['c2-job'] }),
    sessionB: {
      title: 'Batch job BATCH_LOAD (finished)',
      subtitle: 'Scheduler job run details',
      rows: [
        ['Ran', '00:30:05 → 04:05:31'],
        ['Rows updated', '1,912,400 (SALES and ORDER_LINES)'],
        ['Commit interval', 'every 50 rows (≈ 80 commits per second)'],
      ],
      clues: ['c2-batch'],
    },
    otherSessions: (s) => inspectSessions(case2, s, ['oltp1', 'oltp2']),
    dataFiles: {
      title: 'Datafiles',
      rows: [
        ['USERS', '30 GB used of 32 GB MAXSIZE (91%), AUTOEXTENSIBLE YES'],
        ['SYSAUX', '3 GB, 64% used'],
      ],
      clues: ['c2-users'],
    },
  },
  consoleQueries: {
    'v$undostat': { rowClues: [{ clue: 'c2-undostat', column: 'SSOLDERRCNT', equals: '1' }] },
    'v$parameter': { rowClues: [{ clue: 'c2-retention', column: 'NAME', equals: 'undo_retention' }] },
    dba_data_files: { rowClues: [{ clue: 'c2-nogrow', column: 'TABLESPACE_NAME', equals: 'UNDOTBS1' }] },
    alert: { clues: ['c2-alert'] },
  },
  clues: [
    { id: 'c2-alert', text: 'Alert log 02:58: ORA-01555 caused by SQL ID 7h35uxf5uhmm1, Query Duration=7080 sec.', isKey: true, isRedHerring: false },
    { id: 'c2-undostat', text: 'V$UNDOSTAT (01:00–03:00): MAXQUERYLEN climbs to 7080 s while TUNED_UNDORETENTION stays around 2700 s; SSOLDERRCNT = 1 in the 02:50 interval.', isKey: true, isRedHerring: false },
    { id: 'c2-nogrow', text: 'UNDOTBS1 is a fixed 2 GB datafile (AUTOEXTENSIBLE = NO), 100% used during the batch.', isKey: true, isRedHerring: false },
    { id: 'c2-ring', text: 'During the batch the undo ring wrapped: unexpired undo extents were reused by new transactions.', isKey: false, isRedHerring: false },
    { id: 'c2-retention', text: 'UNDO_RETENTION = 900 s and the undo tablespace has no RETENTION GUARANTEE.', isKey: false, isRedHerring: false },
    { id: 'c2-batch', text: 'BATCH_LOAD (00:30–04:05) updated 1.9 million rows, committing every 50 rows.', isKey: false, isRedHerring: false },
    { id: 'c2-job', text: 'The report job ran from 01:00:12 and failed at 02:58:12, after 7080 seconds.', isKey: false, isRedHerring: false },
    { id: 'c2-users', text: 'The USERS tablespace is 91% full.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Undo the report needed was overwritten: the undo tablespace is too small for the batch load (no autoextend, low retention) to keep undo for a 2-hour query' },
    { id: 'd2', text: 'The report was blocked by row locks held by the batch job' },
    { id: 'd3', text: 'The USERS tablespace is almost full' },
    { id: 'd4', text: 'The report hit a deadlock with the batch job' },
    { id: 'd5', text: 'The batch job did not commit often enough' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Rerun the report now, outside the batch window, when nothing is overwriting the undo it needs' },
    { id: 'f2', text: 'Restore the database from last night’s backup' },
    { id: 'f3', text: 'Add a datafile to the USERS tablespace and rerun' },
    { id: 'f4', text: 'Kill all sessions and restart the instance' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Size undo for the longest query: bigger UNDOTBS1 or AUTOEXTEND, UNDO_RETENTION above the report time (optionally RETENTION GUARANTEE), and tune or reschedule the report' },
    { id: 'p2', text: 'Make the batch commit after every row' },
    { id: 'p3', text: 'Increase the buffer cache' },
    { id: 'p4', text: 'Switch the database to manual undo management' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'ORA-01555 is about undo, not about locks or data space. How long did the report run, and how long was undo being kept?',
    "Compare MAXQUERYLEN with TUNED_UNDORETENTION in V$UNDOSTAT around 01:00–03:00, and check whether the undo datafile can grow.",
    'The 7080-second query needed undo older than the ~2700 s that a fixed 2 GB undo tablespace could keep while the batch was writing heavily.',
  ],
  parSteps: 4,
  replayScenarioId: 'snapshot-too-old',
  replayUndoLab: CASE2_UNDO,
  explanation:
    "The report reads a consistent snapshot as of 01:00. As the batch job changes and commits rows, the report rebuilds the old versions from undo (consistent read). Committed undo becomes UNEXPIRED and Oracle tries to keep it for the tuned retention, but UNDOTBS1 is a fixed 2 GB with no autoextend, so under the heavy batch load the tuned retention was only about 2700 s. Once the space ran out, new transactions reused the oldest unexpired undo, including the before images the report still needed. At 02:58 the report could not rebuild a block as of its snapshot SCN and failed with ORA-01555. The full USERS tablespace has nothing to do with it.",
  dbaSql: [
    'SELECT begin_time, end_time, undoblks, txncount, maxquerylen, tuned_undoretention, ssolderrcnt, nospaceerrcnt\n  FROM v$undostat ORDER BY begin_time;',
    "SELECT file_name, bytes/1024/1024 mb, autoextensible, maxbytes/1024/1024 max_mb\n  FROM dba_data_files WHERE tablespace_name = 'UNDOTBS1';",
    "SELECT name, value FROM v$parameter WHERE name LIKE 'undo%';",
    "ALTER DATABASE DATAFILE '/u02/oradata/ORCL/undotbs01.dbf' AUTOEXTEND ON MAXSIZE 16G;\nALTER SYSTEM SET undo_retention = 7800;",
  ],
}

// ═════════════════════════════ Case 3 ═════════════════════════════

const case3: Case = {
  id: 'random-ora-00060',
  title: 'Random ORA-00060 in the app',
  difficulty: 'Intermediate',
  relatedModule: 'locks',
  symptom: {
    reporter: 'Application support',
    time: '2:05 PM',
    message: 'Our two batch jobs (PriceSync and CommissionCalc) fail now and then with a deadlock error. It happened at 11:52 and 13:21 today. Is the database broken?',
    errorText: 'ORA-00060: deadlock detected while waiting for resource',
  },
  clockStart: '2026-12-14 14:05:00',
  scene: { hostScenarioId: 'lock-lab', camera: SESSIONS_VIEW },
  initialState: {
    // The 13:21 deadlock, replayed through the simulator: A waits first, so its check finds the cycle first.
    lockSim: replayLockActions([
      { type: 'update', s: 'A', row: '7369', value: 820 },
      { type: 'update', s: 'B', row: '7902', value: 3090 },
      { type: 'update', s: 'A', row: '7902', value: 3100 },
      { type: 'update', s: 'B', row: '7369', value: 810 },
      { type: 'tick', seconds: 3.2 },
      { type: 'rollback', s: 'A' },
      { type: 'commit', s: 'B' },
      { type: 'tick', seconds: 2600 },
    ]),
  },
  sessions: [
    { key: 'price', sid: 131, serial: 4402, username: 'BATCH', program: 'java@batchsrv01 (PriceSync)', machine: 'batchsrv01', lock: 'A', component: 'sessionA', sqlText: 'UPDATE emp SET sal = sal * :1 WHERE empno = :2   -- loops 7369 … then 7902' },
    { key: 'comm', sid: 148, serial: 1983, username: 'BATCH', program: 'java@batchsrv01 (CommissionCalc)', machine: 'batchsrv01', lock: 'B', component: 'sessionB', sqlText: 'UPDATE emp SET sal = sal + :1 WHERE empno = :2   -- loops 7902 … then 7369' },
    { key: 'oltp', sid: 166, serial: 512, username: 'HR_APP', program: 'JDBC Thin Client', machine: 'appsrv01', lock: 'C', component: 'sessionC', idleOffset: 0 },
  ],
  data: {
    systemEvents: [
      { event: 'db file sequential read', waitClass: 'User I/O', perSec: 110, avgMs: 0.7, totalAtStart: 16_900_000 },
      { event: 'log file sync', waitClass: 'Commit', perSec: 12, avgMs: 0.9, totalAtStart: 1_950_000 },
      { event: 'enq: TX - row lock contention', waitClass: 'Application', perSec: 0, avgMs: 3010, totalAtStart: 14 },
      { event: 'db file scattered read', waitClass: 'User I/O', perSec: 7, avgMs: 1.5, totalAtStart: 980_000 },
    ],
    alertLog: [
      '2026-12-14T11:52:40.218000+00:00',
      'ORA-00060: Deadlock detected. See Note 60.1 at My Oracle Support for Troubleshooting ORA-60 Errors. More info in file',
      `${TRACE_DIR}/ORCL_ora_19877.trc.`,
      '2026-12-14T13:21:07.512000+00:00',
      'ORA-00060: Deadlock detected. See Note 60.1 at My Oracle Support for Troubleshooting ORA-60 Errors. More info in file',
      `${TRACE_DIR}/ORCL_ora_23451.trc.`,
    ],
    traceFile: {
      name: `${TRACE_DIR}/ORCL_ora_23451.trc`,
      lines: [
        '*** 2026-12-14T13:21:07.509+00:00',
        'DEADLOCK DETECTED ( ORA-00060 )',
        '[Transaction Deadlock]',
        'The following deadlock is not an ORACLE error. It is a',
        'deadlock due to user error in the design of an application',
        'or from issuing incorrect ad-hoc SQL. The following',
        'information may aid in determining the deadlock:',
        '',
        'Deadlock graph:',
        '                                          ------------Blocker(s)-----------  ------------Waiter(s)------------',
        'Resource Name                             process session holds waits serial  process session holds waits serial',
        'TX-00070014-000012C7-00000000-00000000         38     148     X        1983      41     131           X   4402',
        'TX-00080015-0000133A-00000000-00000000         41     131     X        4402      38     148           X   1983',
        '',
        'Rows waited on:',
        '  Session 131: obj - rowid = 00011E2D - AAAR4tAAHAAAACXAAM  (EMP, empno 7902)',
        '  Session 148: obj - rowid = 00011E2D - AAAR4tAAHAAAACXAAA  (EMP, empno 7369)',
        '',
        '----- Information for waiting sessions -----',
        'Session 131 (PriceSync):  current SQL: UPDATE emp SET sal = sal * :1 WHERE empno = :2   (:2 = 7902, after 7369)',
        'Session 148 (CommissionCalc): current SQL: UPDATE emp SET sal = sal + :1 WHERE empno = :2   (:2 = 7369, after 7902)',
        '',
        'The statement of session 131 was rolled back (ORA-00060). Both sessions stayed connected.',
      ],
    },
  },
  timeline: [
    { at: 40, lockActions: [{ type: 'update', s: 'A', row: '7369', value: 840 }, { type: 'update', s: 'B', row: '7902', value: 3150 }] },
    { at: 42, lockActions: [{ type: 'update', s: 'A', row: '7902', value: 3170 }] },
    { at: 43, lockActions: [{ type: 'update', s: 'B', row: '7369', value: 830 }] },
    { at: 47, message: 'Application support: it just happened again, PriceSync logged ORA-00060 a few seconds ago.' },
    { at: 50, lockActions: [{ type: 'rollback', s: 'A' }] },
    { at: 55, lockActions: [{ type: 'commit', s: 'B' }] },
  ],
  inspectables: {
    sessionA: (s) => {
      const err = s.lockSim?.sessions.A.lastError
      return { ...inspectSession(case3, s, 'price'), lines: [err ? `Last error: ${err.message} (statement rolled back, session still connected)` : 'Last error: none since 13:21'], clues: ['c3-victim'] }
    },
    sessionB: (s) => inspectSession(case3, s, 'comm'),
    sessionC: (s) => inspectSession(case3, s, 'oltp'),
    tableShelf: { title: 'EMP data block', rows: [['ITL slots', '3'], ['Rows touched by both batch jobs', '7369 and 7902']], clues: ['c3-rows'] },
  },
  consoleQueries: {
    alert: { clues: ['c3-alert'] },
    trace: { clues: ['c3-graph', 'c3-order'] },
    'v$system_event': { clues: ['c3-io'] },
    'v$session': { clues: ['c3-now'] },
  },
  clues: [
    { id: 'c3-alert', text: "Alert log: 'ORA-00060: Deadlock detected' at 11:52 and 13:21, each naming a trace file (ORCL_ora_23451.trc).", isKey: true, isRedHerring: false },
    { id: 'c3-graph', text: 'Trace file deadlock graph: SID 131 holds a TX lock (X) and waits for SID 148’s TX, while SID 148 holds a TX (X) and waits for SID 131’s TX.', isKey: true, isRedHerring: false },
    { id: 'c3-order', text: 'Trace file: PriceSync (131) updates EMP 7369 then 7902; CommissionCalc (148) updates 7902 then 7369.', isKey: true, isRedHerring: false },
    { id: 'c3-victim', text: 'After ORA-00060 the PriceSync session stayed connected; only its last statement failed.', isKey: false, isRedHerring: false },
    { id: 'c3-rows', text: 'Both batch jobs change the same EMP rows (7369 and 7902).', isKey: false, isRedHerring: false },
    { id: 'c3-now', text: 'Right now neither batch session is waiting on a lock.', isKey: false, isRedHerring: false },
    { id: 'c3-io', text: "The biggest wait event since startup is 'db file sequential read'.", isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Application deadlock: the two jobs lock the same rows in opposite order' },
    { id: 'd2', text: 'Oracle kills one of the sessions whenever lock waits take too long' },
    { id: 'd3', text: 'Oracle escalated the row locks to a table lock' },
    { id: 'd4', text: 'Slow disk I/O makes the jobs time out' },
    { id: 'd5', text: 'An unindexed foreign key on EMP' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Nothing to clean up in the database: Oracle already rolled back the failed statement. The job must catch ORA-00060, ROLLBACK its transaction and retry' },
    { id: 'f2', text: 'Kill both batch sessions whenever it happens' },
    { id: 'f3', text: 'Restart the instance to clear the locks' },
    { id: 'f4', text: 'Raise the deadlock timeout parameter' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Make every job lock rows in the same order (for example ORDER BY empno, the primary key) and keep transactions short' },
    { id: 'p2', text: 'Run both jobs with SELECT … FOR UPDATE NOWAIT' },
    { id: 'p3', text: 'Add more ITL slots to EMP' },
    { id: 'p4', text: 'Make the undo tablespace bigger' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'ORA-00060 always leaves a trail: the alert log names a trace file.',
    "Open the trace file and read the 'Deadlock graph': who holds what, and who waits for whom?",
    'Each job holds one row and wants the other’s. They touch 7369 and 7902 in opposite order. Fix the order in the application.',
  ],
  parSteps: 3,
  replayScenarioId: 'deadlock',
  explanation:
    "Each job updates EMP 7369 and 7902 in one transaction, but in opposite order. When they overlap, PriceSync holds 7369 and waits for 7902 while CommissionCalc holds 7902 and waits for 7369: a cycle in the wait-for graph. A waiting session checks for deadlocks after about 3 seconds; the first one to find the cycle gets ORA-00060 and only its current statement is rolled back. Its transaction and its other locks stay and the session is not disconnected, so the application must roll back (or commit) and retry. Oracle writes the deadlock graph to a trace file and a line to the alert log. Locking rows in a consistent order removes the cycle.",
  dbaSql: [
    "-- ADRCI or the alert log: find 'ORA-00060' and the trace file name\nSELECT originating_timestamp, message_text FROM v$diag_alert_ext\n WHERE message_text LIKE '%ORA-00060%' ORDER BY originating_timestamp;",
    "-- then read the 'Deadlock graph' section of the trace file",
    'SELECT sid, serial#, username, program, event, blocking_session FROM v$session WHERE username = \'BATCH\';',
  ],
}

// ═════════════════════════════ Case 4 ═════════════════════════════

const ORDERS_ID = 88412
const CUSTOMERS_ID = 88401

const case4: Case = {
  id: 'delete-customer-freeze',
  title: 'Deleting a customer freezes the order system',
  difficulty: 'Advanced',
  relatedModule: 'locks',
  symptom: {
    reporter: 'Customer service',
    time: '4:20 PM',
    message: 'Since Maria deleted an old customer a couple of minutes ago, nobody can save new orders. The screen just hangs. The delete hasn’t finished either.',
  },
  clockStart: '2026-12-14 16:20:00',
  scene: { hostScenarioId: 'lock-lab', show: ['otherSessions'], hide: ['tableShelf', 'row7369', 'row7499', 'row7839', 'row7902'], camera: SESSIONS_VIEW },
  initialState: {},
  sessions: [
    { key: 'del', sid: 95, serial: 21877, username: 'CS_ADMIN', program: 'CustomerAdmin.exe', machine: 'CS\\PC-0233', component: 'sessionA', status: 'ACTIVE', event: 'enq: TM - contention', waitClass: 'Application', secondsInWait: 140, waitGrows: true, blockingSid: 112, sqlId: 'b6usrg82hwsa3', sqlText: 'DELETE FROM customers WHERE customer_id = 1042' },
    { key: 'ins1', sid: 112, serial: 6620, username: 'ORDERS_APP', program: 'OrderWeb (JDBC)', machine: 'websrv01', component: 'sessionB', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 212, waitGrows: true, sqlText: 'INSERT INTO orders (order_id, customer_id, …) VALUES (:1, :2, …)   -- not committed yet (payment page open)' },
    { key: 'ins2', sid: 118, serial: 3051, username: 'ORDERS_APP', program: 'OrderWeb (JDBC)', machine: 'websrv01', component: 'sessionC', status: 'ACTIVE', event: 'enq: TM - contention', waitClass: 'Application', secondsInWait: 96, waitGrows: true, blockingSid: 95, sqlId: '4ztz048yfq32s', sqlText: 'INSERT INTO orders (order_id, customer_id, …) VALUES (:1, :2, …)' },
    { key: 'ins3', sid: 121, serial: 911, username: 'ORDERS_APP', program: 'OrderWeb (JDBC)', machine: 'websrv02', component: 'otherSessions', status: 'ACTIVE', event: 'enq: TM - contention', waitClass: 'Application', secondsInWait: 0, waitGrows: true, blockingSid: 95, sqlId: '4ztz048yfq32s', joinsAt: 15 },
    { key: 'ins4', sid: 129, serial: 15002, username: 'ORDERS_APP', program: 'OrderWeb (JDBC)', machine: 'websrv02', component: 'otherSessions', status: 'ACTIVE', event: 'enq: TM - contention', waitClass: 'Application', secondsInWait: 0, waitGrows: true, blockingSid: 95, sqlId: '4ztz048yfq32s', joinsAt: 40 },
    { key: 'stats', sid: 140, serial: 7, username: 'SYS', program: 'oracle@dbhost01 (J002)', machine: 'dbhost01', component: 'otherSessions', status: 'ACTIVE', event: 'db file scattered read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 38, sqlText: 'dbms_stats.gather_table_stats(\'SALES\', \'SALES_HISTORY\')' },
  ],
  data: {
    objects: { ORDERS: ORDERS_ID, CUSTOMERS: CUSTOMERS_ID },
    extraLocks: [
      { sessionKey: 'ins1', type: 'TM', id1: ORDERS_ID, id2: 0, lmode: 3, request: 0, block: 1, since: 212 },
      { sessionKey: 'ins1', type: 'TX', id1: 589843, id2: 40712, lmode: 6, request: 0, block: 0, since: 212 },
      { sessionKey: 'del', type: 'TM', id1: CUSTOMERS_ID, id2: 0, lmode: 3, request: 0, block: 0, since: 140 },
      { sessionKey: 'del', type: 'TM', id1: ORDERS_ID, id2: 0, lmode: 0, request: 4, block: 0, since: 140 },
      { sessionKey: 'ins2', type: 'TM', id1: ORDERS_ID, id2: 0, lmode: 0, request: 3, block: 0, since: 96 },
      { sessionKey: 'ins3', type: 'TM', id1: ORDERS_ID, id2: 0, lmode: 0, request: 3, block: 0, since: -15 },
      { sessionKey: 'ins4', type: 'TM', id1: ORDERS_ID, id2: 0, lmode: 0, request: 3, block: 0, since: -40 },
    ],
    constraints: [
      { owner: 'SALES', constraintName: 'PK_CUSTOMERS', type: 'P', table: 'CUSTOMERS', columns: 'CUSTOMER_ID', status: 'ENABLED' },
      { owner: 'SALES', constraintName: 'PK_ORDERS', type: 'P', table: 'ORDERS', columns: 'ORDER_ID', status: 'ENABLED' },
      { owner: 'SALES', constraintName: 'FK_ORDERS_CUSTOMER', type: 'R', table: 'ORDERS', rOwner: 'SALES', rConstraint: 'PK_CUSTOMERS', columns: 'CUSTOMER_ID', status: 'ENABLED' },
      { owner: 'SALES', constraintName: 'CK_ORDERS_STATUS', type: 'C', table: 'ORDERS', columns: 'STATUS', status: 'ENABLED' },
    ],
    indexColumns: [
      { indexOwner: 'SALES', indexName: 'PK_CUSTOMERS', table: 'CUSTOMERS', column: 'CUSTOMER_ID', position: 1 },
      { indexOwner: 'SALES', indexName: 'PK_ORDERS', table: 'ORDERS', column: 'ORDER_ID', position: 1 },
      { indexOwner: 'SALES', indexName: 'IX_ORDERS_DATE', table: 'ORDERS', column: 'ORDER_DATE', position: 1 },
      { indexOwner: 'SALES', indexName: 'IX_ORDERS_DATE', table: 'ORDERS', column: 'STATUS', position: 2 },
    ],
    systemEvents: [
      { event: 'db file sequential read', waitClass: 'User I/O', perSec: 140, avgMs: 0.6, totalAtStart: 21_000_000 },
      { event: 'db file scattered read', waitClass: 'User I/O', perSec: 55, avgMs: 1.8, totalAtStart: 4_300_000 },
      { event: 'enq: TM - contention', waitClass: 'Application', perSec: 0, avgMs: 41_000, totalAtStart: 9 },
      { event: 'log file sync', waitClass: 'Commit', perSec: 15, avgMs: 0.9, totalAtStart: 2_400_000 },
    ],
  },
  timeline: [
    { at: 15, join: ['ins3'], message: 'Another agent: "my order won’t save either".' },
    { at: 40, join: ['ins4'] },
  ],
  inspectables: {
    sessionA: (s) => inspectSession(case4, s, 'del', ['c4-tm']),
    sessionB: (s) => ({ ...inspectSession(case4, s, 'ins1'), rows: [...inspectSession(case4, s, 'ins1').rows, ['Open transaction', 'yes: 1 row inserted into ORDERS, not committed']], clues: ['c4-inflight'] }),
    sessionC: (s) => inspectSession(case4, s, 'ins2', ['c4-tm']),
    otherSessions: (s) => inspectSessions(case4, s, ['ins3', 'ins4', 'stats'], ['c4-stats']),
  },
  consoleQueries: {
    'v$session': {
      rowClues: [
        { clue: 'c4-tm', column: 'EVENT', equals: 'enq: TM - contention' },
        { clue: 'c4-stats', column: 'SID', equals: '140' },
        { clue: 'c4-inflight', column: 'SID', equals: '112' },
      ],
    },
    'v$lock': { rowClues: [{ clue: 'c4-lock', column: 'REQUEST', equals: '4' }] },
    dba_constraints: { rowClues: [{ clue: 'c4-fk', column: 'CONSTRAINT_NAME', equals: 'FK_ORDERS_CUSTOMER' }] },
    dba_cons_columns: { rowClues: [{ clue: 'c4-fk', column: 'CONSTRAINT_NAME', equals: 'FK_ORDERS_CUSTOMER' }] },
    dba_ind_columns: { rowClues: [{ clue: 'c4-noidx', column: 'TABLE_NAME', equals: 'ORDERS' }] },
  },
  clues: [
    { id: 'c4-tm', text: "The DELETE (SID 95) and the new order INSERTs wait on 'enq: TM - contention': a table-level lock, not a row lock.", isKey: false, isRedHerring: false },
    { id: 'c4-lock', text: `V$LOCK: SID 95 requests a TM lock in mode 4 (share) on object ${ORDERS_ID} (ORDERS, the child table). SID 112 holds mode 3 on it; the INSERTs request mode 3 behind SID 95.`, isKey: true, isRedHerring: false },
    { id: 'c4-fk', text: 'DBA_CONSTRAINTS: FK_ORDERS_CUSTOMER on ORDERS(CUSTOMER_ID) references CUSTOMERS(PK_CUSTOMERS).', isKey: true, isRedHerring: false },
    { id: 'c4-noidx', text: 'DBA_IND_COLUMNS: no index on ORDERS has CUSTOMER_ID as a column (only ORDER_ID and ORDER_DATE, STATUS).', isKey: true, isRedHerring: false },
    { id: 'c4-inflight', text: 'SID 112 has an uncommitted INSERT into ORDERS (customer on the payment page).', isKey: false, isRedHerring: false },
    { id: 'c4-stats', text: 'SID 140 is the automatic statistics job, reading SALES_HISTORY with multiblock reads.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Unindexed foreign key: deleting the parent row needs a share (S) TM lock on all of ORDERS, so it queues behind open inserts and every new insert queues behind it' },
    { id: 'd2', text: 'Row lock contention on the deleted customer’s row' },
    { id: 'd3', text: 'A deadlock between the order sessions' },
    { id: 'd4', text: 'The statistics job has locked ORDERS' },
    { id: 'd5', text: 'Oracle escalated many row locks on ORDERS to a table lock' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Cancel the DELETE (or let SID 112 finish its order) to clear the queue, then CREATE INDEX orders_customer_ix ON orders(customer_id) ONLINE before deleting customers again' },
    { id: 'f2', text: 'Kill the statistics job (SID 140)' },
    { id: 'f3', text: 'Kill every ORDERS_APP session' },
    { id: 'f4', text: 'Disable the foreign key for good' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Index foreign key columns on child tables whose parent rows are deleted or whose keys are updated' },
    { id: 'p2', text: 'Delete customers with NOWAIT' },
    { id: 'p3', text: 'Drop the foreign key and check it in the application' },
    { id: 'p4', text: 'Raise INITRANS on ORDERS' },
  ],
  correctPreventionId: 'p1',
  hints: [
    "The wait event is not the usual row lock one. What does a 'TM' enqueue protect?",
    'Look at V$LOCK for TM requests and the object they point to, then at the constraints between CUSTOMERS and ORDERS.',
    'Deleting a parent row with an unindexed foreign key makes Oracle lock the whole child table in share mode. Check DBA_IND_COLUMNS for ORDERS.CUSTOMER_ID.',
  ],
  parSteps: 5,
  replayScenarioId: 'unindexed-fk',
  explanation:
    "ORDERS.CUSTOMER_ID references CUSTOMERS but has no index. When a CUSTOMERS row is deleted, Oracle must make sure no ORDERS row points to it, and without an index it protects that check with a share (S) TM lock on the whole ORDERS table. SID 112 has an uncommitted INSERT into ORDERS (TM row-exclusive, mode 3), so the DELETE waits on 'enq: TM - contention'. Enqueue requests are served in order, so every new INSERT that needs mode 3 queues behind the DELETE's pending share request: the order system freezes even though no row is shared. With an index on ORDERS(CUSTOMER_ID) the table lock is not needed and only the matching index entries are checked.",
  dbaSql: [
    'SELECT sid, event, blocking_session, seconds_in_wait FROM v$session WHERE event LIKE \'enq: TM%\';',
    `SELECT l.sid, l.type, o.object_name, l.lmode, l.request, l.block\n  FROM v$lock l JOIN dba_objects o ON o.object_id = l.id1 WHERE l.type = 'TM';`,
    "SELECT c.constraint_name, cc.column_name, c.r_constraint_name\n  FROM dba_constraints c JOIN dba_cons_columns cc USING (owner, constraint_name)\n WHERE c.table_name = 'ORDERS' AND c.constraint_type = 'R';",
    "SELECT index_name, column_name, column_position FROM dba_ind_columns WHERE table_name = 'ORDERS';",
    'CREATE INDEX orders_customer_ix ON orders (customer_id) ONLINE;',
  ],
}

// ═════════════════════════════ Case 5 ═════════════════════════════

const case5: Case = {
  id: 'slow-save',
  title: 'Every save takes 2-3 seconds',
  difficulty: 'Intermediate',
  relatedModule: 'commit',
  symptom: {
    reporter: 'Warehouse team',
    time: '11:10 AM',
    message: 'Every save in the stock screen takes 2 or 3 seconds since the new version went live. Before it was instant. Nothing is broken, just slow.',
  },
  clockStart: '2026-12-14 11:10:00',
  scene: { hostScenarioId: 'commit', camera: REDO_VIEW },
  initialState: {
    redo: {
      logMode: 'ARCHIVELOG',
      groups: [
        { group: 1, sequence: 8811, sizeMb: 512, members: 2, status: 'CURRENT', archived: 'NO', fill: 0.4 },
        { group: 2, sequence: 8809, sizeMb: 512, members: 2, status: 'INACTIVE', archived: 'YES', fill: 1 },
        { group: 3, sequence: 8810, sizeMb: 512, members: 2, status: 'ACTIVE', archived: 'YES', fill: 1 },
      ],
      redoMbPerSec: 3.2,
      storage: '/u02: shared SAN LUN, RAID-5, 7.2k RPM disks',
      lgwrWriteMs: 7.4,
      switchBlocked: false,
    },
  },
  sessions: [
    { key: 'w1', sid: 201, serial: 3311, username: 'WMS_APP', program: 'StockWeb (JDBC)', machine: 'wmsapp01', component: 'serverProcess', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 6, sqlId: '0w2qpuc6u2zsp', sqlText: 'INSERT INTO stock_moves (…) VALUES (…); COMMIT;   -- once per order line' },
    { key: 'w2', sid: 204, serial: 9128, username: 'WMS_APP', program: 'StockWeb (JDBC)', machine: 'wmsapp01', component: 'userProcess', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 5, sqlId: '0w2qpuc6u2zsp' },
    { key: 'w3', sid: 209, serial: 702, username: 'WMS_APP', program: 'StockWeb (JDBC)', machine: 'wmsapp02', component: 'userProcess', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 5, sqlId: '0w2qpuc6u2zsp' },
    { key: 'w4', sid: 215, serial: 4410, username: 'WMS_APP', program: 'StockWeb (JDBC)', machine: 'wmsapp02', component: 'userProcess', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 2, cpuPct: 0 },
    { key: 'w5', sid: 222, serial: 118, username: 'WMS_APP', program: 'StockWeb (JDBC)', machine: 'wmsapp01', component: 'userProcess', status: 'ACTIVE', event: 'db file sequential read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 7 },
  ],
  data: {
    systemEvents: [
      { event: 'log file sync', waitClass: 'Commit', perSec: 410, avgMs: 8.1, totalAtStart: 21_400_000 },
      { event: 'log file parallel write', waitClass: 'System I/O', perSec: 395, avgMs: 7.4, totalAtStart: 20_800_000 },
      { event: 'db file sequential read', waitClass: 'User I/O', perSec: 60, avgMs: 0.7, totalAtStart: 9_800_000 },
      { event: 'db file scattered read', waitClass: 'User I/O', perSec: 4, avgMs: 2.1, totalAtStart: 610_000 },
      { event: 'log file switch completion', waitClass: 'Configuration', perSec: 0, avgMs: 31, totalAtStart: 220 },
    ],
    sysmetric: [
      { name: 'User Commits Per Sec', value: 412.5, unit: 'Commits Per Second' },
      { name: 'User Transaction Per Sec', value: 412.5, unit: 'Transactions Per Second' },
      { name: 'Redo Generated Per Sec', value: 3_355_000, unit: 'Bytes Per Second' },
      { name: 'Buffer Cache Hit Ratio', value: 89.2, unit: '% (LogRead - PhyRead)/LogRead' },
      { name: 'Host CPU Utilization (%)', value: 31.0, unit: '% Busy/(Idle+Busy)' },
      { name: 'Average Active Sessions', value: 4.1, unit: 'Active Sessions' },
    ],
  },
  inspectables: {
    userProcess: (s) => ({
      ...inspectSessions(case5, s, ['w2', 'w3', 'w4', 'w5'], ['c5-code'], 'Warehouse app sessions'),
      rows: [['App trace of one save', '300 order lines → 300 × (INSERT + COMMIT)'], ['Average save time', '≈ 2.4 s']],
    }),
    serverProcess: (s) => inspectSession(case5, s, 'w1', ['c5-sesswait']),
    lgwr: (s) => ({
      title: 'LGWR (log writer)',
      rows: [
        ['Wait event', "'log file parallel write'"],
        ['Average write time', `${s.redo?.lgwrWriteMs ?? 0} ms`],
        ['Writes per second', '≈ 395'],
        ['Redo per write', '≈ 8.5 KB (one small commit each)'],
      ],
      clues: ['c5-lfpw'],
      tone: 'warning',
    }),
    redo1: (s) => redoGroupInspect(s, 1, ['c5-storage']),
    redo2: (s) => redoGroupInspect(s, 2, ['c5-storage']),
    redo3: (s) => redoGroupInspect(s, 3, ['c5-storage']),
    bufferCache: { title: 'Database buffer cache', rows: [['Size', '24 GB'], ['Buffer cache hit ratio', '89.2%'], ['Free buffer waits', '0']], clues: ['c5-bchr'] },
    redoBuffer: { title: 'Redo log buffer', rows: [['Size', '64 MB'], ["'log buffer space' waits", '0']] },
  },
  consoleQueries: {
    'v$system_event': { rowClues: [{ clue: 'c5-lfs', column: 'EVENT', equals: 'log file sync' }, { clue: 'c5-lfpw', column: 'EVENT', equals: 'log file parallel write' }] },
    'v$sysmetric': { rowClues: [{ clue: 'c5-commits', column: 'METRIC_NAME', equals: 'User Commits Per Sec' }, { clue: 'c5-bchr', column: 'METRIC_NAME', equals: 'Buffer Cache Hit Ratio' }] },
    'v$session': { rowClues: [{ clue: 'c5-sesswait', column: 'EVENT', equals: 'log file sync' }] },
    'v$log': { clues: ['c5-logs'] },
  },
  clues: [
    { id: 'c5-lfs', text: "Top wait event: 'log file sync' (Commit class), about 8 ms per wait.", isKey: true, isRedHerring: false },
    { id: 'c5-commits', text: 'About 412 user commits per second, equal to user transactions per second.', isKey: true, isRedHerring: false },
    { id: 'c5-lfpw', text: "LGWR's 'log file parallel write' averages 7.4 ms (redo on fast storage is usually well under 1 ms).", isKey: true, isRedHerring: false },
    { id: 'c5-storage', text: 'The online redo logs live on /u02: a shared RAID-5 LUN of 7.2k RPM disks.', isKey: false, isRedHerring: false },
    { id: 'c5-code', text: 'One save of 300 order lines runs 300 × (INSERT + COMMIT).', isKey: false, isRedHerring: false },
    { id: 'c5-sesswait', text: "Most warehouse sessions are waiting on 'log file sync' whenever you look.", isKey: false, isRedHerring: false },
    { id: 'c5-logs', text: 'Three 512 MB redo groups, switching every few minutes. No group is waiting for ARCn.', isKey: false, isRedHerring: false },
    { id: 'c5-bchr', text: 'Buffer cache hit ratio is 89%.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Commit overhead: the app commits after every row, and each commit waits for LGWR to write redo to slow storage' },
    { id: 'd2', text: 'The buffer cache is too small (low hit ratio)' },
    { id: 'd3', text: 'Row lock contention between warehouse users' },
    { id: 'd4', text: 'The redo logs are too small, so log switches stall the database' },
    { id: 'd5', text: 'A missing index on STOCK_MOVES' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Change the save routine to commit once per save (one transaction for all ~300 lines)' },
    { id: 'f2', text: 'Increase DB_CACHE_SIZE' },
    { id: 'f3', text: 'Set COMMIT_WAIT = NOWAIT for the whole database' },
    { id: 'f4', text: 'Add two more redo log groups' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Put the online redo logs on fast, dedicated low-latency storage, and size the groups so switches stay at a few per hour' },
    { id: 'p2', text: 'Gather optimizer statistics every night' },
    { id: 'p3', text: 'Turn off ARCHIVELOG mode' },
    { id: 'p4', text: 'Raise the buffer cache hit ratio above 99%' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'When something is uniformly slow but nothing is blocked, look at where time goes: the top wait events.',
    "'log file sync' is the time a session waits for LGWR after COMMIT. How many commits happen, and how fast does LGWR write?",
    '300 commits per save × about 8 ms each ≈ 2.4 s. Commit once per save, and give the redo logs faster storage.',
  ],
  parSteps: 4,
  replayScenarioId: 'commit-per-row',
  explanation:
    "On COMMIT a session waits until LGWR has written its redo to the online redo log: the 'log file sync' wait. The new stock screen commits after each of ~300 order lines, so one save does ~300 synchronous redo writes. The redo logs sit on shared RAID-5 disks where each 'log file parallel write' takes about 7.4 ms, so each commit costs about 8 ms and a save about 2.4 s. The buffer cache hit ratio is a red herring: it doesn't measure commit time and 89% is fine for this workload. Committing once per business transaction cuts the waits by ~300×; fast redo storage cuts each wait.",
  dbaSql: [
    "SELECT event, total_waits, time_waited, average_wait\n  FROM v$system_event WHERE wait_class <> 'Idle' ORDER BY time_waited DESC;",
    "SELECT metric_name, value FROM v$sysmetric\n WHERE metric_name IN ('User Commits Per Sec', 'User Transaction Per Sec', 'Redo Generated Per Sec');",
    "SELECT event, total_waits, average_wait FROM v$system_event\n WHERE event IN ('log file sync', 'log file parallel write');",
    'SELECT group#, member FROM v$logfile;  -- where do the redo logs live?',
  ],
}

function redoGroupInspect(s: CaseState, group: number, clues: string[]): InspectInfo {
  const g = s.redo?.groups.find((x) => x.group === group)
  return {
    title: `Online redo log group ${group}`,
    rows: g
      ? [
          ['STATUS', g.status],
          ['SEQUENCE#', String(g.sequence)],
          ['ARCHIVED', g.archived],
          ['Size', `${g.sizeMb} MB × ${g.members} members`],
          ['Filled', g.status === 'CURRENT' ? `${Math.min(100, Math.round(g.fill * 100))}%` : '100%'],
          ['Storage', s.redo?.storage ?? ''],
        ]
      : [],
    clues,
  }
}

// ═════════════════════════════ Case 6 ═════════════════════════════

const FRA = '/u01/app/oracle/fast_recovery_area'

const case6: Case = {
  id: 'archiver-stuck',
  title: 'The whole database stopped accepting changes',
  difficulty: 'Advanced',
  relatedModule: 'archiving',
  symptom: {
    reporter: 'Everyone (help desk escalation)',
    time: '9:31 AM',
    message: 'Nobody can save anything in any application. Logins work and reports still run, but every change hangs. No error on screen.',
  },
  clockStart: '2026-12-14 09:31:00',
  scene: { hostScenarioId: 'log-switch', camera: REDO_VIEW },
  initialState: {
    redo: {
      logMode: 'ARCHIVELOG',
      groups: [
        { group: 1, sequence: 1201, sizeMb: 1024, members: 2, status: 'INACTIVE', archived: 'NO', fill: 1 },
        { group: 2, sequence: 1202, sizeMb: 1024, members: 2, status: 'INACTIVE', archived: 'NO', fill: 1 },
        { group: 3, sequence: 1203, sizeMb: 1024, members: 2, status: 'CURRENT', archived: 'NO', fill: 1 },
      ],
      redoMbPerSec: 0,
      storage: '/u02: dedicated flash',
      lgwrWriteMs: 0.4,
      switchBlocked: true,
    },
    archive: { destination: FRA, spaceLimitGb: 200, spaceUsedGb: 200, reclaimableGb: 0, files: 1841, arcnFailing: true, retrySeconds: 60 },
  },
  sessions: [
    { key: 's1', sid: 34, serial: 8813, username: 'ORDERS_APP', program: 'JDBC Thin Client', machine: 'appsrv01', component: 'serverProcess', status: 'ACTIVE', event: 'log file switch (archiving needed)', waitClass: 'Configuration', secondsInWait: 1012, waitGrows: true, sqlText: 'INSERT INTO orders (…) VALUES (…)' },
    { key: 's2', sid: 61, serial: 220, username: 'HR_APP', program: 'JDBC Thin Client', machine: 'appsrv02', component: 'userProcess', status: 'ACTIVE', event: 'log file switch (archiving needed)', waitClass: 'Configuration', secondsInWait: 744, waitGrows: true },
    { key: 's3', sid: 87, serial: 4471, username: 'WMS_APP', program: 'StockWeb (JDBC)', machine: 'wmsapp01', component: 'userProcess', status: 'ACTIVE', event: 'log file switch (archiving needed)', waitClass: 'Configuration', secondsInWait: 391, waitGrows: true },
    { key: 's4', sid: 102, serial: 77, username: 'REPORTS', program: 'rptsrv.exe', machine: 'rptsrv02', component: 'userProcess', status: 'ACTIVE', event: 'db file scattered read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 44 },
    { key: 's5', sid: 115, serial: 1902, username: 'ORDERS_APP', program: 'JDBC Thin Client', machine: 'appsrv01', component: 'userProcess', status: 'ACTIVE', event: 'log file switch (archiving needed)', waitClass: 'Configuration', secondsInWait: 0, waitGrows: true, joinsAt: 25 },
    { key: 's6', sid: 128, serial: 6650, username: 'CRM_APP', program: 'JDBC Thin Client', machine: 'crmsrv01', component: 'userProcess', status: 'ACTIVE', event: 'log file switch (archiving needed)', waitClass: 'Configuration', secondsInWait: 0, waitGrows: true, joinsAt: 55 },
  ],
  data: {
    parameters: { log_archive_dest_1: 'LOCATION=USE_DB_RECOVERY_FILE_DEST', db_recovery_file_dest: FRA, db_recovery_file_dest_size: '200G', undo_retention: '900' },
    systemEvents: [
      { event: 'db file sequential read', waitClass: 'User I/O', perSec: 30, avgMs: 0.5, totalAtStart: 12_300_000 },
      { event: 'log file sync', waitClass: 'Commit', perSec: 0, avgMs: 0.8, totalAtStart: 3_100_000 },
      { event: 'log file switch (archiving needed)', waitClass: 'Configuration', perSec: 0, avgMs: 9800, totalAtStart: 14 },
      { event: 'db file scattered read', waitClass: 'User I/O', perSec: 22, avgMs: 1.2, totalAtStart: 2_200_000 },
    ],
    sysmetric: [
      { name: 'User Commits Per Sec', value: 0, unit: 'Commits Per Second' },
      { name: 'Redo Generated Per Sec', value: 0, unit: 'Bytes Per Second' },
      { name: 'Host CPU Utilization (%)', value: 6.2, unit: '% Busy/(Idle+Busy)' },
      { name: 'Average Active Sessions', value: 4.8, unit: 'Active Sessions' },
    ],
    alertLog: [
      '2026-12-14T08:57:41.003000+00:00',
      'ORA-19815: WARNING: db_recovery_file_dest_size of 214748364800 bytes is 100.00% used, and has 0 remaining bytes available.',
      '2026-12-14T09:14:02.551000+00:00',
      `ARC1 (PID:4417): Error 19809 Creating archive log file to '${FRA}/ORCL/archivelog/2026_12_14/o1_mf_1_1201_.arc'`,
      'ORA-19809: limit exceeded for recovery files',
      'ORA-19804: cannot reclaim 1073741824 bytes disk space from 214748364800 bytes limit',
      'ARCH: Archival stopped, error occurred. Will continue retrying',
      'ORA-16038: log 1 sequence# 1201 cannot be archived',
      "ORA-00312: online log 1 thread 1: '/u02/oradata/ORCL/redo01a.log'",
      '2026-12-14T09:14:28.904000+00:00',
      'Thread 1 cannot allocate new log, sequence 1204',
      'All online logs need archiving',
      'Examine archive trace files for archiving errors',
      "  Current log# 3 seq# 1203 mem# 0: /u02/oradata/ORCL/redo03a.log",
    ],
  },
  timeline: [
    { at: 25, join: ['s5'], message: 'The order desk calls: still nothing saves.' },
    { at: 55, join: ['s6'], message: 'The CRM team reports the same thing.' },
  ],
  inspectables: {
    serverProcess: (s) => inspectSession(case6, s, 's1', ['c6-wait']),
    userProcess: (s) => ({ ...inspectSessions(case6, s, sessionRows(case6, s).map((r) => r.key), ['c6-wait', 'c6-reads'], 'Application sessions') }),
    arcn: (s) => ({
      title: 'ARCn (archiver processes)',
      rows: [
        ['Processes', 'ARC0, ARC1, ARC2, ARC3 running'],
        ['ARC1 last error', 'ORA-19809: limit exceeded for recovery files'],
        ['Retrying', `every ${s.archive?.retrySeconds ?? 60} s, each attempt fails`],
        ['Groups waiting to be archived', String(s.redo?.groups.filter((g) => g.archived === 'NO' && g.status !== 'CURRENT').length ?? 0)],
      ],
      clues: ['c6-arcn'],
      tone: 'warning',
    }),
    archivedLogs: (s) => ({
      title: 'Archive destination (Fast Recovery Area)',
      rows: [
        ['Location', s.archive?.destination ?? ''],
        ['DB_RECOVERY_FILE_DEST_SIZE', `${s.archive?.spaceLimitGb} GB`],
        ['Used', `${s.archive?.spaceUsedGb} GB (100%)`],
        ['Reclaimable', `${s.archive?.reclaimableGb} GB`],
        ['Files', String(s.archive?.files)],
        ['Last RMAN archived-log backup', '5 days ago (job disabled after a server move)'],
      ],
      clues: ['c6-fra', 'c6-backup'],
      tone: 'warning',
    }),
    lgwr: { title: 'LGWR (log writer)', rows: [['State', 'waiting to switch: "Thread 1 cannot allocate new log"'], ['CURRENT group', '3 (seq 1203), full']], clues: ['c6-log'] },
    redo1: (s) => redoGroupInspect(s, 1, ['c6-log']),
    redo2: (s) => redoGroupInspect(s, 2, ['c6-log']),
    redo3: (s) => redoGroupInspect(s, 3, ['c6-log']),
    undoTablespace: { title: 'Undo tablespace UNDOTBS1', rows: [['Size', '8 GB, AUTOEXTENSIBLE YES'], ['Used', '82%'], ['UNDO_RETENTION', '900 s']], clues: ['c6-undo'] },
  },
  consoleQueries: {
    'v$session': { rowClues: [{ clue: 'c6-wait', column: 'EVENT', equals: 'log file switch (archiving needed)' }] },
    'v$log': { clues: ['c6-log'] },
    'v$recovery_file_dest': { clues: ['c6-fra'] },
    alert: { clues: ['c6-alert'] },
  },
  clues: [
    { id: 'c6-wait', text: "Sessions that change data wait on 'log file switch (archiving needed)' (Configuration class), for many minutes.", isKey: true, isRedHerring: false },
    { id: 'c6-alert', text: 'Alert log: ARC1 Error 19809, ORA-19809 limit exceeded for recovery files, ORA-19815 recovery area 100% used, "All online logs need archiving".', isKey: true, isRedHerring: false },
    { id: 'c6-fra', text: 'V$RECOVERY_FILE_DEST: SPACE_USED = SPACE_LIMIT (200 GB) and SPACE_RECLAIMABLE = 0.', isKey: true, isRedHerring: false },
    { id: 'c6-log', text: 'V$LOG: no group is archived (ARCHIVED = NO); groups 1 and 2 are full and INACTIVE, group 3 is CURRENT and full.', isKey: false, isRedHerring: false },
    { id: 'c6-arcn', text: 'The ARCn processes are running, but every archive attempt fails.', isKey: false, isRedHerring: false },
    { id: 'c6-backup', text: 'The last RMAN backup of archived logs ran 5 days ago.', isKey: false, isRedHerring: false },
    { id: 'c6-reads', text: 'Report sessions that only read keep working normally.', isKey: false, isRedHerring: false },
    { id: 'c6-undo', text: 'The undo tablespace is 82% used.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'The archiver is stuck: the archive destination (recovery area) is full, so filled redo groups cannot be archived and LGWR cannot switch' },
    { id: 'd2', text: 'The online redo logs are too small' },
    { id: 'd3', text: 'Row lock contention across all applications' },
    { id: 'd4', text: 'The undo tablespace is full' },
    { id: 'd5', text: 'LGWR has crashed' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Free space in the recovery area: back up the archived logs with RMAN and delete them (BACKUP ARCHIVELOG ALL DELETE INPUT), or raise DB_RECOVERY_FILE_DEST_SIZE if the disk has room. ARCn then resumes by itself' },
    { id: 'f2', text: 'Delete archived log files with rm at the operating system level' },
    { id: 'f3', text: 'Switch the database to NOARCHIVELOG mode' },
    { id: 'f4', text: 'Add more online redo log groups' },
    { id: 'f5', text: 'Restart the instance' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Monitor recovery area usage, run regular RMAN backups that delete archived logs after backup, and size DB_RECOVERY_FILE_DEST_SIZE for the redo volume' },
    { id: 'p2', text: 'Make the online redo logs bigger' },
    { id: 'p3', text: 'Turn off archiving at night' },
    { id: 'p4', text: 'Raise UNDO_RETENTION' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'Reads work, changes hang. Every change needs redo. What are the waiting sessions waiting on?',
    "'log file switch (archiving needed)' means LGWR wants to reuse a group that ARCn hasn't archived yet. Why can't ARCn archive?",
    'Read the alert log and V$RECOVERY_FILE_DEST: the recovery area is 100% full. Back up and delete archived logs with RMAN.',
  ],
  parSteps: 4,
  replayScenarioId: 'archiver-stuck',
  replayOptions: { archivelog: true },
  explanation:
    "In ARCHIVELOG mode LGWR may reuse an online redo group only after ARCn has archived it. Archived logs go to the Fast Recovery Area, whose size limit (200 GB) was reached because the RMAN job that backs up and deletes archived logs stopped 5 days ago. ARCn fails with ORA-19809 and keeps retrying. When the CURRENT group filled, every other group was still waiting to be archived, so LGWR could not switch ('Thread 1 cannot allocate new log … All online logs need archiving'). Any session that generates redo now waits on 'log file switch (archiving needed)'; queries that only read keep working. Freeing space in the FRA with RMAN lets ARCn catch up and the database resumes on its own.",
  dbaSql: [
    "SELECT sid, event, seconds_in_wait FROM v$session WHERE event = 'log file switch (archiving needed)';",
    'SELECT group#, sequence#, status, archived FROM v$log;',
    'SELECT name, space_limit, space_used, space_reclaimable, number_of_files FROM v$recovery_file_dest;',
    'SELECT file_type, percent_space_used, percent_space_reclaimable FROM v$recovery_area_usage;',
    "RMAN> BACKUP ARCHIVELOG ALL DELETE INPUT;\n-- or, if the disk has room: ALTER SYSTEM SET db_recovery_file_dest_size = 300G;",
  ],
}


// ═════════════════════════════ Case 7 ═════════════════════════════

const CASE7_SQL = 'SELECT * FROM customers WHERE UPPER(email) = :b1'

const case7: Case = {
  id: 'slow-customer-lookup',
  title: 'The customer lookup became slow after the data migration',
  difficulty: 'Intermediate',
  relatedModule: 'plans',
  symptom: {
    reporter: 'Call centre team lead',
    time: '10:05 AM',
    message:
      'Since the weekend migration to the new server, searching a customer by e-mail takes 6 to 8 seconds. It used to be instant. Everything else feels normal, and the migration team says all data and indexes were copied.',
  },
  clockStart: '2026-12-14 10:05:00',
  scene: { hostScenarioId: 'select-query', camera: SESSIONS_VIEW },
  initialState: {},
  sessions: [
    { key: 'cc1', sid: 142, serial: 5521, username: 'CRM_APP', program: 'CallCentre (JDBC)', machine: 'crmweb01', component: 'serverProcess', status: 'ACTIVE', event: 'db file scattered read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 18, sqlId: '7h35uxf5uhmm1', sqlText: CASE7_SQL },
    { key: 'cc2', sid: 151, serial: 908, username: 'CRM_APP', program: 'CallCentre (JDBC)', machine: 'crmweb01', component: 'userProcess', status: 'ACTIVE', event: 'db file scattered read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 17, sqlId: '7h35uxf5uhmm1' },
    { key: 'cc3', sid: 163, serial: 2210, username: 'CRM_APP', program: 'CallCentre (JDBC)', machine: 'crmweb02', component: 'userProcess', status: 'ACTIVE', event: 'db file scattered read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 16, sqlId: '7h35uxf5uhmm1' },
    { key: 'bt1', sid: 88, serial: 41, username: 'BATCH', program: 'invoice_rollup.sh', machine: 'batch01', component: 'userProcess', status: 'ACTIVE', event: 'ON CPU', waitClass: 'CPU', secondsInWait: 0, cpuPct: 96, sqlId: '1q2w3e4r5t6y7', sqlText: 'INSERT /*+ APPEND */ INTO invoice_summary SELECT … GROUP BY …' },
    { key: 'cc4', sid: 177, serial: 64, username: 'CRM_APP', program: 'CallCentre (JDBC)', machine: 'crmweb02', component: 'userProcess', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 4, cpuPct: 0 },
  ],
  data: {
    systemEvents: [
      { event: 'db file scattered read', waitClass: 'User I/O', perSec: 2400, avgMs: 2.9, totalAtStart: 9_100_000 },
      { event: 'db file sequential read', waitClass: 'User I/O', perSec: 120, avgMs: 0.6, totalAtStart: 14_000_000 },
      { event: 'log file sync', waitClass: 'Commit', perSec: 35, avgMs: 0.9, totalAtStart: 2_300_000 },
      { event: 'direct path write', waitClass: 'User I/O', perSec: 15, avgMs: 1.4, totalAtStart: 180_000 },
    ],
    sysmetric: [
      { name: 'Host CPU Utilization (%)', value: 78.4, unit: '% Busy/(Idle+Busy)' },
      { name: 'Physical Reads Per Sec', value: 19_400, unit: 'Reads Per Second' },
      { name: 'Logical Reads Per Sec', value: 1_410_000, unit: 'Reads Per Second' },
      { name: 'Average Active Sessions', value: 6.3, unit: 'Active Sessions' },
      { name: 'User Commits Per Sec', value: 35, unit: 'Commits Per Second' },
    ],
    indexes: [
      { owner: 'CRM', indexName: 'CUSTOMERS_PK', table: 'CUSTOMERS', type: 'NORMAL', uniqueness: 'UNIQUE', status: 'VALID', blevel: 2, leafBlocks: 5_350, distinctKeys: 2_400_000, clusteringFactor: 61_200, lastAnalyzed: '2026-12-12' },
      { owner: 'CRM', indexName: 'ORDERS_PK', table: 'ORDERS', type: 'NORMAL', uniqueness: 'UNIQUE', status: 'VALID', blevel: 2, leafBlocks: 21_800, distinctKeys: 9_800_000, clusteringFactor: 240_000, lastAnalyzed: '2026-12-12' },
      { owner: 'CRM', indexName: 'ORDERS_CUST_IX', table: 'ORDERS', type: 'NORMAL', uniqueness: 'NONUNIQUE', status: 'VALID', blevel: 2, leafBlocks: 24_100, distinctKeys: 2_390_000, clusteringFactor: 7_400_000, lastAnalyzed: '2026-12-12' },
    ],
    indexColumns: [
      { indexOwner: 'CRM', indexName: 'CUSTOMERS_PK', table: 'CUSTOMERS', column: 'CUSTOMER_ID', position: 1 },
      { indexOwner: 'CRM', indexName: 'ORDERS_PK', table: 'ORDERS', column: 'ORDER_ID', position: 1 },
      { indexOwner: 'CRM', indexName: 'ORDERS_CUST_IX', table: 'ORDERS', column: 'CUSTOMER_ID', position: 1 },
    ],
    indExpressions: [],
    sqlStats: [
      { sqlId: '7h35uxf5uhmm1', sqlText: CASE7_SQL, executions: 1_840, bufferGets: 113_000_000, diskReads: 101_000_000, elapsedSec: 12_600, planHashValue: 2_913_046_771 },
      { sqlId: '1q2w3e4r5t6y7', sqlText: 'INSERT /*+ APPEND */ INTO invoice_summary SELECT …', executions: 1, bufferGets: 9_200_000, diskReads: 310_000, elapsedSec: 2_950, planHashValue: 1_100_427_310 },
      { sqlId: '4ttqgu2x0zkb8', sqlText: 'SELECT * FROM orders WHERE customer_id = :b1', executions: 5_210, bufferGets: 41_000, diskReads: 900, elapsedSec: 6, planHashValue: 3_604_118_290 },
    ],
    xplan: [
      'SQL_ID 7h35uxf5uhmm1, child number 0',
      '-------------------------------------',
      CASE7_SQL,
      '',
      'Plan hash value: 2913046771',
      '',
      '-------------------------------------------------------------------------------',
      '| Id  | Operation         | Name      | Rows  | Bytes | Cost (%CPU)| Time     |',
      '-------------------------------------------------------------------------------',
      '|   0 | SELECT STATEMENT  |           |       |       | 16775 (100)|          |',
      '|*  1 |  TABLE ACCESS FULL| CUSTOMERS | 24000 |  3281K| 16775   (1)| 00:00:01 |',
      '-------------------------------------------------------------------------------',
      '',
      'Predicate Information (identified by operation id):',
      '---------------------------------------------------',
      '   1 - filter(UPPER("EMAIL")=:B1)',
      '',
      '(Rows and Cost are the optimizer\'s estimates.)',
    ],
    alertLog: [
      '2026-12-13T02:14:09.118000+00:00',
      'Completed: ALTER DATABASE OPEN',
      '2026-12-13T02:41:52.004000+00:00',
      'Data Pump import job "MIGRATION"."SYS_IMPORT_SCHEMA_01" completed with 0 error(s)',
      '2026-12-14T09:30:00.552000+00:00',
      'Starting background process for scheduled job INVOICE_ROLLUP',
    ],
  },
  inspectables: {
    serverProcess: (s) => ({
      ...inspectSession(case7, s, 'cc1', ['c7-wait']),
      lines: [`Current SQL: ${CASE7_SQL}`, 'Rows read per execution: ≈ 2.4 million (every row of CUSTOMERS)'],
    }),
    userProcess: (s) => inspectSessions(case7, s, ['cc2', 'cc3', 'bt1', 'cc4'], ['c7-cpu'], 'Other sessions'),
    bufferCache: { title: 'Database buffer cache', rows: [['Size', '16 GB'], ['CUSTOMERS blocks cached', '≈ 12% (a full scan of a large table reads into the PGA with direct path reads, or ages out quickly)'], ['Free buffer waits', '0']] },
    dataFiles: {
      title: 'Data files',
      rows: [['CUSTOMERS segment', '61,400 blocks (≈ 480 MB) below the HWM'], ['Read rate', '≈ 19,400 physical reads per second'], ['Storage', 'new SAN, latency normal (single-block 0.6 ms)']],
      clues: ['c7-scattered'],
      tone: 'warning',
    },
    libraryCache: {
      title: 'Library cache: cursor 7h35uxf5uhmm1',
      rows: [['SQL', CASE7_SQL], ['Executions', '1,840 since 08:00'], ['Buffer gets per execution', '≈ 61,400'], ['Plan hash value', '2913046771 (was 3388130271 on the old server)']],
      clues: ['c7-gets'],
      tone: 'warning',
    },
  },
  consoleQueries: {
    xplan: { clues: ['c7-plan'] },
    'v$system_event': { rowClues: [{ clue: 'c7-scattered', column: 'EVENT', equals: 'db file scattered read' }] },
    'v$session': { rowClues: [{ clue: 'c7-wait', column: 'EVENT', equals: 'db file scattered read' }, { clue: 'c7-cpu', column: 'SID', equals: '88' }] },
    'v$sysmetric': { rowClues: [{ clue: 'c7-cpu', column: 'METRIC_NAME', equals: 'Host CPU Utilization (%)' }] },
    'v$sql': { rowClues: [{ clue: 'c7-gets', column: 'SQL_ID', equals: '7h35uxf5uhmm1' }] },
    dba_indexes: { rowClues: [{ clue: 'c7-onlypk', column: 'TABLE_NAME', equals: 'CUSTOMERS' }] },
    dba_ind_columns: { rowClues: [{ clue: 'c7-onlypk', column: 'TABLE_NAME', equals: 'CUSTOMERS' }] },
    dba_ind_expressions: { clues: ['c7-nofbi'] },
  },
  clues: [
    { id: 'c7-plan', text: 'DBMS_XPLAN.DISPLAY_CURSOR for 7h35uxf5uhmm1 shows TABLE ACCESS FULL CUSTOMERS with filter(UPPER("EMAIL")=:B1).', isKey: true, isRedHerring: false },
    { id: 'c7-scattered', text: "Top wait event: 'db file scattered read' (multiblock reads of full scans), about 2,400 per second.", isKey: true, isRedHerring: false },
    { id: 'c7-nofbi', text: 'DBA_IND_EXPRESSIONS has no row for CUSTOMERS: there is no index on UPPER(EMAIL).', isKey: true, isRedHerring: false },
    { id: 'c7-onlypk', text: 'DBA_INDEXES lists only CUSTOMERS_PK (on CUSTOMER_ID) for the CUSTOMERS table.', isKey: true, isRedHerring: false },
    { id: 'c7-gets', text: 'The lookup does about 61,400 buffer gets per execution, the whole CUSTOMERS table each time.', isKey: false, isRedHerring: false },
    { id: 'c7-wait', text: "Call centre sessions are waiting on 'db file scattered read' while running the e-mail lookup.", isKey: false, isRedHerring: false },
    { id: 'c7-cpu', text: 'Host CPU is at 78%: the INVOICE_ROLLUP batch session (SID 88) is on CPU.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'The migration did not recreate the function-based index on UPPER(email), so the lookup does a full table scan of CUSTOMERS' },
    { id: 'd2', text: 'The INVOICE_ROLLUP batch job uses all the CPU' },
    { id: 'd3', text: 'The new SAN is slow' },
    { id: 'd4', text: 'The buffer cache on the new server is too small' },
    { id: 'd5', text: 'Row lock contention on CUSTOMERS' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: "Recreate the index: CREATE INDEX customers_upper_email_ix ON customers (UPPER(email)); then gather statistics on CUSTOMERS" },
    { id: 'f2', text: 'Create a normal index on CUSTOMERS(EMAIL)' },
    { id: 'f3', text: 'Kill the INVOICE_ROLLUP session' },
    { id: 'f4', text: 'Double DB_CACHE_SIZE' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Include every index, including function-based indexes, in the migration scripts, and compare the plans of key SQL before and after the migration' },
    { id: 'p2', text: 'Run batch jobs only at night' },
    { id: 'p3', text: 'Add a FULL hint to the lookup' },
    { id: 'p4', text: 'Disable automatic statistics gathering' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'One query got slow and the rest did not. Look at that query: how much work does it do, and with which plan?',
    'Read the actual plan with DBMS_XPLAN.DISPLAY_CURSOR. Why would a lookup by e-mail read the whole table?',
    'The predicate is UPPER(email). Which index could serve it, and does it exist on the new server (DBA_INDEXES, DBA_IND_EXPRESSIONS)?',
  ],
  parSteps: 4,
  replayScenarioId: 'plans-index-ignored',
  explanation:
    "The lookup searches WHERE UPPER(email) = :b1. On the old server a function-based index on UPPER(EMAIL) let Oracle walk a B-tree to one row. The migration scripts recreated the primary key and normal indexes but not that function-based index, so on the new server the only way to evaluate UPPER(email) is to read every block of CUSTOMERS: TABLE ACCESS FULL, about 61,400 blocks per lookup, with 'db file scattered read' as the top wait. A normal index on EMAIL would not help, because the index key would be EMAIL, not UPPER(EMAIL). The busy CPU comes from an unrelated batch job and is a red herring: the lookup's time is spent reading blocks. Recreate the function-based index, gather statistics, and compare plans of the critical SQL before and after every migration.",
  dbaSql: [
    'SELECT sql_id, executions, buffer_gets, disk_reads, elapsed_time, sql_text FROM v$sql ORDER BY buffer_gets DESC;',
    "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR('7h35uxf5uhmm1'));",
    "SELECT index_name, uniqueness, status FROM dba_indexes WHERE table_name = 'CUSTOMERS';",
    "SELECT * FROM dba_ind_expressions WHERE table_name = 'CUSTOMERS';",
    "CREATE INDEX customers_upper_email_ix ON customers (UPPER(email));\nEXEC DBMS_STATS.GATHER_TABLE_STATS('CRM', 'CUSTOMERS');",
  ],
}

export const cases: Case[] = [case1, case2, case3, case4, case5, case6, case7, ...dgCases, ...racCases]
export const caseById: Record<string, Case> = Object.fromEntries(cases.map((c) => [c.id, c]))


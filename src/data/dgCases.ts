import type { Case, CaseState, InspectInfo } from '../engine/caseTypes'
import { inspectSessions } from '../engine/caseEngine'
import {
  applyLagSec,
  archiveGap,
  createDgState,
  fmtSec,
  gapLogs,
  replayDg,
  transportLagSec,
  type DgState,
} from '../simulation/dataGuardSimulator'
import type { CameraTarget } from '../types'

/**
 * Data Guard troubleshooting cases (module 'dataguard'). Each starts from a Data Guard
 * simulator state built with the same actions the Learn scenarios use; the state keeps
 * running while the student investigates (lags grow, the gap stays open).
 */

const DG_VIEW = { position: [0, 27, 21], lookAt: [0, 1.5, 0.5] } satisfies CameraTarget
const ARCH = '/u03/arch/ORCL'
const dgOf = (s: CaseState): DgState => s.dg!

// ═════════════════════════════ DG-A: apply stopped ═════════════════════════════

const dgA0 = replayDg(createDgState({ mode: 'MaxPerformance', txPerSec: 20, latencyMs: 9 }), [
  { type: 'openReadOnly' },
  { type: 'tick', seconds: 60 },
  { type: 'stopApply' },
  { type: 'tick', seconds: 3 * 3600 + 120 },
])
const dgA: DgState = { ...dgA0, events: [] }

const caseDgA: Case = {
  id: 'dg-standby-old-data',
  title: 'Reports on the standby show old data',
  difficulty: 'Beginner',
  relatedModule: 'dataguard',
  symptom: {
    reporter: 'Finance reporting analyst',
    time: '9:12 AM',
    message:
      "Our dashboards run on the Hyderabad standby (Active Data Guard). This morning's numbers stop at about 6 AM: orders entered since then are missing, although the order screen on the primary shows them fine.",
  },
  clockStart: '2026-12-15 09:12:00',
  scene: { hostScenarioId: 'dg-tour', camera: DG_VIEW },
  initialState: { dg: dgA },
  sessions: [
    { key: 'r1', sid: 310, serial: 1201, username: 'FIN_RPT', program: 'Dashboards (JDBC) @hyd', machine: 'rptsrv01', component: 'dg-hyd-session', status: 'ACTIVE', event: 'db file scattered read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 22, sqlId: '0f3kq2r8m1x9c', sqlText: 'SELECT region, SUM(amount) FROM orders WHERE order_date >= TRUNC(SYSDATE) GROUP BY region' },
    { key: 'r2', sid: 322, serial: 88, username: 'FIN_RPT', program: 'Dashboards (JDBC) @hyd', machine: 'rptsrv01', component: 'dg-hyd-session', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 31, cpuPct: 0 },
    { key: 'a1', sid: 145, serial: 5120, username: 'ORDERS_APP', program: 'OrderEntry @mum', machine: 'appsrv01', component: 'dg-mum-session', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 9 },
  ],
  data: {
    alertLog: [
      '2026-12-15T06:09:58.210000+00:00',
      'ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL',
      '2026-12-15T06:09:59.004000+00:00',
      'MRP0 (PID:22318): MRP0: Background Media Recovery cancelled with status 16037',
      'ORA-16037: user requested cancel of managed recovery operation',
      '2026-12-15T06:10:00.551000+00:00',
      'Completed: ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL',
      '2026-12-15T06:10:41.770000+00:00',
      'Starting RMAN backup of datafiles (job BKP_STANDBY_DAILY)',
      '2026-12-15T07:02:13.118000+00:00',
      'RMAN backup job BKP_STANDBY_DAILY completed',
      '2026-12-15T09:00:00.020000+00:00',
      'rfs (PID:30551): Archived Log entry 4411 added for B-1102345678.T-1.S-1576 ID 0x4d1e2a1c LAD:1',
    ],
  },
  inspectables: {
    'dg-hyd-mrp': {
      title: 'MRP0 · managed recovery (Hyderabad)',
      subtitle: 'Redo Apply on the standby',
      rows: [
        ['Process', 'not running (no MRP0 / PR00 processes)'],
        ['Broker state of hyd', "Intended state APPLY-ON, but recovery was cancelled with SQL at 06:10"],
        ['Last applied log', 'sequence 1219, completion 06:09'],
      ],
      clues: ['ga-nomrp'],
      tone: 'warning',
    },
    'dg-hyd-rfs': (s) => ({
      title: 'RFS · Remote File Server (Hyderabad)',
      rows: [
        ['Status', 'RECEIVING (async)'],
        ['Last sequence received', String(dgOf(s).logSeq)],
        ['Transport lag', fmtSec(transportLagSec(dgOf(s)))],
      ],
      clues: ['ga-received'],
    }),
    'dg-hyd-srl': { title: 'Standby redo logs (Hyderabad)', rows: [['Groups', '4 × 1 GB (one more than the online logs)'], ['Current', 'ACTIVE, being written by RFS']] },
    'dg-hyd-dataFiles': (s) => ({
      title: 'Standby data files (Hyderabad)',
      rows: [
        ['Applied SCN', Math.round(dgOf(s).appliedScn).toLocaleString('en-US')],
        ['Time of the last applied change', '≈ 06:09 today'],
        ['Apply lag', fmtSec(applyLagSec(dgOf(s)))],
      ],
      clues: ['ga-applied'],
      tone: 'warning',
    }),
    'dg-hyd-session': (s) => inspectSessions(caseDgA, s, ['r1', 'r2'], [], 'Report sessions on the standby'),
    'dg-wan': {
      title: 'WAN link Mumbai ⇄ Hyderabad',
      rows: [['Round trip', '18 ms'], ['Status', 'UP'], ['Incidents', 'A 2-minute flap at 03:40, recovered on its own']],
      clues: ['ga-flap'],
    },
    'dg-mum-transport': { title: 'Redo transport (Mumbai)', rows: [['LOG_ARCHIVE_DEST_2', "SERVICE=hyd ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=hyd"], ['Status', 'VALID, no errors']] },
  },
  consoleQueries: {
    'v$dataguard_stats': { clues: ['ga-lag'] },
    'v$dataguard_process': { clues: ['ga-nomrp'] },
    dgmgrl: { clues: ['ga-lag'] },
    alert: { clues: ['ga-cancel'] },
    'v$database': { rowClues: [{ clue: 'ga-readonly', column: 'OPEN_MODE', equals: 'READ ONLY' }] },
  },
  clues: [
    { id: 'ga-lag', text: 'V$DATAGUARD_STATS on hyd: transport lag about 0 seconds, apply lag over 3 hours.', isKey: true, isRedHerring: false },
    { id: 'ga-nomrp', text: 'V$DATAGUARD_PROCESS on hyd shows RFS rows but no MRP0: Redo Apply is not running.', isKey: true, isRedHerring: false },
    { id: 'ga-cancel', text: 'Standby alert log at 06:10: ALTER DATABASE RECOVER MANAGED STANDBY DATABASE CANCEL (ORA-16037), before a backup job. Nothing restarted it.', isKey: true, isRedHerring: false },
    { id: 'ga-readonly', text: "hyd is open READ ONLY, not READ ONLY WITH APPLY.", isKey: false, isRedHerring: false },
    { id: 'ga-received', text: 'RFS on hyd is receiving current redo: the latest sequences arrive on time.', isKey: false, isRedHerring: false },
    { id: 'ga-applied', text: 'The standby data files contain changes only up to about 06:09.', isKey: false, isRedHerring: false },
    { id: 'ga-flap', text: 'The WAN link flapped for 2 minutes at 03:40.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Redo Apply (MRP0) on the standby was stopped at 06:10 and never restarted: redo arrives but is not applied' },
    { id: 'd2', text: 'The WAN link is down, so no redo reaches the standby' },
    { id: 'd3', text: 'There is an archive gap after the 03:40 network flap' },
    { id: 'd4', text: 'The report queries read from a stale materialized view' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: "Restart Redo Apply: DGMGRL> EDIT DATABASE 'hyd' SET STATE='APPLY-ON'; (or ALTER DATABASE RECOVER MANAGED STANDBY DATABASE DISCONNECT;) and watch the apply lag fall" },
    { id: 'f2', text: 'Restart the WAN router' },
    { id: 'f3', text: 'Fail over to hyd so the reports see current data' },
    { id: 'f4', text: 'Copy the data files from the primary to the standby' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Monitor and alert on apply lag (V$DATAGUARD_STATS or the broker ApplyLagThreshold), and restart apply as the last step of any maintenance runbook' },
    { id: 'p2', text: 'Switch the configuration to Maximum Protection' },
    { id: 'p3', text: 'Run the reports on the primary only' },
    { id: 'p4', text: 'Disable the standby backup job' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'Is the problem that redo does not reach the standby, or that it is not applied? Those are two different lags.',
    'V$DATAGUARD_STATS shows transport lag and apply lag separately. Which one is large?',
    'Which process applies redo on a physical standby? Look for it in V$DATAGUARD_PROCESS, and check the standby alert log around 6 AM.',
  ],
  parSteps: 4,
  replayScenarioId: 'dg-adg',
  explanation:
    "Redo still reached Hyderabad in real time (transport lag about zero, RFS receiving), but Redo Apply was cancelled at 06:10 before the standby backup and nobody restarted it. Without MRP0 the redo piles up in the standby redo logs and archived logs, unapplied, so the read-only standby is frozen at 06:09: the apply lag keeps growing while the transport lag stays at zero. The data is safe (it has been received), so the fix is simply to restart Redo Apply; it catches up in minutes. The WAN flap at 03:40 recovered on its own and is not related. Alert on apply lag and make 'restart apply' part of every maintenance runbook.",
  dbaSql: [
    'SELECT name, value, time_computed FROM v$dataguard_stats;',
    'SELECT name, role, action, sequence# FROM v$dataguard_process;',
    'DGMGRL> SHOW DATABASE hyd;',
    "DGMGRL> EDIT DATABASE 'hyd' SET STATE='APPLY-ON';",
  ],
}

// ═════════════════════════════ DG-B: SYNC over a slow WAN ═════════════════════════════

const dgB0 = replayDg(createDgState({ mode: 'MaxAvailability', txPerSec: 40, latencyMs: 38 }), [{ type: 'tick', seconds: 120 }])
const dgB: DgState = { ...dgB0, events: [] }

const caseDgB: Case = {
  id: 'dg-slow-commits-sync',
  title: 'Commits got slow after enabling DR',
  difficulty: 'Intermediate',
  relatedModule: 'dataguard',
  symptom: {
    reporter: 'Payments team lead',
    time: '11:40 AM',
    message:
      'Since the weekend change that "turned on zero data loss DR", saving a payment takes noticeably longer. Batch posting that took 20 minutes now takes over an hour. The app servers also look busy. Nothing else changed on our side.',
  },
  clockStart: '2026-12-15 11:40:00',
  scene: { hostScenarioId: 'dg-tour', camera: DG_VIEW },
  initialState: { dg: dgB },
  sessions: [
    { key: 'p1', sid: 201, serial: 7781, username: 'PAY_APP', program: 'payments-api (JDBC)', machine: 'appsrv01', component: 'dg-mum-session', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 4 },
    { key: 'p2', sid: 214, serial: 120, username: 'PAY_APP', program: 'payments-api (JDBC)', machine: 'appsrv02', component: 'dg-mum-session', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 5 },
    { key: 'p3', sid: 230, serial: 901, username: 'PAY_BATCH', program: 'posting_batch.py', machine: 'batch01', component: 'dg-mum-session', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 6 },
    { key: 'p4', sid: 236, serial: 33, username: 'PAY_APP', program: 'payments-api (JDBC)', machine: 'appsrv02', component: 'dg-mum-session', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 2, cpuPct: 0 },
  ],
  data: {
    systemEvents: [
      { event: 'log file sync', waitClass: 'Commit', perSec: 40, avgMs: 77.6, totalAtStart: 3_400_000 },
      { event: 'SYNC Remote Write', waitClass: 'Other', perSec: 40, avgMs: 76.4, totalAtStart: 3_350_000 },
      { event: 'log file parallel write', waitClass: 'System I/O', perSec: 40, avgMs: 0.8, totalAtStart: 3_500_000 },
      { event: 'db file sequential read', waitClass: 'User I/O', perSec: 300, avgMs: 0.6, totalAtStart: 22_000_000 },
    ],
    sysmetric: [
      { name: 'Host CPU Utilization (%)', value: 21.5, unit: '% Busy/(Idle+Busy)' },
      { name: 'User Commits Per Sec', value: 40, unit: 'Commits Per Second' },
      { name: 'Average Active Sessions', value: 3.2, unit: 'Active Sessions' },
      { name: 'Redo Generated Per Sec', value: 1_900_000, unit: 'Bytes Per Second' },
    ],
    parameters: {
      log_archive_dest_2: 'SERVICE=hyd SYNC AFFIRM NET_TIMEOUT=30 VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=hyd',
      log_archive_config: 'DG_CONFIG=(mum,hyd)',
      fal_server: 'hyd',
    },
    alertLog: [
      '2026-12-13T01:05:12.400000+00:00',
      'ALTER SYSTEM SET log_archive_dest_2=\'SERVICE=hyd SYNC AFFIRM NET_TIMEOUT=30 ...\' SCOPE=BOTH;',
      '2026-12-13T01:06:40.118000+00:00',
      'ALTER DATABASE SET STANDBY DATABASE TO MAXIMIZE AVAILABILITY',
      'Completed: ALTER DATABASE SET STANDBY DATABASE TO MAXIMIZE AVAILABILITY',
      '2026-12-13T01:06:41.932000+00:00',
      'LGWR (PID:4120): SRL selected to archive T-1.S-1388',
      'LGWR (PID:4120): Destination LOG_ARCHIVE_DEST_2 is SYNCHRONIZED',
    ],
  },
  inspectables: {
    'dg-wan': {
      title: 'WAN link Mumbai ⇄ Hyderabad',
      subtitle: 'Measured by the network team (tnsping / ping)',
      rows: [
        ['Round trip time', '≈ 76 ms'],
        ['Expected for Mumbai ⇄ Hyderabad', '≈ 15–20 ms'],
        ['Route', 'After a carrier change the DR circuit is routed through Singapore'],
        ['Packet loss', '0 %'],
      ],
      clues: ['gb-rtt'],
      tone: 'warning',
    },
    'dg-mum-transport': {
      title: 'Redo transport to hyd (Mumbai)',
      rows: [
        ['LOG_ARCHIVE_DEST_2', 'SERVICE=hyd SYNC AFFIRM NET_TIMEOUT=30'],
        ['Protection mode', 'MAXIMUM AVAILABILITY (since Sunday 01:06)'],
        ['Status', 'VALID, SYNCHRONIZED'],
      ],
      clues: ['gb-sync'],
    },
    'dg-mum-lgwr': {
      title: 'LGWR (Mumbai)',
      rows: [['log file parallel write (local)', '0.8 ms average'], ['Redo log storage', 'NVMe, healthy']],
      clues: ['gb-localfast'],
    },
    'dg-mum-session': (s) => ({
      ...inspectSessions(caseDgB, s, ['p1', 'p2', 'p3', 'p4'], ['gb-wait'], 'Application sessions (Mumbai)'),
      rows: [['App server CPU (appsrv01/02)', '≈ 88 %: thread pools are full of requests waiting for their COMMIT to return']],
    }),
    'dg-hyd-rfs': { title: 'RFS (Hyderabad)', rows: [['Status', 'RECEIVING (sync)'], ['Standby redo log write', '0.6 ms']] },
  },
  consoleQueries: {
    'v$system_event': {
      rowClues: [
        { clue: 'gb-wait', column: 'EVENT', equals: 'log file sync' },
        { clue: 'gb-syncwait', column: 'EVENT', equals: 'SYNC Remote Write' },
      ],
    },
    'v$session': { rowClues: [{ clue: 'gb-wait', column: 'EVENT', equals: 'log file sync' }] },
    'v$parameter': { rowClues: [{ clue: 'gb-sync', column: 'NAME', equals: 'log_archive_dest_2' }] },
    'v$database': { rowClues: [{ clue: 'gb-sync', column: 'PROTECTION_MODE', equals: 'MAXIMUM AVAILABILITY' }] },
    dgmgrl: { clues: ['gb-sync'] },
    'v$dataguard_stats': { clues: ['gb-nolag'] },
    'v$sysmetric': { rowClues: [{ clue: 'gb-appcpu', column: 'METRIC_NAME', equals: 'Host CPU Utilization (%)' }] },
  },
  clues: [
    { id: 'gb-wait', text: "Application sessions spend their time in 'log file sync' (about 78 ms per commit).", isKey: true, isRedHerring: false },
    { id: 'gb-syncwait', text: "'SYNC Remote Write' averages about 76 ms: almost all of the commit time is the wait for the standby.", isKey: true, isRedHerring: false },
    { id: 'gb-sync', text: 'Since Sunday the configuration is Maximum Availability with SYNC transport to hyd.', isKey: true, isRedHerring: false },
    { id: 'gb-rtt', text: 'The WAN round trip to Hyderabad is about 76 ms (expected 15–20 ms): the circuit is routed through Singapore.', isKey: true, isRedHerring: false },
    { id: 'gb-localfast', text: "Local redo writes are fast: 'log file parallel write' averages 0.8 ms.", isKey: false, isRedHerring: false },
    { id: 'gb-nolag', text: 'Transport and apply lag are zero: the standby is fully synchronized.', isKey: false, isRedHerring: false },
    { id: 'gb-appcpu', text: 'The application servers show about 88% CPU.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Maximum Availability uses SYNC transport: every commit waits for the standby acknowledgement over a high-latency (~76 ms round trip) WAN' },
    { id: 'd2', text: 'The application servers are CPU-bound and need more cores' },
    { id: 'd3', text: 'The online redo logs on the primary are on slow disks' },
    { id: 'd4', text: 'The standby is lagging and slows the primary down' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Fix the WAN route to get a low-latency link (FASTSYNC can also trim the standby write), or use Maximum Performance (ASYNC) if the business accepts a few seconds of RPO' },
    { id: 'f2', text: 'Add CPUs to the application servers' },
    { id: 'f3', text: 'Move the online redo logs to faster disks' },
    { id: 'f4', text: 'Switch to Maximum Protection' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Measure the round-trip latency (and test commit times under load) before choosing SYNC, and alert when the DR link latency changes' },
    { id: 'p2', text: 'Never use Data Guard for OLTP databases' },
    { id: 'p3', text: 'Set NET_TIMEOUT to 1 second' },
    { id: 'p4', text: 'Size application servers for twice the CPU' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'Where do the payment sessions spend their time? Look at the top wait events, not at CPU.',
    "'log file sync' is high but local redo writes are fast. What else does a commit wait for since Sunday's change?",
    'With SYNC transport a commit waits for one network round trip to the standby. How long is that round trip?',
  ],
  parSteps: 4,
  replayScenarioId: 'dg-modes',
  replayOptions: { dgMode: 'MaxAvailability' },
  explanation:
    "Sunday's change set LOG_ARCHIVE_DEST_2 to SYNC and the protection mode to Maximum Availability. From then on, every COMMIT waits until Hyderabad's RFS has received the redo and acknowledged it. That adds one network round trip to every commit, which is fine on a 15–20 ms link but this DR circuit is routed through Singapore (about 76 ms). 'log file sync' therefore averages about 78 ms while local redo writes take 0.8 ms, and 'SYNC Remote Write' accounts for almost all of it. The application servers look busy only because their threads sit waiting for commits; adding CPU would not help. Fix the route (or use FASTSYNC to trim the standby write), or, if the business accepts a few seconds of potential data loss, use Maximum Performance with ASYNC. Always measure the latency before choosing SYNC.",
  dbaSql: [
    'SELECT event, total_waits, time_waited, average_wait FROM v$system_event ORDER BY time_waited DESC;',
    'SELECT protection_mode, protection_level FROM v$database;',
    "SELECT name, value FROM v$parameter WHERE name = 'log_archive_dest_2';",
    'DGMGRL> SHOW CONFIGURATION;',
  ],
}

// ═════════════════════════════ DG-C: deleted archived logs ═════════════════════════════

/** Weekend: WAN down for ~4 h, then the RMAN job deletes archived logs that were never shipped. */
function buildDgC(): { state: DgState; deleted: number[] } {
  let s = replayDg(createDgState({ mode: 'MaxPerformance', txPerSec: 10, latencyMs: 9 }), [{ type: 'tick', seconds: 60 }, { type: 'cutNetwork' }, { type: 'tick', seconds: 4 * 3600 }])
  const deleted = gapLogs(s)
    .slice(0, 90)
    .map((a) => a.seq)
  s = replayDg(s, [{ type: 'deleteArchived', seqs: deleted }, { type: 'restoreNetwork' }, { type: 'tick', seconds: 1800 }])
  return { state: { ...s, events: [] }, deleted }
}
const dgC = buildDgC()
const gapC = archiveGap(dgC.state) ?? { low: dgC.deleted[0], high: dgC.deleted[dgC.deleted.length - 1] }
const firstMissing = dgC.deleted[0]
const lastMissing = dgC.deleted[dgC.deleted.length - 1]

const caseDgC: Case = {
  id: 'dg-gap-deleted-logs',
  title: 'Standby keeps falling behind after a weekend outage',
  difficulty: 'Intermediate',
  relatedModule: 'dataguard',
  symptom: {
    reporter: 'Monitoring (OEM) + network team',
    time: '9:30 AM',
    message:
      'The DR link was down on Saturday night for carrier maintenance and came back on Sunday. Since then the "Data Guard lag" alert has never cleared: the Hyderabad standby is hours behind and the number keeps growing. Usually it catches up by itself within minutes after an outage.',
  },
  clockStart: '2026-12-15 09:30:00',
  scene: { hostScenarioId: 'dg-tour', camera: DG_VIEW },
  initialState: { dg: dgC.state },
  sessions: [
    { key: 'o1', sid: 190, serial: 4410, username: 'ORDERS_APP', program: 'OrderEntry @mum', machine: 'appsrv01', component: 'dg-mum-session', status: 'ACTIVE', event: 'log file sync', waitClass: 'Commit', secondsInWait: 0, cpuPct: 7 },
    { key: 'o2', sid: 199, serial: 81, username: 'ORDERS_APP', program: 'OrderEntry @mum', machine: 'appsrv02', component: 'dg-mum-session', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 3, cpuPct: 0 },
  ],
  data: {
    parameters: {
      log_archive_dest_1: `LOCATION=${ARCH} VALID_FOR=(ALL_LOGFILES,ALL_ROLES)`,
      log_archive_dest_2: 'SERVICE=hyd ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=hyd',
      fal_server: 'mum',
    },
    alertLog: [
      '2026-12-12T22:02:10.004000+00:00',
      "TT02 (PID:8812): Error 12543 received logging on to the standby",
      'TT02 (PID:8812): Destination LOG_ARCHIVE_DEST_2 is UNSYNCHRONIZED',
      '2026-12-13T02:15:30.551000+00:00',
      'TT02 (PID:8812): Destination LOG_ARCHIVE_DEST_2 is reachable again',
      'ARC3 (PID:8790): FAL archive failed, see trace file /u01/app/oracle/diag/rdbms/mum/ORCL/trace/ORCL_arc3_8790.trc',
      `ORA-00308: cannot open archived log '${ARCH}/1_${firstMissing}_1102345678.arc'`,
      'ORA-27037: unable to obtain file status',
      'Linux-x86_64 Error: 2: No such file or directory',
      '2026-12-15T09:15:00.112000+00:00',
      `FAL[server, ARC3]: FAL archive failed for thread 1 sequence ${firstMissing}`,
    ],
    traceFile: {
      name: '/u01/app/oracle/diag/rdbms/mum/ORCL/trace/ORCL_arc3_8790.trc',
      lines: [
        `*** 2026-12-13T02:15:31.004 FAL request from standby "hyd" for thread 1 sequence ${firstMissing}`,
        `ORA-00308: cannot open archived log '${ARCH}/1_${firstMissing}_1102345678.arc'`,
        'ORA-27037: unable to obtain file status',
        'Linux-x86_64 Error: 2: No such file or directory',
        'Additional information: 7',
        `FAL[server, ARC3]: FAL archive failed for thread 1 sequence ${firstMissing}, error 308`,
      ],
    },
  },
  inspectables: {
    'dg-mum-archived': (s) => {
      const d = dgOf(s).archived.filter((a) => a.deleted && !a.restored)
      return {
        title: `Archived logs on the primary (${ARCH})`,
        rows: [
          ['Missing files', d.length ? `sequences ${d[0].seq}–${d[d.length - 1].seq} (deleted)` : 'none'],
          ['RMAN archivelog deletion policy', 'NONE (default)'],
          ['Nightly job', 'BACKUP ARCHIVELOG ALL DELETE INPUT at 01:00'],
          ['Backed up to', '/backup/ORCL (tag ARCH_NIGHTLY)'],
        ],
        lines: [
          '-- /home/oracle/rman/logs/arch_nightly_20261213.log (Sunday 01:00)',
          'RMAN> BACKUP ARCHIVELOG ALL DELETE INPUT;',
          `input archived log thread=1 sequence=${d[0]?.seq ?? firstMissing} ...`,
          `deleted archived log ... (${dgC.deleted.length} objects)`,
        ],
        clues: ['gc-deleted', 'gc-policy'],
        tone: 'warning',
      } satisfies InspectInfo
    },
    'dg-hyd-mrp': { title: 'MRP0 (Hyderabad)', rows: [['Status', 'WAIT_FOR_GAP'], ['Waiting for', `thread 1 sequence ${gapC.low}`]], clues: ['gc-mrpwait'] },
    'dg-hyd-rfs': { title: 'RFS (Hyderabad)', rows: [['Status', 'connected; gap requests to FAL_SERVER failing']] },
    'dg-wan': { title: 'WAN link', rows: [['Status', 'UP since Sunday 02:15'], ['Round trip', '18 ms'], ['Note', 'A 30-second flap at 08:55 today']], clues: ['gc-flap'] },
    'dg-hyd-dataFiles': { title: 'Standby data files', rows: [['Standby disk usage', '61%'], ['Last applied', 'Saturday ≈ 22:00']] },
  },
  consoleQueries: {
    'v$archive_gap': { clues: ['gc-gap'] },
    'v$dataguard_stats': { clues: ['gc-lag'] },
    'v$archived_log': { rowClues: [{ clue: 'gc-deleted', column: 'DELETED', equals: 'YES' }] },
    alert: { clues: ['gc-ora308'] },
    trace: { clues: ['gc-ora308'] },
    dgmgrl: { clues: ['gc-lag'] },
  },
  clues: [
    { id: 'gc-gap', text: `V$ARCHIVE_GAP on hyd: thread 1, sequences ${gapC.low} to ${gapC.high} are missing.`, isKey: true, isRedHerring: false },
    { id: 'gc-deleted', text: `Archived logs ${firstMissing}–${lastMissing} no longer exist on the primary's disk (deleted after the 01:00 backup).`, isKey: true, isRedHerring: false },
    { id: 'gc-ora308', text: `Primary alert log: ORA-00308 cannot open archived log for sequence ${firstMissing} when the gap is requested (FAL archive failed).`, isKey: true, isRedHerring: false },
    { id: 'gc-policy', text: 'The nightly RMAN job (Sunday 01:00, during the outage) ran BACKUP ARCHIVELOG ALL DELETE INPUT with deletion policy NONE.', isKey: true, isRedHerring: false },
    { id: 'gc-lag', text: 'Transport and apply lag are hours and growing.', isKey: false, isRedHerring: false },
    { id: 'gc-mrpwait', text: 'MRP0 is running but WAIT_FOR_GAP.', isKey: false, isRedHerring: false },
    { id: 'gc-flap', text: 'The WAN link flapped for 30 seconds at 08:55 today.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'The archived logs needed to close the gap were deleted by the nightly RMAN job before they were shipped, so gap resolution cannot fetch them' },
    { id: 'd2', text: 'The WAN link is still unstable' },
    { id: 'd3', text: 'Redo Apply is stopped on the standby' },
    { id: 'd4', text: 'The standby disk is full' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: `Restore the missing archived logs from the backup on the primary (RMAN> RESTORE ARCHIVELOG FROM SEQUENCE ${firstMissing} UNTIL SEQUENCE ${lastMissing};) so gap resolution ships them; or roll the standby forward with an incremental backup FROM SCN` },
    { id: 'f2', text: 'Restart the WAN router and wait' },
    { id: 'f3', text: 'Fail over to hyd' },
    { id: 'f4', text: 'Restart Redo Apply on hyd' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY; so RMAN never deletes archived logs a standby still needs' },
    { id: 'p2', text: 'Stop backing up archived logs' },
    { id: 'p3', text: 'Use Maximum Protection' },
    { id: 'p4', text: 'Increase NET_TIMEOUT' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'After an outage Data Guard normally resolves gaps by itself. What does the standby say it is missing?',
    'V$ARCHIVE_GAP names the sequences. Do those files still exist on the primary? Check V$ARCHIVED_LOG and the alert log.',
    'Something removed archived logs during the outage. Look at what the nightly backup job does and at its deletion policy.',
  ],
  parSteps: 4,
  replayScenarioId: 'dg-gap',
  explanation:
    `While the WAN was down on Saturday night, the primary kept archiving its redo locally. At 01:00 the nightly RMAN job ran BACKUP ARCHIVELOG ALL DELETE INPUT with the default deletion policy (NONE), so it deleted sequences ${firstMissing}–${lastMissing} after backing them up, although the standby had never received them. When the link came back, gap resolution asked for sequence ${firstMissing}, but the file was gone (ORA-00308), so the standby is stuck at the gap (V$ARCHIVE_GAP) and every new log only adds to the lag. Restore those archived logs from the backup (or roll the standby forward with an incremental backup FROM SCN) and the gap closes automatically. Configure the deletion policy APPLIED ON ALL STANDBY so RMAN keeps logs until every standby has applied them. The 08:55 flap is unrelated.`,
  dbaSql: [
    'SELECT * FROM v$archive_gap;',
    'SELECT sequence#, applied, deleted, status FROM v$archived_log;',
    `RMAN> RESTORE ARCHIVELOG FROM SEQUENCE ${firstMissing} UNTIL SEQUENCE ${lastMissing};`,
    'RMAN> CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY;',
  ],
}

export const dgCases: Case[] = [caseDgA, caseDgB, caseDgC]

import type { Case, CaseState, ConsoleResult } from '../engine/caseTypes'
import { alertStamp, clockAt, hmAt, lockRows, sessionRows } from '../engine/caseViews'
import { applyLagSec, archiveGap, isSynchronized, primaryDb, standbyDb, transportLagSec, linkOk } from '../simulation/dataGuardSimulator'
import { runDgmgrl } from '../simulation/dgmgrl'
import { selectFrom, type Dataset } from './sqlSelect'
import { isRacReadOnly, isRacTool, RAC_DATASETS, runRacCommand } from '../simulation/racConsole'

/**
 * The simulated DBA Console.
 *
 * Every dataset below is generated from the running case state (lock simulator,
 * undo simulation, redo / archive state) plus the case's static data. A small
 * SQL parser handles SELECT <columns> FROM <view> [WHERE …] [ORDER BY …] over
 * those datasets, so students can write their own filters instead of picking
 * canned answers. Only diagnostic views are supported.
 */

export type { Dataset }

type Generator = (c: Case, s: CaseState) => Dataset

const num = (n: number) => String(Math.round(n))

// ─────────────────────────────── generators ───────────────────────────────

const vSession: Generator = (c, s) => ({
  columns: ['SID', 'SERIAL#', 'USERNAME', 'STATUS', 'EVENT', 'WAIT_CLASS', 'BLOCKING_SESSION', 'SECONDS_IN_WAIT', 'SQL_ID', 'PROGRAM'],
  rows: sessionRows(c, s).map((r) => [
    num(r.sid),
    num(r.serial),
    r.username,
    r.status,
    r.event,
    r.waitClass,
    r.blockingSession === null ? '' : num(r.blockingSession),
    num(r.secondsInWait),
    r.sqlId,
    r.program,
  ]),
  note: 'Background sessions are left out (USERNAME IS NOT NULL).',
})

const vLock: Generator = (c, s) => ({
  columns: ['SID', 'TYPE', 'ID1', 'ID2', 'LMODE', 'REQUEST', 'CTIME', 'BLOCK'],
  rows: lockRows(c, s).map((r) => [num(r.sid), r.type, num(r.id1), num(r.id2), num(r.lmode), num(r.request), num(r.ctime), num(r.block)]),
  note: 'User locks only (TX and TM). LMODE / REQUEST: 3 = row exclusive (SX), 4 = share (S), 6 = exclusive (X).',
})

/** Deterministic small variation so numbers look real but never change between renders. */
const jitter = (i: number, spread: number) => Math.round(Math.sin(i * 12.9898) * 43758.5453 % 1 * spread)

const vUndostat: Generator = (c, s) => {
  const u = s.undoSim
  const rows: string[][] = []
  const now = s.t
  // 10-minute intervals, newest first, back to midnight of the case day (like V$UNDOSTAT's 4 days, shortened).
  const startSec = Number(c.clockStart.split(' ')[1].split(':')[0]) * 3600 + Number(c.clockStart.split(' ')[1].split(':')[1]) * 60
  const intervals = Math.min(60, Math.floor((startSec + now) / 600))
  for (let i = 0; i < intervals; i++) {
    const endOff = now - i * 600 - ((startSec + now) % 600)
    const beginOff = endOff - 600
    const begin = hmAt(c, beginOff)
    const end = i === 0 ? hmAt(c, now) : hmAt(c, endOff)
    if (!u) {
      rows.push([begin, end, num(180 + jitter(i, 60)), num(420 + jitter(i + 3, 90)), num(240 + jitter(i + 7, 80)), num(900 + 30 * (i % 5)), '0', '0'])
      continue
    }
    const q = u.longQuery
    const qStart = -q.startedMinAgo * 60
    const qEnd = qStart + q.ranSeconds
    const inQuery = beginOff < qEnd && endOff > qStart
    const maxQueryLen = inQuery ? Math.min(endOff, qEnd) - qStart : 120 + jitter(i, 200)
    // The batch window runs while the report runs (plus a little before / after).
    const batch = beginOff < qEnd + 1800 && endOff > qStart - 1800
    const blocks = batch ? u.undoBlocksPer10Min + jitter(i, u.undoBlocksPer10Min * 0.08) : 90 + jitter(i, 40)
    const txns = batch ? u.txnPer10Min + jitter(i + 1, u.txnPer10Min * 0.05) : 60 + jitter(i + 1, 30)
    const failedHere = q.failed && qEnd > beginOff && qEnd <= endOff ? 1 : 0
    const tuned = batch ? u.tunedRetention + jitter(i + 2, 60) : Math.max(u.undoRetention, u.tunedRetention * 3)
    rows.push([begin, end, num(blocks), num(txns), num(Math.max(0, maxQueryLen)), num(tuned), String(failedHere), '0'])
  }
  return {
    columns: ['BEGIN_TIME', 'END_TIME', 'UNDOBLKS', 'TXNCOUNT', 'MAXQUERYLEN', 'TUNED_UNDORETENTION', 'SSOLDERRCNT', 'NOSPACEERRCNT'],
    rows,
    note: 'One row per 10-minute interval, newest first. MAXQUERYLEN and TUNED_UNDORETENTION are in seconds.',
  }
}

const DEFAULT_LOG = [
  { group: 1, sequence: 5121, sizeMb: 512, members: 2, status: 'CURRENT', archived: 'NO' },
  { group: 2, sequence: 5119, sizeMb: 512, members: 2, status: 'INACTIVE', archived: 'YES' },
  { group: 3, sequence: 5120, sizeMb: 512, members: 2, status: 'INACTIVE', archived: 'YES' },
]

const vLog: Generator = (_c, s) => ({
  columns: ['GROUP#', 'THREAD#', 'SEQUENCE#', 'BYTES', 'MEMBERS', 'ARCHIVED', 'STATUS'],
  rows: (s.redo?.groups ?? DEFAULT_LOG).map((g) => [num(g.group), '1', num(g.sequence), num(g.sizeMb * 1024 * 1024), num(g.members), g.archived, g.status]),
})

const DEFAULT_EVENTS = [
  { event: 'db file sequential read', waitClass: 'User I/O', perSec: 120, avgMs: 0.6, totalAtStart: 18_400_000 },
  { event: 'log file sync', waitClass: 'Commit', perSec: 14, avgMs: 0.9, totalAtStart: 2_150_000 },
  { event: 'db file scattered read', waitClass: 'User I/O', perSec: 9, avgMs: 1.4, totalAtStart: 1_320_000 },
  { event: 'log file parallel write', waitClass: 'System I/O', perSec: 16, avgMs: 0.5, totalAtStart: 2_400_000 },
  { event: 'control file sequential read', waitClass: 'System I/O', perSec: 3, avgMs: 0.3, totalAtStart: 610_000 },
]

const vSystemEvent: Generator = (c, s) => {
  const evs = c.data.systemEvents ?? DEFAULT_EVENTS
  return {
    columns: ['EVENT', 'WAIT_CLASS', 'TOTAL_WAITS', 'TIME_WAITED', 'AVERAGE_WAIT'],
    rows: evs.map((e) => {
      const total = e.totalAtStart + e.perSec * s.t
      return [e.event, e.waitClass, num(total), num((total * e.avgMs) / 10), (e.avgMs / 10).toFixed(2)]
    }),
    note: 'Since instance startup. TIME_WAITED and AVERAGE_WAIT are in centiseconds. Idle wait class left out.',
  }
}

const DEFAULT_METRICS = [
  { name: 'User Commits Per Sec', value: 14.2, unit: 'Commits Per Second' },
  { name: 'Buffer Cache Hit Ratio', value: 98.7, unit: '% (LogRead - PhyRead)/LogRead' },
  { name: 'Redo Generated Per Sec', value: 412_000, unit: 'Bytes Per Second' },
  { name: 'Host CPU Utilization (%)', value: 23.5, unit: '% Busy/(Idle+Busy)' },
  { name: 'Average Active Sessions', value: 1.6, unit: 'Active Sessions' },
]

const vSysmetric: Generator = (c) => ({
  columns: ['METRIC_NAME', 'VALUE', 'METRIC_UNIT'],
  rows: (c.data.sysmetric ?? DEFAULT_METRICS).map((m) => [m.name, m.value % 1 === 0 ? String(m.value) : m.value.toFixed(2), m.unit]),
  note: 'Current 60-second interval.',
})

const vRecoveryDest: Generator = (_c, s) => {
  const a = s.archive
  const gb = 1024 ** 3
  const row = a
    ? [a.destination, num(a.spaceLimitGb * gb), num(a.spaceUsedGb * gb), num(a.reclaimableGb * gb), num(a.files)]
    : ['/u01/app/oracle/fast_recovery_area', num(50 * gb), num(18.4 * gb), num(9.1 * gb), '211']
  return { columns: ['NAME', 'SPACE_LIMIT', 'SPACE_USED', 'SPACE_RECLAIMABLE', 'NUMBER_OF_FILES'], rows: [row], note: 'Bytes.' }
}

const DEFAULT_PARAMS: Record<string, string> = {
  undo_management: 'AUTO',
  undo_tablespace: 'UNDOTBS1',
  undo_retention: '900',
  log_archive_dest_1: 'LOCATION=USE_DB_RECOVERY_FILE_DEST',
  db_recovery_file_dest: '/u01/app/oracle/fast_recovery_area',
  db_recovery_file_dest_size: '50G',
  commit_logging: '',
  commit_wait: '',
}

const vParameter: Generator = (c) => {
  const p = { ...DEFAULT_PARAMS, ...c.data.parameters }
  return { columns: ['NAME', 'VALUE'], rows: Object.entries(p).map(([k, v]) => [k, v]) }
}

const dbaConstraints: Generator = (c) => ({
  columns: ['OWNER', 'CONSTRAINT_NAME', 'CONSTRAINT_TYPE', 'TABLE_NAME', 'R_CONSTRAINT_NAME', 'STATUS'],
  rows: (c.data.constraints ?? [
    { owner: 'SCOTT', constraintName: 'PK_EMP', type: 'P', table: 'EMP', columns: 'EMPNO', status: 'ENABLED' },
    { owner: 'SCOTT', constraintName: 'PK_DEPT', type: 'P', table: 'DEPT', columns: 'DEPTNO', status: 'ENABLED' },
    { owner: 'SCOTT', constraintName: 'FK_DEPTNO', type: 'R', table: 'EMP', rConstraint: 'PK_DEPT', columns: 'DEPTNO', status: 'ENABLED' },
  ]).map((x) => [x.owner, x.constraintName, x.type, x.table, x.rConstraint ?? '', x.status]),
})

const dbaConsColumns: Generator = (c) => ({
  columns: ['OWNER', 'CONSTRAINT_NAME', 'TABLE_NAME', 'COLUMN_NAME', 'POSITION'],
  rows: (c.data.constraints ?? []).flatMap((x) => x.columns.split(',').map((col, i) => [x.owner, x.constraintName, x.table, col.trim(), String(i + 1)])),
})

const dbaIndColumns: Generator = (c) => ({
  columns: ['INDEX_OWNER', 'INDEX_NAME', 'TABLE_NAME', 'COLUMN_NAME', 'COLUMN_POSITION'],
  rows: (c.data.indexColumns ?? [
    { indexOwner: 'SCOTT', indexName: 'PK_EMP', table: 'EMP', column: 'EMPNO', position: 1 },
    { indexOwner: 'SCOTT', indexName: 'PK_DEPT', table: 'DEPT', column: 'DEPTNO', position: 1 },
  ]).map((x) => [x.indexOwner, x.indexName, x.table, x.column, String(x.position)]),
})

const dbaDataFiles: Generator = (c) => ({
  columns: ['FILE_NAME', 'TABLESPACE_NAME', 'BYTES', 'AUTOEXTENSIBLE', 'MAXBYTES'],
  rows: (c.data.dataFiles ?? [
    { file: '/u02/oradata/ORCL/system01.dbf', tablespace: 'SYSTEM', mb: 1024, autoextensible: 'YES', maxMb: 32767 },
    { file: '/u02/oradata/ORCL/sysaux01.dbf', tablespace: 'SYSAUX', mb: 2048, autoextensible: 'YES', maxMb: 32767 },
    { file: '/u02/oradata/ORCL/undotbs01.dbf', tablespace: 'UNDOTBS1', mb: 4096, autoextensible: 'YES', maxMb: 32767 },
    { file: '/u02/oradata/ORCL/users01.dbf', tablespace: 'USERS', mb: 8192, autoextensible: 'YES', maxMb: 32767 },
  ]).map((f) => [f.file, f.tablespace, num(f.mb * 1024 * 1024), f.autoextensible, num(f.maxMb * 1024 * 1024)]),
})

const dbaIndexes: Generator = (c) => ({
  columns: ['OWNER', 'INDEX_NAME', 'TABLE_NAME', 'INDEX_TYPE', 'UNIQUENESS', 'STATUS', 'BLEVEL', 'LEAF_BLOCKS', 'DISTINCT_KEYS', 'CLUSTERING_FACTOR', 'LAST_ANALYZED'],
  rows: (c.data.indexes ?? [
    { owner: 'SCOTT', indexName: 'PK_EMP', table: 'EMP', type: 'NORMAL', uniqueness: 'UNIQUE' as const, status: 'VALID', blevel: 0, leafBlocks: 1, distinctKeys: 14, clusteringFactor: 1, lastAnalyzed: '2026-12-13' },
    { owner: 'SCOTT', indexName: 'PK_DEPT', table: 'DEPT', type: 'NORMAL', uniqueness: 'UNIQUE' as const, status: 'VALID', blevel: 0, leafBlocks: 1, distinctKeys: 4, clusteringFactor: 1, lastAnalyzed: '2026-12-13' },
  ]).map((x) => [x.owner, x.indexName, x.table, x.type, x.uniqueness, x.status, num(x.blevel), num(x.leafBlocks), num(x.distinctKeys), num(x.clusteringFactor), x.lastAnalyzed]),
})

const dbaIndExpressions: Generator = (c) => ({
  columns: ['INDEX_OWNER', 'INDEX_NAME', 'TABLE_NAME', 'COLUMN_EXPRESSION', 'COLUMN_POSITION'],
  rows: (c.data.indExpressions ?? []).map((x) => [x.indexOwner, x.indexName, x.table, x.expression, String(x.position)]),
})

const vSql: Generator = (c) => ({
  columns: ['SQL_ID', 'PLAN_HASH_VALUE', 'EXECUTIONS', 'BUFFER_GETS', 'DISK_READS', 'ELAPSED_TIME', 'SQL_TEXT'],
  rows: (c.data.sqlStats ?? []).map((x) => [x.sqlId, num(x.planHashValue), num(x.executions), num(x.bufferGets), num(x.diskReads), num(x.elapsedSec * 1_000_000), x.sqlText]),
  note: 'ELAPSED_TIME is in microseconds.',
})

// ── Data Guard views (from the case's Data Guard simulator state) ──

const dgInterval = (sec: number) => {
  const t = Math.round(sec)
  const d = Math.floor(t / 86400)
  const h = Math.floor((t % 86400) / 3600)
  const m = Math.floor((t % 3600) / 60)
  const x = t % 60
  return `+${String(d).padStart(2, '0')} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}`
}
const NO_DG: Dataset = { columns: ['MESSAGE'], rows: [], note: 'This database is not part of a Data Guard configuration.' }

const vDatabase: Generator = (_c, s) => {
  const dg = s.dg
  if (!dg) return { columns: ['NAME', 'DB_UNIQUE_NAME', 'DATABASE_ROLE', 'OPEN_MODE', 'PROTECTION_MODE', 'PROTECTION_LEVEL', 'FLASHBACK_ON'], rows: [['ORCL', 'orcl', 'PRIMARY', 'READ WRITE', 'MAXIMUM PERFORMANCE', 'MAXIMUM PERFORMANCE', 'NO']] }
  const mode = dg.mode.replace('Max', 'MAXIMUM ').toUpperCase()
  const level = isSynchronized(dg) || dg.mode === 'MaxPerformance' ? mode : 'RESYNCHRONIZATION'
  return {
    columns: ['NAME', 'DB_UNIQUE_NAME', 'DATABASE_ROLE', 'OPEN_MODE', 'PROTECTION_MODE', 'PROTECTION_LEVEL', 'FLASHBACK_ON'],
    rows: dg.dbs.filter((d) => d.siteUp).map((d) => ['ORCL', d.name, d.role, d.openMode === 'DOWN' ? '(not available)' : d.openMode, mode, d.role === 'PRIMARY' ? level : mode, d.flashback ? 'YES' : 'NO']),
    note: 'One row from each database (queried on the primary and on the standby).',
  }
}

const vDataguardStats: Generator = (_c, s) => {
  const dg = s.dg
  if (!dg || !standbyDb(dg)) return NO_DG
  const tl = transportLagSec(dg)
  const al = applyLagSec(dg)
  const stamp = alertStamp(_c, s.t)
  const now = `${stamp.slice(5, 7)}/${stamp.slice(8, 10)}/${stamp.slice(0, 4)} ${clockAt(_c, s.t)}`
  return {
    columns: ['NAME', 'VALUE', 'UNIT', 'TIME_COMPUTED'],
    rows: [
      ['transport lag', dgInterval(tl), 'day(2) to second(0) interval', now],
      ['apply lag', dgInterval(al), 'day(2) to second(0) interval', now],
      ['apply finish time', dgInterval(Math.max(0, (dg.receivedScn - dg.appliedScn) / 6000)), 'day(2) to second(3) interval', now],
      ['estimated startup time', '9', 'second', now],
    ],
    note: `Queried on the standby "${standbyDb(dg)!.name}".`,
  }
}

const vDataguardProcess: Generator = (_c, s) => {
  const dg = s.dg
  const sb = dg && standbyDb(dg)
  if (!dg || !sb) return NO_DG
  const rows: string[][] = []
  const seq = String(primaryDb(dg) ? dg.logSeq : 0)
  if (linkOk(dg)) {
    rows.push(['rfs', dg.transport === 'SYNC' ? 'RFS sync' : 'RFS async', 'RECEIVING', 'async ARCH / LGWR', seq])
    rows.push(['rfs', 'RFS ping', 'IDLE', 'gap manager', seq])
  }
  if (sb.applyOn && sb.role === 'PHYSICAL STANDBY') {
    rows.push(['MRP0', 'managed recovery', 'APPLYING_LOG', 'none', seq])
    rows.push(['PR00', 'recovery logmerger', 'APPLYING_LOG', 'none', seq])
  }
  rows.push(['ARC0', 'archive local', 'IDLE', 'none', '0'])
  rows.push(['ARC1', 'archive redo', 'IDLE', 'none', '0'])
  return { columns: ['NAME', 'ROLE', 'ACTION', 'CLIENT_ROLE', 'SEQUENCE#'], rows, note: `Queried on the standby "${sb.name}".` }
}

const vArchiveGap: Generator = (_c, s) => {
  const dg = s.dg
  if (!dg) return NO_DG
  const g = archiveGap(dg)
  return { columns: ['THREAD#', 'LOW_SEQUENCE#', 'HIGH_SEQUENCE#'], rows: g ? [['1', String(g.low), String(g.high)]] : [], note: 'Queried on the standby.' }
}

const vArchivedLog: Generator = (_c, s) => {
  const dg = s.dg
  if (!dg) return NO_DG
  return {
    columns: ['SEQUENCE#', 'FIRST_CHANGE#', 'NEXT_CHANGE#', 'DEST_ID', 'ARCHIVED', 'APPLIED', 'DELETED', 'STATUS'],
    rows: dg.archived.filter((a, i, all) => i >= all.length - 25 || (a.deleted && !a.restored) || a.lastScn > dg.appliedScn).slice(-200).map((a) => [
      String(a.seq),
      num(a.firstScn),
      num(a.lastScn),
      '1',
      'YES',
      dg.appliedScn >= a.lastScn ? 'YES' : 'NO',
      a.deleted && !a.restored ? 'YES' : 'NO',
      a.deleted && !a.restored ? 'D' : 'A',
    ]),
    note: 'Local archived logs on the primary (DEST_ID 1): the most recent ones plus any not yet applied on the standby. STATUS D = deleted.',
  }
}

export const DATASETS: Record<string, { view: string; generate: Generator }> = {
  'v$session': { view: 'V$SESSION', generate: vSession },
  'v$lock': { view: 'V$LOCK', generate: vLock },
  'v$undostat': { view: 'V$UNDOSTAT', generate: vUndostat },
  'v$log': { view: 'V$LOG', generate: vLog },
  'v$system_event': { view: 'V$SYSTEM_EVENT', generate: vSystemEvent },
  'v$sysmetric': { view: 'V$SYSMETRIC', generate: vSysmetric },
  'v$recovery_file_dest': { view: 'V$RECOVERY_FILE_DEST', generate: vRecoveryDest },
  'v$parameter': { view: 'V$PARAMETER', generate: vParameter },
  dba_constraints: { view: 'DBA_CONSTRAINTS', generate: dbaConstraints },
  dba_cons_columns: { view: 'DBA_CONS_COLUMNS', generate: dbaConsColumns },
  dba_ind_columns: { view: 'DBA_IND_COLUMNS', generate: dbaIndColumns },
  dba_data_files: { view: 'DBA_DATA_FILES', generate: dbaDataFiles },
  dba_indexes: { view: 'DBA_INDEXES', generate: dbaIndexes },
  dba_ind_expressions: { view: 'DBA_IND_EXPRESSIONS', generate: dbaIndExpressions },
  'v$sql': { view: 'V$SQL', generate: vSql },
  'v$database': { view: 'V$DATABASE', generate: vDatabase },
  'v$dataguard_stats': { view: 'V$DATAGUARD_STATS', generate: vDataguardStats },
  'v$dataguard_process': { view: 'V$DATAGUARD_PROCESS', generate: vDataguardProcess },
  'v$archive_gap': { view: 'V$ARCHIVE_GAP', generate: vArchiveGap },
  'v$archived_log': { view: 'V$ARCHIVED_LOG', generate: vArchivedLog },
}

// ─────────────────────────────── query library ───────────────────────────────

export interface LibraryQuery {
  label: string
  sql: string
}

/** Shown in the Query library sidebar and used for autocomplete. The same list for every case, so it gives nothing away. */
export const QUERY_LIBRARY: { group: string; queries: LibraryQuery[] }[] = [
  {
    group: 'Sessions & locks',
    queries: [
      { label: 'Who is waiting, and on whom', sql: 'SELECT sid, status, event, blocking_session, seconds_in_wait FROM v$session WHERE blocking_session IS NOT NULL' },
      { label: 'All user sessions', sql: 'SELECT sid, username, status, event, seconds_in_wait, program FROM v$session' },
      { label: 'Active sessions', sql: "SELECT sid, username, event, wait_class, seconds_in_wait FROM v$session WHERE status = 'ACTIVE'" },
      { label: 'Locks that block others', sql: 'SELECT * FROM v$lock WHERE block = 1' },
      { label: 'Lock requests (waiters)', sql: 'SELECT * FROM v$lock WHERE request > 0' },
    ],
  },
  {
    group: 'Waits & load',
    queries: [
      { label: 'Top wait events', sql: 'SELECT event, total_waits, time_waited, average_wait FROM v$system_event ORDER BY time_waited DESC' },
      { label: 'Current load metrics', sql: 'SELECT metric_name, value, metric_unit FROM v$sysmetric' },
    ],
  },
  {
    group: 'Undo',
    queries: [
      { label: 'Undo statistics', sql: 'SELECT * FROM v$undostat' },
      { label: 'Undo intervals with ORA-01555', sql: 'SELECT begin_time, end_time, maxquerylen, tuned_undoretention, ssolderrcnt FROM v$undostat WHERE ssolderrcnt > 0' },
      { label: 'Undo parameters', sql: "SELECT name, value FROM v$parameter WHERE name LIKE 'undo%'" },
      { label: 'Undo datafiles', sql: "SELECT file_name, bytes, autoextensible, maxbytes FROM dba_data_files WHERE tablespace_name = 'UNDOTBS1'" },
    ],
  },
  {
    group: 'Redo & archiving',
    queries: [
      { label: 'Online redo log groups', sql: 'SELECT group#, sequence#, status, archived FROM v$log' },
      { label: 'Recovery area usage', sql: 'SELECT * FROM v$recovery_file_dest' },
      { label: 'Archive parameters', sql: "SELECT name, value FROM v$parameter WHERE name LIKE '%dest%'" },
    ],
  },
  {
    group: 'Schema',
    queries: [
      { label: 'Constraints of a table', sql: "SELECT * FROM dba_constraints WHERE table_name = 'ORDERS'" },
      { label: 'Constraint columns', sql: "SELECT * FROM dba_cons_columns WHERE table_name = 'ORDERS'" },
      { label: 'Indexed columns of a table', sql: "SELECT * FROM dba_ind_columns WHERE table_name = 'ORDERS'" },
    ],
  },
  {
    group: 'SQL & plans',
    queries: [
      { label: 'Most expensive SQL (buffer gets)', sql: 'SELECT sql_id, executions, buffer_gets, disk_reads, elapsed_time, sql_text FROM v$sql ORDER BY buffer_gets DESC' },
      { label: 'Plan of a cursor (actual)', sql: "SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR('<sql_id>'))" },
      { label: 'Indexes of a table', sql: "SELECT index_name, uniqueness, status, blevel, leaf_blocks, last_analyzed FROM dba_indexes WHERE table_name = 'ORDERS'" },
      { label: 'Function-based index expressions', sql: "SELECT * FROM dba_ind_expressions WHERE table_name = 'ORDERS'" },
    ],
  },
  {
    group: 'Data Guard',
    queries: [
      { label: 'Broker: configuration status', sql: 'DGMGRL> SHOW CONFIGURATION' },
      { label: 'Role, open mode and protection', sql: 'SELECT db_unique_name, database_role, open_mode, protection_mode, protection_level FROM v$database' },
      { label: 'Transport and apply lag', sql: 'SELECT name, value, time_computed FROM v$dataguard_stats' },
      { label: 'Data Guard processes (RFS, MRP0)', sql: 'SELECT name, role, action, sequence# FROM v$dataguard_process' },
      { label: 'Archive gap on the standby', sql: 'SELECT * FROM v$archive_gap' },
      { label: 'Archived logs on the primary', sql: 'SELECT sequence#, applied, deleted, status FROM v$archived_log' },
    ],
  },
  {
    group: 'RAC',
    queries: [
      { label: 'Instances and redo threads', sql: 'SELECT inst_id, instance_name, host_name, status, thread# FROM gv$instance' },
      { label: 'Cluster resources', sql: 'crsctl stat res -t' },
      { label: 'Nodes and their status', sql: 'olsnodes -n -s' },
      { label: 'Global cache waits per instance', sql: "SELECT inst_id, event, total_waits, average_wait FROM gv$system_event WHERE event LIKE 'gc%'" },
      { label: 'Blocks received / served / read', sql: 'SELECT inst_id, name, value FROM gv$sysstat' },
      { label: 'Sessions per instance and service', sql: 'SELECT inst_id, sid, username, service_name, status, failover_type, failed_over FROM gv$session' },
      { label: 'Services and where they run', sql: 'srvctl status service -d orcl' },
    ],
  },
  {
    group: 'Logs',
    queries: [
      { label: 'Alert log (last lines)', sql: 'show alert log' },
      { label: 'Trace file named in the alert log', sql: 'show trace file' },
    ],
  },
]

export const ALL_LIBRARY_SQL = QUERY_LIBRARY.flatMap((g) => g.queries.map((q) => q.sql))

// ─────────────────────────────── parser ───────────────────────────────

export interface ParsedQuery {
  /** Dataset id, 'alert' or 'trace'. */
  source: string
  result: ConsoleResult
  /** Rows after WHERE, with every column (used for clue rules). */
  matched: Record<string, string>[]
}

export const UNSUPPORTED = 'This simulated console supports diagnostic queries only. Try the Query library.'


function textOutput(c: Case, s: CaseState, what: 'alert' | 'trace'): ParsedQuery {
  if (what === 'alert') {
    const lines = s.alertLog.length ? s.alertLog.slice(-40) : [`${alertStamp(c, s.t)}`, 'No errors in the alert log since the last startup.']
    return { source: 'alert', result: { text: lines }, matched: [] }
  }
  const tf = c.data.traceFile
  if (!tf) return { source: 'trace', result: { message: 'No trace file is named in the alert log.' }, matched: [] }
  return { source: 'trace', result: { text: [`-- ${tf.name}`, ...tf.lines] }, matched: [] }
}

/** Runs one console command against the case state. */
export function runConsoleQuery(c: Case, s: CaseState, input: string): ParsedQuery {
  const sql = input.trim().replace(/;+\s*$/, '').replace(/\s+/g, ' ')
  if (!sql) return { source: '', result: { message: 'Type a query or pick one from the Query library.' }, matched: [] }
  if (/^show\s+alert(\s+log)?$/i.test(sql) || /^(adrci\s+)?show\s+alert/i.test(sql)) return textOutput(c, s, 'alert')
  if (/^show\s+trace(\s+file)?(\s+\S+)?$/i.test(sql)) return textOutput(c, s, 'trace')
  const dgm = /^(?:dgmgrl\s*>?\s*)?((?:show|validate)\s+(?:configuration|database\b.*))$/i.exec(sql)
  if (dgm || /^dgmgrl\b/i.test(sql)) {
    if (!s.dg) return { source: '', result: { message: 'DGMGRL: this database is not part of a Data Guard broker configuration.', error: true }, matched: [] }
    if (!dgm) return { source: '', result: { message: 'Only DGMGRL SHOW and VALIDATE commands are available here. Changes are made from the diagnosis screen.', error: true }, matched: [] }
    const r = runDgmgrl(s.dg, dgm[1])
    return { source: 'dgmgrl', result: { text: [`DGMGRL> ${dgm[1]}`, ...r.lines], error: r.error }, matched: [] }
  }
  if (isRacTool(sql)) {
    if (!s.rac) return { source: '', result: { message: 'srvctl / crsctl: this database is not a RAC database (no Clusterware on this server).', error: true }, matched: [] }
    if (!isRacReadOnly(sql)) return { source: '', result: { message: 'Only status and query commands are available here (srvctl status/config, crsctl stat/check/query/get, olsnodes). Changes are made from the diagnosis screen.', error: true }, matched: [] }
    const r = runRacCommand(s.rac, sql)
    return { source: 'cluster', result: { ...r.result, text: [`$ ${sql}`, ...(r.result.text ?? [])] }, matched: [] }
  }
  if (/dbms_xplan\.display_cursor/i.test(sql)) {
    if (!/^select\s+\*\s+from\s+table\s*\(\s*dbms_xplan\.display_cursor\s*\(.*\)\s*\)$/i.test(sql))
      return { source: '', result: { message: "Usage: SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR('<sql_id>'))", error: true }, matched: [] }
    const want = /display_cursor\s*\(\s*'([^']*)'/i.exec(sql)?.[1]
    const xp = c.data.xplan
    const id = xp?.[0]?.match(/SQL_ID\s+(\w+)/)?.[1]
    if (!xp || (want && want !== '<sql_id>' && id && want !== id))
      return { source: 'xplan', result: { text: [`SQL_ID: ${want ?? 'null'}, child number: 0`, '', 'cannot fetch plan for SQL_ID: it is not in the shared pool (pick one from V$SQL)'] }, matched: [] }
    if (want === '<sql_id>') return { source: '', result: { message: 'Replace <sql_id> with a SQL_ID from V$SQL.', error: true }, matched: [] }
    return { source: 'xplan', result: { text: xp }, matched: [] }
  }
  if (/^(insert|update|delete|merge|drop|alter|create|truncate|grant|revoke|commit|rollback|shutdown|startup)\b/i.test(sql))
    return { source: '', result: { message: `${UNSUPPORTED} (Changes are made from the diagnosis screen, not here.)`, error: true }, matched: [] }
  const r = selectFrom(sql, (src) => {
    if (s.rac) {
      const g = RAC_DATASETS[src]
      if (g) return g.generate(s.rac)
      // V$ on a RAC database shows only the instance you are connected to (orcl1 here).
      const v = src.startsWith('v$') ? RAC_DATASETS[`g${src}`] : undefined
      if (v) {
        const d = v.generate(s.rac)
        const i = d.columns.indexOf('INST_ID')
        return { columns: d.columns.filter((_, j) => j !== i), rows: d.rows.filter((r) => r[i] === '1').map((r) => r.filter((_, j) => j !== i)), note: 'V$ shows only the instance you are connected to (orcl1). Use GV$ to see every instance.' }
      }
    }
    const ds = DATASETS[src] ?? DATASETS[src.replace(/^gv\$/, 'v$')]
    return ds ? ds.generate(c, s) : null
  })
  return r ?? { source: '', result: { message: UNSUPPORTED, error: true }, matched: [] }
}

/** Suggestions for the console autocomplete. */
export function suggest(input: string): string[] {
  const q = input.trim().toLowerCase()
  if (q.length < 2) return []
  return ALL_LIBRARY_SQL.filter((sql) => sql.toLowerCase().includes(q) && sql.toLowerCase() !== q).slice(0, 6)
}


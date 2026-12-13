/**
 * Execution plan & B-tree index simulator for the "Execution Plans & B-tree Indexes" module.
 *
 * A SIMPLIFIED TEACHING MODEL. It follows the ideas of the Oracle SQL Tuning Guide
 * (full scans read every block below the high-water mark with multiblock reads; index
 * access walks root → branch → leaf and then reads table blocks by ROWID; the optimizer
 * picks the plan with the lowest estimated cost from statistics), but the numbers are
 * NOT Oracle's real cost formula. Block capacities are chosen so the pictures stay readable.
 *
 * Teaching cost model (I/O only, in "single-block read units"):
 *   full scan  = ceil(blocks below HWM / MBRC) × MREAD_WEIGHT
 *   index path = BLEVEL + ceil(selectivity × leaf blocks) + ceil(selectivity × clustering factor)
 * (the second line is the classic textbook shape of the index access cost.)
 */

export type PlanColumn = 'empno' | 'sal' | 'deptno' | 'ename' | 'emp_code'
export type PlanOperator = '=' | 'between' | 'like-prefix' | 'like-suffix' | 'upper-eq' | 'is-null'

export interface PlanSettings {
  /** Rows in EMP_BIG. */
  tableRows: number
  /** Rows per table block. */
  rowsPerBlock: number
  column: PlanColumn
  operator: PlanOperator
  /** BETWEEN: share of rows returned (0..1). */
  selectivity: number
  /** Comparing a VARCHAR2 column with a NUMBER literal (emp_code = 7839). */
  numberLiteral: boolean
  /** Normal B-tree index on each column. */
  indexes: Record<PlanColumn, boolean>
  /** Function-based index on UPPER(ename). */
  fbiUpper: boolean
  clustering: 'good' | 'bad'
  stats: 'fresh' | 'stale'
  cache: 'cold' | 'warm'
}

export const MBRC = 8 // DB_FILE_MULTIBLOCK_READ_COUNT
/** A multiblock read costs a bit more than a single-block read in this model. */
export const MREAD_WEIGHT = 1
/** Index entries per leaf block and child pointers per branch block (teaching values, real 8 KB blocks hold more). */
export const LEAF_ENTRIES = 200
export const BRANCH_FANOUT = 100
/** Simulated read times (ms). */
export const SREAD_MS = 5
export const MREAD_MS = 10
export const LOGICAL_READ_MS = 0.02
/** Stale statistics: the optimizer still believes the table has this share of its rows (before the big load). */
export const STALE_FACTOR = 0.01

export const COLUMN_INFO: Record<PlanColumn, { label: string; type: 'NUMBER' | 'VARCHAR2'; ndv: (rows: number) => number; index: string; unique: boolean }> = {
  empno: { label: 'EMPNO', type: 'NUMBER', ndv: (r) => r, index: 'EMP_BIG_PK', unique: true },
  sal: { label: 'SAL', type: 'NUMBER', ndv: () => 5000, index: 'EMP_BIG_SAL_IDX', unique: false },
  deptno: { label: 'DEPTNO', type: 'NUMBER', ndv: () => 3, index: 'EMP_BIG_DEPT_IDX', unique: false },
  ename: { label: 'ENAME', type: 'VARCHAR2', ndv: (r) => Math.round(r / 4), index: 'EMP_BIG_ENAME_IDX', unique: false },
  emp_code: { label: 'EMP_CODE', type: 'VARCHAR2', ndv: (r) => r, index: 'EMP_BIG_CODE_IDX', unique: true },
}

export const DEFAULT_PLAN: PlanSettings = {
  tableRows: 100_000,
  rowsPerBlock: 80,
  column: 'empno',
  operator: '=',
  selectivity: 0.01,
  numberLiteral: false,
  indexes: { empno: true, sal: true, deptno: false, ename: true, emp_code: true },
  fbiUpper: false,
  clustering: 'good',
  stats: 'fresh',
  cache: 'cold',
}

// ─────────────────────────────── structure ───────────────────────────────

export function tableBlocks(rows: number, rowsPerBlock: number): number {
  return Math.max(1, Math.ceil(rows / rowsPerBlock))
}

export interface IndexShape {
  leafBlocks: number
  /** Branch blocks per level, from the level just above the leaves up to the root. */
  branchLevels: number[]
  /** BLEVEL = levels above the leaves; height = BLEVEL + 1. */
  blevel: number
  height: number
}

/** Shape of a B-tree index for `entries` keys (entries whose key is all NULL are not stored). */
export function indexShape(entries: number): IndexShape {
  const leafBlocks = Math.max(1, Math.ceil(entries / LEAF_ENTRIES))
  const branchLevels: number[] = []
  let level = leafBlocks
  while (level > 1) {
    level = Math.ceil(level / BRANCH_FANOUT)
    branchLevels.push(level)
  }
  return { leafBlocks, branchLevels, blevel: branchLevels.length, height: branchLevels.length + 1 }
}

export function clusteringFactor(s: Pick<PlanSettings, 'tableRows' | 'rowsPerBlock' | 'clustering'>): number {
  // Good: index order follows table order, so consecutive entries point into the same block.
  // Bad: almost every entry points to a different block than the previous one.
  return s.clustering === 'good' ? tableBlocks(s.tableRows, s.rowsPerBlock) : s.tableRows
}

// ─────────────────────────────── predicate ───────────────────────────────

export function predicateText(s: PlanSettings): string {
  const col = COLUMN_INFO[s.column].label
  const lit = (v: string, n: string) => (COLUMN_INFO[s.column].type === 'VARCHAR2' && !s.numberLiteral ? `'${v}'` : n)
  switch (s.operator) {
    case '=':
      return s.column === 'deptno' ? `${col} = 10` : s.column === 'sal' ? `${col} = 3000` : s.column === 'ename' ? `${col} = 'KING'` : `${col} = ${lit('7839', '7839')}`
    case 'between':
      return `${col} BETWEEN :lo AND :hi`
    case 'like-prefix':
      return `${col} LIKE 'KI%'`
    case 'like-suffix':
      return `${col} LIKE '%ING'`
    case 'upper-eq':
      return `UPPER(${col}) = 'KING'`
    case 'is-null':
      return `${col} IS NULL`
  }
}

/** Share of rows the predicate returns (the true value; with stale stats the optimizer may believe otherwise). */
export function selectivityOf(s: PlanSettings): number {
  const ndv = COLUMN_INFO[s.column].ndv(s.tableRows)
  switch (s.operator) {
    case '=':
    case 'upper-eq':
      return 1 / ndv
    case 'between':
      return Math.min(1, Math.max(1 / s.tableRows, s.selectivity))
    case 'like-prefix':
      return Math.min(1, 25 / ndv)
    case 'like-suffix':
      return Math.min(1, 50 / ndv)
    case 'is-null':
      return 0.001
  }
}

export type IgnoredReason = 'no-index' | 'function' | 'leading-wildcard' | 'implicit-conversion' | 'nulls'

export const IGNORED_TEXT: Record<IgnoredReason, { title: string; detail: string; fix: string }> = {
  'no-index': { title: 'No index on this column', detail: 'There is no index whose leading column is in the WHERE clause.', fix: 'Create an index on the column if the query is selective.' },
  function: {
    title: 'Function on the column',
    detail: 'The index stores ENAME, not UPPER(ENAME). The optimizer cannot use the ENAME index to find UPPER(ENAME) = \'KING\'.',
    fix: 'Create a function-based index: CREATE INDEX emp_big_upper_ename ON emp_big (UPPER(ename)); then gather statistics.',
  },
  'leading-wildcard': {
    title: 'Leading wildcard',
    detail: "LIKE '%ING' can match anywhere in the sorted key order, so there is no starting point for a range scan.",
    fix: "Use a prefix search (LIKE 'KI%'), or a text index (Oracle Text) for 'contains' searches.",
  },
  'implicit-conversion': {
    title: 'Implicit data type conversion',
    detail: 'EMP_CODE is VARCHAR2 but is compared with the number 7839, so Oracle applies TO_NUMBER(emp_code) to every row: a function on the column.',
    fix: "Compare with a string of the same type: WHERE emp_code = '7839'.",
  },
  nulls: {
    title: 'IS NULL on a single-column B-tree index',
    detail: 'B-tree indexes do not store entries whose indexed columns are all NULL, so the index cannot find those rows.',
    fix: 'Add a NOT NULL constant to the index (e.g. (col, 0)) or use a different access path.',
  },
}

/** Can a B-tree index be used for this predicate at all? (null = yes) */
export function indexIgnoredReason(s: PlanSettings): IgnoredReason | null {
  if (s.operator === 'upper-eq') return s.fbiUpper && s.column === 'ename' ? null : 'function'
  if (!s.indexes[s.column]) return 'no-index'
  if (s.operator === 'like-suffix') return 'leading-wildcard'
  if (s.operator === 'is-null') return 'nulls'
  if (COLUMN_INFO[s.column].type === 'VARCHAR2' && s.numberLiteral && (s.operator === '=' || s.operator === 'between')) return 'implicit-conversion'
  return null
}

// ─────────────────────────────── cost & plan ───────────────────────────────

export interface AccessCost {
  fullScan: number
  /** null when the index cannot be used. */
  index: number | null
}

export function costs(s: PlanSettings, sel = selectivityOf(s)): AccessCost {
  const blocks = tableBlocks(s.tableRows, s.rowsPerBlock)
  const fullScan = Math.ceil(blocks / MBRC) * MREAD_WEIGHT
  if (indexIgnoredReason(s)) return { fullScan, index: null }
  const shape = indexShape(s.tableRows)
  const unique = COLUMN_INFO[s.column].unique && s.operator === '='
  const leaves = unique ? 1 : Math.max(1, Math.ceil(sel * shape.leafBlocks))
  const tableVisits = unique ? 1 : Math.max(1, Math.ceil(sel * clusteringFactor(s)))
  return { fullScan, index: shape.blevel + leaves + tableVisits }
}

export type AccessPath = 'TABLE ACCESS FULL' | 'INDEX UNIQUE SCAN' | 'INDEX RANGE SCAN'

export interface PlanLine {
  id: number
  depth: number
  operation: string
  name: string
  rows: number
  bytes: number
  cost: number
  /** Actual rows (only shown for "DISPLAY_CURSOR" style output). */
  aRows?: number
  predicate?: string
}

export interface PlanChoice {
  path: AccessPath
  /** Estimated costs as the optimizer sees them (stale stats → wrong numbers). */
  estimated: AccessCost
  /** Costs with the real data. */
  actual: AccessCost
  estimatedRows: number
  actualRows: number
  ignored: IgnoredReason | null
  lines: PlanLine[]
}

const ROW_BYTES = 40

/** The plan the (simplified) optimizer picks: the cheaper estimated path. */
export function choosePlan(s: PlanSettings): PlanChoice {
  const ignored = indexIgnoredReason(s)
  const actualSel = selectivityOf(s)
  const est = s.stats === 'stale' ? { ...s, tableRows: Math.max(100, Math.round(s.tableRows * STALE_FACTOR)) } : s
  const estimated = costs(est, selectivityOf(est))
  const actual = costs(s, actualSel)
  const useIndex = estimated.index !== null && estimated.index < estimated.fullScan
  const unique = COLUMN_INFO[s.column].unique && s.operator === '='
  const path: AccessPath = !useIndex ? 'TABLE ACCESS FULL' : unique ? 'INDEX UNIQUE SCAN' : 'INDEX RANGE SCAN'
  const estimatedRows = Math.max(1, Math.round(selectivityOf(est) * est.tableRows))
  const actualRows = Math.max(1, Math.round(actualSel * s.tableRows))
  const pred = predicateText(s)
  const idx = s.operator === 'upper-eq' ? 'EMP_BIG_UPPER_ENAME' : COLUMN_INFO[s.column].index
  const lines: PlanLine[] = useIndex
    ? [
        { id: 0, depth: 0, operation: 'SELECT STATEMENT', name: '', rows: estimatedRows, bytes: estimatedRows * ROW_BYTES, cost: estimated.index!, aRows: actualRows },
        { id: 1, depth: 1, operation: 'TABLE ACCESS BY INDEX ROWID', name: 'EMP_BIG', rows: estimatedRows, bytes: estimatedRows * ROW_BYTES, cost: estimated.index!, aRows: actualRows },
        { id: 2, depth: 2, operation: path, name: idx, rows: estimatedRows, bytes: 0, cost: estimated.index! - Math.max(1, unique ? 1 : Math.ceil(selectivityOf(est) * clusteringFactor(est))), aRows: actualRows, predicate: `access(${pred})` },
      ]
    : [
        { id: 0, depth: 0, operation: 'SELECT STATEMENT', name: '', rows: estimatedRows, bytes: estimatedRows * ROW_BYTES, cost: estimated.fullScan, aRows: actualRows },
        { id: 1, depth: 1, operation: 'TABLE ACCESS FULL', name: 'EMP_BIG', rows: estimatedRows, bytes: estimatedRows * ROW_BYTES, cost: estimated.fullScan, aRows: actualRows, predicate: `filter(${pred})` },
      ]
  return { path, estimated, actual, estimatedRows, actualRows, ignored, lines }
}

/** The plan of a given access path, whether or not the optimizer would pick it (to show "full scan vs index" side by side). */
export function planFor(s: PlanSettings, path: 'full' | 'index'): PlanLine[] {
  const fresh = { ...s, stats: 'fresh' as const }
  if (path === 'full') return choosePlan({ ...fresh, indexes: { empno: false, sal: false, deptno: false, ename: false, emp_code: false }, fbiUpper: false }).lines
  const chosen = choosePlan(fresh)
  if (chosen.path !== 'TABLE ACCESS FULL' || chosen.ignored) return chosen.lines
  return forcedIndexLines(fresh)
}

function forcedIndexLines(s: PlanSettings): PlanLine[] {
  const c = costs(s)
  const rows = Math.max(1, Math.round(selectivityOf(s) * s.tableRows))
  const unique = COLUMN_INFO[s.column].unique && s.operator === '='
  const tableCost = unique ? 1 : Math.max(1, Math.ceil(selectivityOf(s) * clusteringFactor(s)))
  return [
    { id: 0, depth: 0, operation: 'SELECT STATEMENT', name: '', rows, bytes: rows * ROW_BYTES, cost: c.index ?? 0, aRows: rows },
    { id: 1, depth: 1, operation: 'TABLE ACCESS BY INDEX ROWID', name: 'EMP_BIG', rows, bytes: rows * ROW_BYTES, cost: c.index ?? 0, aRows: rows },
    { id: 2, depth: 2, operation: unique ? 'INDEX UNIQUE SCAN' : 'INDEX RANGE SCAN', name: COLUMN_INFO[s.column].index, rows, bytes: 0, cost: Math.max(1, (c.index ?? 1) - tableCost), aRows: rows, predicate: `access(${predicateText(s)})` },
  ]
}

/** Selectivity at which the full scan becomes cheaper than the index (range predicate on the given settings). */
export function crossoverSelectivity(s: PlanSettings): number {
  let lo = 1 / s.tableRows
  let hi = 1
  const fullCost = costs({ ...s, operator: 'between' }).fullScan
  const idxCost = (sel: number) => costs({ ...s, operator: 'between', selectivity: sel }, sel).index ?? Infinity
  if (idxCost(lo) >= fullCost) return lo
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (idxCost(mid) < fullCost) lo = mid
    else hi = mid
  }
  return hi
}

// ─────────────────────────────── work done (counters) ───────────────────────────────

export interface AccessWork {
  /** Logical reads (consistent gets). */
  logicalReads: number
  physicalReads: number
  /** Read calls to disk (a multiblock read fetches up to MBRC blocks in one call). */
  ioCalls: number
  elapsedMs: number
  waitEvent: 'db file scattered read' | 'db file sequential read' | null
  /** Index blocks visited (root, branches, leaves). */
  indexBlocks: number
  /** Table block visits by ROWID (with repeats). */
  tableVisits: number
  /** Distinct table blocks touched. */
  distinctTableBlocks: number
}

export function fullScanWork(s: PlanSettings): AccessWork {
  const blocks = tableBlocks(s.tableRows, s.rowsPerBlock)
  const calls = Math.ceil(blocks / MBRC)
  const cold = s.cache === 'cold'
  return {
    logicalReads: blocks,
    physicalReads: cold ? blocks : 0,
    ioCalls: cold ? calls : 0,
    elapsedMs: cold ? calls * MREAD_MS : blocks * LOGICAL_READ_MS,
    waitEvent: cold ? 'db file scattered read' : null,
    indexBlocks: 0,
    tableVisits: blocks,
    distinctTableBlocks: blocks,
  }
}

/** Work of the index path (even when the optimizer would not choose it). null when the index cannot be used. */
export function indexWork(s: PlanSettings): AccessWork | null {
  if (indexIgnoredReason(s)) return null
  const shape = indexShape(s.tableRows)
  const blocks = tableBlocks(s.tableRows, s.rowsPerBlock)
  const rows = Math.max(1, Math.round(selectivityOf(s) * s.tableRows))
  const unique = COLUMN_INFO[s.column].unique && s.operator === '='
  const leaves = unique ? 1 : Math.max(1, Math.ceil(rows / LEAF_ENTRIES))
  const indexBlocks = shape.blevel + leaves
  // Good clustering: matching rows sit together, so a block is visited once for many rows.
  const tableVisits = unique ? 1 : s.clustering === 'good' ? Math.max(1, Math.ceil(rows / s.rowsPerBlock)) : rows
  const distinctTableBlocks = Math.min(blocks, s.clustering === 'good' ? tableVisits : Math.round(blocks * (1 - Math.exp(-rows / blocks))))
  const cold = s.cache === 'cold'
  const physical = cold ? indexBlocks + Math.max(1, distinctTableBlocks) : 0
  const logical = indexBlocks + tableVisits
  return {
    logicalReads: logical,
    physicalReads: physical,
    ioCalls: physical,
    elapsedMs: cold ? physical * SREAD_MS + (logical - physical) * LOGICAL_READ_MS : logical * LOGICAL_READ_MS,
    waitEvent: cold ? 'db file sequential read' : null,
    indexBlocks,
    tableVisits,
    distinctTableBlocks: Math.max(1, distinctTableBlocks),
  }
}

// ─────────────────────────────── drawing helpers ───────────────────────────────

/** Leaf block (in the real index) that holds a key, for EMPNO-like keys 1..rows. */
export function leafOfKey(key: number, rows: number): number {
  const shape = indexShape(rows)
  return Math.min(shape.leafBlocks - 1, Math.floor((Math.max(1, Math.min(rows, key)) - 1) / LEAF_ENTRIES))
}

/** Table block holding EMPNO `key` (rows were loaded in EMPNO order). */
export function blockOfKey(key: number, rowsPerBlock: number): number {
  return Math.floor((key - 1) / rowsPerBlock)
}

/** A plausible extended ROWID for a row (object 73196, file 4, block, row slot). Base64 as Oracle prints it. */
export function rowidFor(block: number, slot: number): string {
  const b64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  const enc = (n: number, len: number) => {
    let out = ''
    for (let i = 0; i < len; i++) {
      out = b64[n % 64] + out
      n = Math.floor(n / 64)
    }
    return out
  }
  return enc(73196, 6) + enc(4, 3) + enc(130 + block, 6) + enc(slot, 3)
}

/** Deterministic pseudo-random table blocks for badly clustered rows. */
export function scatteredBlocks(count: number, blocks: number, seed = 7): number[] {
  const out: number[] = []
  let x = seed
  for (let i = 0; i < count; i++) {
    x = (x * 1103515245 + 12345) % 2147483648
    out.push(x % blocks)
  }
  return out
}

// ─────────────────────────────── join plan (scenario 4) ───────────────────────────────

/** DBMS_XPLAN-style plan of the EMP_BIG / DEPT join (illustrative numbers). Execution order: 3, 2, 5, 4, 1, 0. */
export const JOIN_PLAN: PlanLine[] = [
  { id: 0, depth: 0, operation: 'SELECT STATEMENT', name: '', rows: 1, bytes: 33, cost: 4 },
  { id: 1, depth: 1, operation: 'NESTED LOOPS', name: '', rows: 1, bytes: 33, cost: 4 },
  { id: 2, depth: 2, operation: 'TABLE ACCESS BY INDEX ROWID', name: 'EMP_BIG', rows: 1, bytes: 20, cost: 3 },
  { id: 3, depth: 3, operation: 'INDEX UNIQUE SCAN', name: 'EMP_BIG_PK', rows: 1, bytes: 0, cost: 2, predicate: 'access("E"."EMPNO"=7839)' },
  { id: 4, depth: 2, operation: 'TABLE ACCESS BY INDEX ROWID', name: 'DEPT', rows: 1, bytes: 13, cost: 1 },
  { id: 5, depth: 3, operation: 'INDEX UNIQUE SCAN', name: 'PK_DEPT', rows: 1, bytes: 0, cost: 0, predicate: 'access("E"."DEPTNO"="D"."DEPTNO")' },
]
export const JOIN_EXEC_ORDER = [3, 2, 5, 4, 1, 0]
/** Parent of each plan line (the tree). */
export const JOIN_PARENT: Record<number, number | null> = { 0: null, 1: 0, 2: 1, 3: 2, 4: 1, 5: 4 }

/** Stale statistics example: estimated vs actual rows (DISPLAY_CURSOR with ALLSTATS LAST). */
export const STALE_PLAN: { before: PlanLine[]; after: PlanLine[] } = {
  before: [
    { id: 0, depth: 0, operation: 'SELECT STATEMENT', name: '', rows: 1, bytes: 40, cost: 3, aRows: 48_000 },
    { id: 1, depth: 1, operation: 'TABLE ACCESS BY INDEX ROWID', name: 'EMP_BIG', rows: 1, bytes: 40, cost: 3, aRows: 48_000 },
    { id: 2, depth: 2, operation: 'INDEX RANGE SCAN', name: 'EMP_BIG_SAL_IDX', rows: 1, bytes: 0, cost: 2, aRows: 48_000, predicate: 'access("SAL">=4000)' },
  ],
  after: [
    { id: 0, depth: 0, operation: 'SELECT STATEMENT', name: '', rows: 47_900, bytes: 1_916_000, cost: 157, aRows: 48_000 },
    { id: 1, depth: 1, operation: 'TABLE ACCESS FULL', name: 'EMP_BIG', rows: 47_900, bytes: 1_916_000, cost: 157, aRows: 48_000, predicate: 'filter("SAL">=4000)' },
  ],
}

import type { CameraTarget, Scenario } from '../types'

/**
 * Execution Plans & B-tree Indexes module. These scenarios drive the split view
 * (full table scan on the left, index access on the right) through `step.plan`;
 * every number shown comes from simulation/planSimulator.ts (a SIMPLIFIED teaching model).
 */

// The split view has its own cameras; the architecture camera target is unused.
const PLAN_CAM: CameraTarget = { position: [0, 0, 20], lookAt: [0, 0, 0] }
const base = { highlight: [], packetPath: [], cameraTarget: PLAN_CAM }

const Q1 = 'SELECT * FROM emp_big WHERE empno = 7839;'
const Q2 = 'SELECT * FROM emp_big WHERE sal BETWEEN :lo AND :hi;'
const Q4 = 'SELECT e.ename, d.dname\n  FROM emp_big e JOIN dept d ON e.deptno = d.deptno\n WHERE e.empno = 7839;'

export const planScenarios: Scenario[] = [
  // ─────────────────────────────── Scenario 1 ───────────────────────────────
  {
    id: 'plans-full-vs-index',
    title: 'Plans 1: One row, full scan vs index unique scan',
    summary:
      'EMP_BIG has 100,000 rows in 1,250 blocks and a primary key index EMP_BIG_PK on EMPNO. Watch the same one-row query done two ways: reading every block below the high-water mark, or walking 3 index blocks and reading 1 table block.',
    sqlExample: Q1,
    module: 'plans',
    plan: { base: { column: 'empno', operator: '=' } },
    result: { columns: ['EMPNO', 'ENAME', 'JOB', 'SAL', 'DEPTNO'], rows: [['7839', 'KING', 'PRESIDENT', '5000', '10']] },
    steps: [
      {
        ...base,
        id: 'p1-query',
        title: 'The query: find one employee',
        explanation:
          'We want one row out of 100,000. The table is stored in 1,250 blocks below its high-water mark (HWM), and EMP_BIG_PK is a B-tree index on EMPNO with height 3: root, branch, leaf. The optimizer can read the table directly or go through the index.',
        whyItMatters: 'Every SQL tuning question starts here: how many blocks does each access path have to touch to get the rows?',
        views: ['DBA_TABLES (BLOCKS, NUM_ROWS)', 'DBA_INDEXES (BLEVEL, LEAF_BLOCKS)'],
        packetLabel: 'one row out of 100,000',
        plan: { left: 'idle', right: 'idle' },
        travelSeconds: 1.2,
      },
      {
        ...base,
        id: 'p1-full',
        title: 'Full table scan: every block up to the HWM',
        explanation:
          'TABLE ACCESS FULL reads every formatted block below the HWM, even though only one row matches. It uses multiblock reads: with DB_FILE_MULTIBLOCK_READ_COUNT = 8 that is 1,250 blocks in 157 I/O calls, waiting on "db file scattered read".',
        notes: [
          'Blocks above the HWM were allocated but never used, so the scan stops at the HWM.',
          'Large serial scans may read with "direct path read" into the PGA instead of the buffer cache.',
        ],
        whyItMatters: 'A full scan costs the same whether it returns 1 row or all of them: the work depends on the table size (up to the HWM), not on the result.',
        views: ['V$SESSION (EVENT)', 'V$SYSTEM_EVENT', 'DB_FILE_MULTIBLOCK_READ_COUNT'],
        waitEvent: 'db file scattered read',
        packetLabel: '1,250 blocks, 8 per read',
        plan: { left: 'scan', right: 'idle' },
        travelSeconds: 5,
      },
      {
        ...base,
        id: 'p1-walk',
        title: 'Index unique scan: root → branch → leaf',
        explanation:
          'INDEX UNIQUE SCAN starts at the root block, which says which branch block covers 7839; the branch block points to one leaf block. Three blocks, each read with a single-block read ("db file sequential read").',
        notes: ['Branch blocks hold the lowest key of each child and a pointer to it.', 'Leaf blocks hold the sorted keys with their ROWIDs.'],
        whyItMatters: 'The height of a B-tree grows very slowly with the table: most indexes have a height of 2 to 4, so a lookup reads only a few blocks.',
        views: ['DBA_INDEXES (BLEVEL, LEAF_BLOCKS)', 'DBA_IND_COLUMNS'],
        waitEvent: 'db file sequential read',
        packetLabel: 'root → branch → leaf',
        plan: { left: 'done', right: 'walk' },
        travelSeconds: 3,
      },
      {
        ...base,
        id: 'p1-rowid',
        title: 'TABLE ACCESS BY INDEX ROWID',
        explanation:
          'The leaf entry holds the key and the ROWID of the row: object, file, block and row slot. Oracle follows the ROWID straight to the one table block that holds KING. That is the fourth and last block.',
        whyItMatters: 'A ROWID is the fastest way to a single row. The index gives you the ROWIDs; the table access is a separate step (and a separate line in the plan).',
        views: ['DBMS_ROWID', 'V$SESSION (EVENT)'],
        waitEvent: 'db file sequential read',
        packetLabel: 'KEY 7839 | ROWID → table block',
        plan: { left: 'done', right: 'rowid' },
        travelSeconds: 2.2,
      },
      {
        ...base,
        id: 'p1-result',
        title: 'The row comes back',
        explanation:
          'Both paths return the same single row. The difference is only the work: which blocks were visited, how many I/O calls were made and how long the session waited.',
        showResult: true,
        packetLabel: 'KING returned',
        plan: { left: 'done', right: 'done' },
        travelSeconds: 1.2,
      },
      {
        ...base,
        id: 'p1-compare',
        title: 'Compare the work',
        explanation:
          'Full scan: 1,250 blocks in 157 I/O calls. Index: 4 blocks in 4 I/O calls. Press Race to run both at once, timed by their simulated elapsed time, or switch on "Blocks already in buffer cache" to see the physical reads disappear.',
        whyItMatters: 'Logical reads (consistent gets) are the best single measure of the work a query does; physical reads depend on what happens to be cached.',
        views: ['V$SQL (BUFFER_GETS, DISK_READS)', 'AUTOTRACE statistics'],
        packetLabel: '1,250 vs 4 blocks',
        plan: { left: 'done', right: 'done', compare: true },
        travelSeconds: 1.5,
      },
      {
        ...base,
        id: 'p1-plans',
        title: 'Both plans side by side',
        explanation:
          'The optimizer estimates the cost of each path and picks the cheapest. Here it is TABLE ACCESS BY INDEX ROWID on top of INDEX UNIQUE SCAN EMP_BIG_PK. The child line (the index scan) runs first and passes ROWIDs up to its parent.',
        whyItMatters: 'Reading a plan is reading this tree: the index line feeds its parent. The costs shown come from a simplified teaching model, not from Oracle.',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR', 'V$SQL_PLAN'],
        packetLabel: 'optimizer picks the lower cost',
        plan: { left: 'done', right: 'done', plans: true, costBars: true, compare: true },
        travelSeconds: 1.5,
      },
    ],
  },

  // ─────────────────────────────── Scenario 2 ───────────────────────────────
  {
    id: 'plans-selectivity',
    title: 'Plans 2: Range scan and the selectivity crossover',
    summary:
      'A range of salaries through the non-unique index EMP_BIG_SAL_IDX. Move the selectivity slider from 0.1% to 50% and flip the clustering factor to see where the full table scan becomes cheaper than the index.',
    sqlExample: Q2,
    module: 'plans',
    plan: { base: { column: 'sal', operator: 'between' }, interactive: true },
    steps: [
      {
        ...base,
        id: 'p2-query',
        title: 'A range query',
        explanation:
          'BETWEEN returns many rows, so the index can no longer stop at one entry. Use the slider in the side panel to choose how many rows the range returns: the more rows, the more leaf blocks and table blocks the index path has to visit.',
        whyItMatters: 'Selectivity, the share of rows a predicate returns, is the single most important input to the access path decision.',
        views: ['USER_TAB_COL_STATISTICS (NUM_DISTINCT, histograms)'],
        packetLabel: 'sal BETWEEN :lo AND :hi',
        plan: { left: 'idle', right: 'idle' },
        travelSeconds: 1.2,
      },
      {
        ...base,
        id: 'p2-walk',
        title: 'Walk down to the first matching key',
        explanation:
          'INDEX RANGE SCAN walks root → branch → leaf to the first key that is ≥ :lo, exactly like a unique scan. From there it no longer goes back to the root.',
        waitEvent: 'db file sequential read',
        views: ['DBA_INDEXES', 'DBA_IND_COLUMNS'],
        packetLabel: 'first key ≥ :lo',
        plan: { left: 'idle', right: 'walk' },
        travelSeconds: 2.5,
      },
      {
        ...base,
        id: 'p2-range',
        title: 'Sideways along the leaves, one ROWID per row',
        explanation:
          'The scan follows the links between leaf blocks until the key passes :hi. Every entry gives a ROWID, and each ROWID means a visit to a table block (TABLE ACCESS BY INDEX ROWID). The arrows show where the rows live in the table.',
        notes: ['Leaf blocks are linked in both directions, so a range scan (or an ORDER BY ... DESC) just walks sideways.'],
        waitEvent: 'db file sequential read',
        packetLabel: 'leaf → next leaf → …',
        plan: { left: 'idle', right: 'rowid' },
        travelSeconds: 4,
      },
      {
        ...base,
        id: 'p2-cf',
        title: 'The clustering factor',
        explanation:
          'The clustering factor counts how often the next index entry points to a different table block than the previous one. GOOD (close to the number of blocks): matching rows sit together and each table block is read once. BAD (close to the number of rows): almost every row is in another block. Flip the toggle and watch the arrows and the counters.',
        whyItMatters: 'Two indexes with the same selectivity can have very different costs. A bad clustering factor is a common reason the optimizer prefers a full scan.',
        views: ['DBA_INDEXES (CLUSTERING_FACTOR)', 'DBA_TABLES (BLOCKS, NUM_ROWS)'],
        packetLabel: 'GOOD ≈ blocks, BAD ≈ rows',
        plan: { left: 'idle', right: 'done' },
        travelSeconds: 1.5,
      },
      {
        ...base,
        id: 'p2-full',
        title: 'The full scan does not care about selectivity',
        explanation:
          'The full table scan still reads 1,250 blocks in 157 multiblock reads, whatever the range. Its cost is a flat line; the index cost grows with every row the range returns.',
        waitEvent: 'db file scattered read',
        packetLabel: 'flat cost: 157',
        plan: { left: 'scan', right: 'done' },
        travelSeconds: 4,
      },
      {
        ...base,
        id: 'p2-crossover',
        title: 'The crossover: the optimizer picks by cost',
        explanation:
          'With a GOOD clustering factor the index wins up to about 9% of the rows in this model; with a BAD one, only up to about 0.15%. Move the slider across the crossover mark and watch "Optimizer picks" change. Indexes are not always faster.',
        notes: ['This is a SIMPLIFIED teaching cost model. Real Oracle costs also use CPU cost, system statistics, caching assumptions and more.'],
        whyItMatters: 'When someone says "it has an index, why is it doing a full scan?", the answer is often that the full scan really is cheaper for that many rows.',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR', 'DBA_INDEXES (CLUSTERING_FACTOR)'],
        packetLabel: 'cheapest estimated cost wins',
        plan: { left: 'done', right: 'done', compare: true, plans: true },
        travelSeconds: 1.5,
      },
    ],
  },

  // ─────────────────────────────── Scenario 3 ───────────────────────────────
  {
    id: 'plans-index-ignored',
    title: "Plans 3: Why isn't my index used?",
    summary:
      'Four queries that look like they should use an index but do not: a function on the column, a leading wildcard, an implicit data type conversion and a low-selectivity column. Then fix two of them and watch the index walk work again.',
    sqlExample: "SELECT * FROM emp_big WHERE UPPER(ename) = 'KING';",
    module: 'plans',
    plan: { base: { column: 'ename', operator: 'upper-eq' } },
    steps: [
      {
        ...base,
        id: 'p3-function',
        title: "a) UPPER(ename) = 'KING': a function on the column",
        explanation:
          "The index EMP_BIG_ENAME_IDX stores ENAME values, sorted. The query asks for UPPER(ENAME), a value the index does not contain, so the optimizer cannot use it and scans the whole table.",
        whyItMatters: 'Any function or expression on an indexed column (UPPER, TRUNC, NVL, col + 1) hides the column from a normal index.',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR', 'DBA_IND_COLUMNS'],
        waitEvent: 'db file scattered read',
        packetLabel: 'Index ignored: function on the column',
        plan: { settings: { column: 'ename', operator: 'upper-eq', fbiUpper: false }, left: 'scan', right: 'ignored', stamp: true, plans: true, sql: "SELECT * FROM emp_big WHERE UPPER(ename) = 'KING';" },
        travelSeconds: 3,
      },
      {
        ...base,
        id: 'p3-wildcard',
        title: "b) ename LIKE '%ING': a leading wildcard",
        explanation:
          "Keys in the index are sorted from the first character. '%ING' can match anywhere, so there is no place in the tree to start a range scan. A prefix such as LIKE 'KI%' can use the index.",
        whyItMatters: "Search boxes that wrap the user's text in %...% always scan. Use a prefix search or Oracle Text for 'contains' searches.",
        views: ['DBMS_XPLAN.DISPLAY_CURSOR'],
        packetLabel: 'Index ignored: leading wildcard',
        plan: { settings: { column: 'ename', operator: 'like-suffix' }, left: 'done', right: 'ignored', stamp: true, sql: "SELECT * FROM emp_big WHERE ename LIKE '%ING';" },
        travelSeconds: 1.5,
      },
      {
        ...base,
        id: 'p3-conversion',
        title: 'c) emp_code = 7839: an implicit conversion',
        explanation:
          "EMP_CODE is a VARCHAR2 column, but the literal 7839 is a NUMBER. Oracle converts the column, not the literal: the predicate becomes TO_NUMBER(emp_code) = 7839, which is a function on the column, so the index on EMP_CODE is ignored.",
        notes: ['Look for TO_NUMBER, TO_CHAR or INTERNAL_FUNCTION on the column in the Predicate Information of the plan.'],
        whyItMatters: 'Implicit conversions often come from application bind variables of the wrong type and are easy to miss in the SQL text.',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR (Predicate Information)', 'DBA_TAB_COLUMNS (DATA_TYPE)'],
        packetLabel: 'Index ignored: TO_NUMBER(emp_code)',
        plan: { settings: { column: 'emp_code', operator: '=', numberLiteral: true }, left: 'done', right: 'ignored', stamp: true, sql: 'SELECT * FROM emp_big WHERE emp_code = 7839;' },
        travelSeconds: 1.5,
      },
      {
        ...base,
        id: 'p3-selectivity',
        title: 'd) deptno = 10: the index is usable but not worth it',
        explanation:
          'DEPTNO has only 3 distinct values, so deptno = 10 returns about 33% of the rows. The index could be used, but walking a third of the leaves and visiting a table block for every row costs far more than one full scan, so the optimizer ignores it.',
        whyItMatters: 'Low-selectivity columns rarely benefit from a B-tree index on their own. The optimizer is right to skip it.',
        views: ['USER_TAB_COL_STATISTICS (NUM_DISTINCT)', 'DBA_INDEXES (DISTINCT_KEYS)'],
        packetLabel: 'Index not chosen: 33% of the rows',
        plan: {
          settings: { column: 'deptno', operator: '=', indexes: { empno: true, sal: true, deptno: true, ename: true, emp_code: true } },
          left: 'done',
          right: 'rowid',
          stamp: true,
          costBars: true,
          compare: true,
          sql: 'SELECT * FROM emp_big WHERE deptno = 10;',
        },
        travelSeconds: 4,
      },
      {
        ...base,
        id: 'p3-fix-fbi',
        title: 'Fix a): a function-based index on UPPER(ename)',
        explanation:
          'CREATE INDEX emp_big_upper_ename ON emp_big (UPPER(ename)); stores the result of UPPER(ENAME) as the key. Now the predicate matches the index, and the walk goes root → branch → leaf → table again. Gather statistics after creating it.',
        notes: ['The function-based index is listed in DBA_IND_EXPRESSIONS.'],
        whyItMatters: 'When the application must search case-insensitively, index the expression it really uses.',
        views: ['DBA_IND_EXPRESSIONS', 'DBMS_STATS.GATHER_TABLE_STATS'],
        waitEvent: 'db file sequential read',
        packetLabel: 'FBI: UPPER(ENAME) → ROWID',
        plan: { settings: { column: 'ename', operator: 'upper-eq', fbiUpper: true }, left: 'done', right: 'walk-rowid', plans: true, sql: "CREATE INDEX emp_big_upper_ename ON emp_big (UPPER(ename));\nSELECT * FROM emp_big WHERE UPPER(ename) = 'KING';" },
        travelSeconds: 4,
      },
      {
        ...base,
        id: 'p3-fix-literal',
        title: "Fix c): compare with a string, '7839'",
        explanation:
          "WHERE emp_code = '7839' compares VARCHAR2 with VARCHAR2: no conversion, so the unique index on EMP_CODE is used. In applications, bind the variable with the column's data type.",
        waitEvent: 'db file sequential read',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR', 'V$SQL_BIND_CAPTURE'],
        packetLabel: "emp_code = '7839' → index",
        plan: { settings: { column: 'emp_code', operator: '=', numberLiteral: false }, left: 'done', right: 'walk-rowid', plans: true, sql: "SELECT * FROM emp_big WHERE emp_code = '7839';" },
        travelSeconds: 4,
      },
      {
        ...base,
        id: 'p3-summary',
        title: 'Checklist: why an index is ignored',
        explanation:
          'Before blaming the optimizer, check the predicate: a function or expression on the column, a leading wildcard, an implicit conversion, IS NULL on a single-column B-tree (entries whose indexed columns are all NULL are not stored), or simply too many rows.',
        whyItMatters: 'These five causes explain most "my index is not used" tickets a new DBA will see.',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR', 'DBA_INDEXES', 'DBA_IND_COLUMNS', 'DBA_IND_EXPRESSIONS'],
        packetLabel: 'function · wildcard · conversion · NULL · selectivity',
        plan: { settings: { column: 'emp_code', operator: '=', numberLiteral: false }, left: 'done', right: 'done' },
        travelSeconds: 1.5,
      },
    ],
  },

  // ─────────────────────────────── Scenario 4 ───────────────────────────────
  {
    id: 'plans-reading',
    title: 'Plans 4: Reading an execution plan',
    summary:
      'A join of EMP_BIG and DEPT shown as a DBMS_XPLAN table and as a tree. Watch the execution order (children before parents), compare estimated with actual rows, and fix a plan that went wrong because of stale statistics.',
    sqlExample: Q4,
    module: 'plans',
    steps: [
      {
        ...base,
        id: 'p4-table',
        title: 'The plan as DBMS_XPLAN shows it',
        explanation:
          'EXPLAIN PLAN FOR <query>; then SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY); prints one line per operation: Id, Operation, Name, Rows, Bytes and Cost. The indentation of Operation shows the tree.',
        notes: ['Rows = estimated rows that line returns. Cost = the optimizer\'s estimated cost (cumulative: it includes the children).'],
        whyItMatters: 'Every tuning conversation uses this layout; reading it fluently is a core DBA skill.',
        views: ['EXPLAIN PLAN', 'DBMS_XPLAN.DISPLAY', 'PLAN_TABLE'],
        packetLabel: 'one line per operation',
        plan: { layout: 'tree', tree: 'join', left: 'idle', xplan: 'explain', sql: Q4 },
        travelSeconds: 1.5,
      },
      {
        ...base,
        id: 'p4-tree',
        title: 'Read it as a tree',
        explanation:
          'A line\'s children are the lines indented one level under it. NESTED LOOPS (1) has two children: the EMP_BIG access (2) and the DEPT access (4). Each TABLE ACCESS BY INDEX ROWID has its index scan as its child.',
        whyItMatters: 'The Id order is just the print order. The tree tells you what feeds what.',
        views: ['DBMS_XPLAN.DISPLAY', 'V$SQL_PLAN (ID, PARENT_ID, DEPTH)'],
        packetLabel: 'parent ← children',
        plan: { layout: 'tree', tree: 'join', left: 'idle', xplan: 'explain', sql: Q4 },
        travelSeconds: 1.5,
      },
      {
        ...base,
        id: 'p4-exec',
        title: 'Execution order: children run before their parent',
        explanation:
          'Start at the deepest, first child and work up: 3 INDEX UNIQUE SCAN EMP_BIG_PK gives a ROWID to 2, which reads the EMP_BIG row; then 5 PK_DEPT gives a ROWID to 4 for the DEPT row; 1 NESTED LOOPS joins them and 0 returns the row. Order: 3 → 2 → 5 → 4 → 1 → 0.',
        notes: ['For a nested loop, the second child (DEPT) runs once for every row the first child returns.'],
        whyItMatters: 'Finding the first operation that runs is usually where you find the problem: a bad starting point makes the whole join slow.',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR', 'V$SQL_PLAN'],
        packetLabel: '3 → 2 → 5 → 4 → 1 → 0',
        plan: { layout: 'tree', tree: 'join', left: 'scan', animateExec: true, xplan: 'explain', sql: Q4 },
        travelSeconds: 7,
      },
      {
        ...base,
        id: 'p4-actual',
        title: 'Estimated (EXPLAIN PLAN) vs actual (DISPLAY_CURSOR)',
        explanation:
          'EXPLAIN PLAN shows the plan the optimizer would choose now, without running the query, and may differ from the plan really used (for example with bind variables). DBMS_XPLAN.DISPLAY_CURSOR shows the plan of the cursor in the shared pool, and with the GATHER_PLAN_STATISTICS hint and format ALLSTATS LAST it adds A-Rows: the rows each line really returned.',
        whyItMatters: 'Always look at the actual plan of the slow execution (V$SQL_PLAN, DISPLAY_CURSOR or AWR), not at a fresh EXPLAIN PLAN.',
        views: ['DBMS_XPLAN.DISPLAY_CURSOR', "format => 'ALLSTATS LAST'", 'V$SQL_PLAN_STATISTICS_ALL'],
        packetLabel: 'E-Rows vs A-Rows',
        plan: { layout: 'tree', tree: 'join', left: 'done', xplan: 'cursor', sql: "SELECT /*+ GATHER_PLAN_STATISTICS */ ...;\nSELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR(format => 'ALLSTATS LAST'));" },
        travelSeconds: 1.5,
      },
      {
        ...base,
        id: 'p4-stale',
        title: 'Stale statistics: estimate 1 row, actual 48,000',
        explanation:
          'Statistics were gathered when EMP_BIG was almost empty; then a load added 100,000 rows. For sal >= 4000 the optimizer estimates 1 row (E-Rows) and picks an index range scan, but the query really returns 48,000 rows (A-Rows), each with a table block visit.',
        notes: ['A big gap between E-Rows and A-Rows on a line is the classic sign of bad statistics.'],
        whyItMatters: 'The optimizer is only as good as its statistics. Wrong estimates lead to wrong plans.',
        views: ['USER_TAB_STATISTICS (NUM_ROWS, LAST_ANALYZED, STALE_STATS)', 'DBMS_XPLAN.DISPLAY_CURSOR'],
        packetLabel: 'E-Rows 1, A-Rows 48,000',
        plan: { layout: 'tree', tree: 'stale-before', left: 'scan', animateExec: true, xplan: 'cursor', sql: 'SELECT * FROM emp_big WHERE sal >= 4000;' },
        travelSeconds: 4,
      },
      {
        ...base,
        id: 'p4-gather',
        title: 'Fix: gather statistics',
        explanation:
          "EXEC DBMS_STATS.GATHER_TABLE_STATS(user, 'EMP_BIG'); refreshes the table, column and index statistics. The next hard parse estimates about 47,900 rows and picks a full table scan, and E-Rows now match A-Rows.",
        whyItMatters: 'After large loads, gather statistics (or let the automatic statistics job do it) before users run queries on the new data.',
        views: ['DBMS_STATS.GATHER_TABLE_STATS', 'USER_TAB_STATISTICS', 'DBA_TAB_STATS_HISTORY'],
        packetLabel: 'estimates match reality',
        plan: { layout: 'tree', tree: 'stale-after', left: 'scan', animateExec: true, xplan: 'cursor', sql: "EXEC DBMS_STATS.GATHER_TABLE_STATS(user, 'EMP_BIG');\nSELECT * FROM emp_big WHERE sal >= 4000;" },
        travelSeconds: 3,
      },
    ],
  },

  // ─────────────────────────────── Index Lab sandbox ───────────────────────────────
  {
    id: 'index-lab',
    title: 'Index Lab',
    summary: 'Free play with the plan simulator: table size, predicate, indexes, clustering factor, statistics and cache.',
    sqlExample: 'SELECT * FROM emp_big WHERE ...',
    module: 'plans',
    planSandbox: true,
    hidden: true,
    steps: [],
  },
]

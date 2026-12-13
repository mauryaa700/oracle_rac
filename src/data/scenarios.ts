import type { CameraTarget, Scenario, ScenarioStep, SimulationOptions, UndoWorldState } from '../types'
import { DEFAULT_UNDO_LAB, getUndoSimulation, type UndoLabSettings } from '../simulation/undoSimulator'
import { planScenarios } from './planScenarios'
import { dgScenarios } from './dgScenarios'
import { racScenarios } from './racScenarios'

/**
 * Scenarios are pure data. The animation engine reads a scenario and plays it,
 * so a new scenario can be added here without touching any engine code.
 */

// ─────────────────────────────── camera presets ───────────────────────────────
const CAM = {
  client: { position: [-1.5, 13, 15], lookAt: [-1.5, 8.5, 1] },
  serverClose: { position: [7.5, 11.5, 8.5], lookAt: [4.8, 9, 1] },
  dictCache: { position: [3, 11, 15], lookAt: [0, 5.8, -0.6] },
  libraryLookup: { position: [1, 11, 14], lookAt: [-2.5, 5.6, -1] },
  sharedPool: { position: [-2, 9, 10], lookAt: [-5, 3.8, -2.2] },
  hardParse: { position: [-1, 9.5, 11], lookAt: [-4, 4.5, -1.8] },
  bufferLookup: { position: [11, 10.5, 13], lookAt: [4, 5.5, -1] },
  diskRead: { position: [14, 2.5, 15], lookAt: [3.8, -1, -1] },
  bufferClose: { position: [8.5, 7.5, 7], lookAt: [4, 3.2, -2.2] },
  fetch: { position: [4, 13, 22], lookAt: [-0.5, 6, 0] },
  undo: { position: [14, 6, 20], lookAt: [2, 1.5, 1.5] },
  redoBuffer: { position: [2, 11, 17], lookAt: [-1, 6, 1] },
  lgwrFlush: { position: [2, 3, 16], lookAt: [-7, -0.5, 1] },
  commitReturn: { position: [6, 9, 22], lookAt: [-2, 5, 2] },
  dbwnIdle: { position: [13, 5, 15], lookAt: [3.8, 0, 0] },
  ckpt: { position: [0, 4, 13], lookAt: [-3.6, 0.4, 3.9] },
  ckptDbwn: { position: [2, 4, 14], lookAt: [0, 0.4, 3.9] },
  dbwnWrite: { position: [14, 4, 16], lookAt: [3.8, -0.5, 0.5] },
  ckptHeaders: { position: [4, 3, 17], lookAt: [0, -2.5, 1] },
  redoFiles: { position: [-1.5, 2.5, 12.5], lookAt: [-7.5, -3.5, -0.5] },
  archive: { position: [-1, 2, 14], lookAt: [-8, -3, 1.5] },
  overview: { position: [16, 11, 24], lookAt: [0, 1.5, 0] },
  connect: { position: [-4, 12.5, 12], lookAt: [-4, 8.8, 1] },
  spawn: { position: [1.5, 12.5, 13], lookAt: [2, 8.8, 0.5] },
  shared: { position: [3, 13.5, 15], lookAt: [0, 7, -1] },
  startupSpfile: { position: [16, 5, 21], lookAt: [3.5, -1, 0] },
  startupMount: { position: [7, 4, 20], lookAt: [-1, -1, 0] },
  startupOpen: { position: [9, 3, 20], lookAt: [-1, -2.5, 0] },
  recovery: { position: [6, 5, 19], lookAt: [-1, -0.5, 1] },
  rollback: { position: [9, 4, 18], lookAt: [1, -0.5, 1] },
} satisfies Record<string, CameraTarget>

/** Camera presets for the read consistency & undo module. */
const UCAM = {
  sessionA: { position: [-4.5, 13.5, 15], lookAt: [-5.5, 8.6, 1] },
  sessions: { position: [0, 15, 18], lookAt: [0, 8, 0.5] },
  readBlocks: { position: [2, 10.5, 14], lookAt: [1, 5.5, -1] },
  blockAndUndo: { position: [9, 8, 8], lookAt: [6, 3.6, -1.1] },
  dataBlock: { position: [7.5, 7, 6], lookAt: [5, 3.8, -1.1] },
  cloneClose: { position: [9.5, 8, 8], lookAt: [5.6, 3.9, -1.1] },
  redo: { position: [2, 11, 15], lookAt: [0, 6, 0.5] },
  commit: { position: [2, 4, 17], lookAt: [-5, 0, 0.5] },
  undoRing: { position: [4, 0, 10], lookAt: [0.8, -4.8, 2.3] },
  churn: { position: [6, 1.5, 13], lookAt: [0.8, -4.2, 2] },
  itl: { position: [14, 3, 16], lookAt: [3, -0.5, 0.5] },
  overview: { position: [16, 11, 24], lookAt: [0, 1.5, 0] },
} satisfies Record<string, CameraTarget>

/** Camera presets for the locks & deadlocks module. */
const LCAM = {
  shelf: { position: [4.8, 6.3, 6.4], lookAt: [4.1, 5.0, -1] },
  shelfWide: { position: [3.9, 7.3, 12.2], lookAt: [3.5, 5.5, -0.8] },
  sessionsWide: { position: [2, 9.5, 20], lookAt: [1.5, 6.8, 0] },
} satisfies Record<string, CameraTarget>

/** Starting state of the undo demo: EMP 7839 has SAL 5000, nobody is running anything yet. */
const UNDO_START: UndoWorldState = {
  dataSal: 5000,
  blockScn: 990,
  itl: 'none',
  clone: 'none',
  warning: false,
  snapshotScn: null,
  aProgress: 0,
  aSees: '?',
  bSees: '5000',
  bTxn: 'none',
  ringPhase: 'start',
  error: null,
}

// ───────────────────────────── component groups ─────────────────────────────
/** Everything that lives in the instance (lost in a crash, created at NOMOUNT). */
const INSTANCE_PARTS = [
  'sga', 'sharedPool', 'libraryCache', 'dictCache', 'bufferCache', 'redoBuffer', 'largePool', 'javaPool', 'streamsPool',
  'arcn', 'lgwr', 'ckpt', 'smon', 'pmon', 'dbwn', 'mmon', 'reco',
]
/** Files the instance opens at MOUNT (control files) and OPEN (the rest). */
const DB_FILES = ['controlFiles', 'dataFiles', 'undoTablespace', 'redo1', 'redo2', 'redo3']
const OPEN_FILES = DB_FILES.filter((f) => f !== 'controlFiles')

// ─────────────────────── shared parse + block-read steps ───────────────────────
interface ParseOptions {
  /** Statement keyword, e.g. SELECT or UPDATE. */
  verb: string
  /** Prefix for step ids so they stay unique per scenario. */
  prefix: string
  /** Which block the statement needs (defaults to the block holding EMPNO 7839). */
  blockNeed?: string
}

/** Parse and "get the block" steps, shared by every SQL statement scenario. */
function makeParseAndReadSteps({ verb, prefix, blockNeed }: ParseOptions): ScenarioStep[] {
  const isQuery = verb === 'SELECT'
  return [
    {
      id: `${prefix}-send-sql`,
      title: 'User process sends the SQL to its server process',
      explanation: `The user types the ${verb} statement in SQL*Plus. The user process does not touch the database itself: it sends the SQL text over Oracle Net to its dedicated server process, which will do all the work.`,
      notes: [
        'The listener was only needed earlier, when the session connected. It is not involved now.',
        'In dedicated server mode there is one server process per session.',
      ],
      whyItMatters:
        'When users report "the database is slow", the time can be on the network, in the client, or in the database. Knowing that only the server process works inside the database helps you split those apart (SQL*Net wait events vs. DB time).',
      highlight: ['userProcess', 'serverProcess'],
      packetPath: ['userProcess', 'serverProcess'],
      packetLabel: 'SQL text',
      packetColor: '#e9d8ff',
      cameraTarget: CAM.client,
    },
    {
      id: `${prefix}-syntax-check`,
      title: 'Parse 1: syntax check',
      explanation:
        'The server process checks that the statement is valid SQL: keywords spelled correctly, clauses in the right order, brackets balanced. No dictionary lookup is needed for this.',
      notes: ['Example failure: SELEC ename FROM emp → ORA-00900 / ORA-00923.', 'The private part of the cursor is set up in the PGA.'],
      whyItMatters: 'Syntax errors are caught before any data or shared memory is touched, so they are cheap. Most ORA-009xx errors you will see from developers come from this step.',
      highlight: ['serverProcess', 'pga'],
      packetPath: ['serverProcess', 'pga'],
      packetLabel: 'syntax ✓',
      cameraTarget: CAM.serverClose,
    },
    {
      id: `${prefix}-semantic-check`,
      title: 'Parse 2: semantic check (Data Dictionary Cache)',
      explanation: `Is the statement meaningful? Oracle checks that table EMP exists, that the columns exist, and that the user has the ${verb} privilege on EMP. These definitions come from the Data Dictionary Cache in the shared pool.`,
      notes: [
        'If a definition is not cached, Oracle runs recursive SQL against the dictionary tables in the SYSTEM tablespace.',
        'Example failure: ORA-00942: table or view does not exist (also returned when you lack privileges).',
      ],
      whyItMatters:
        'An undersized shared pool means dictionary misses and extra recursive SQL on every parse. ORA-00942 is also returned when the table exists but you have no privilege on it, which confuses many developers.',
      highlight: ['serverProcess', 'dictCache', 'sharedPool'],
      packetPath: ['serverProcess', 'dictCache', 'serverProcess'],
      packetLabel: 'EMP exists? privilege?',
      cameraTarget: CAM.dictCache,
    },
    {
      id: `${prefix}-library-lookup`,
      title: 'Parse 3: hash the SQL and search the Library Cache',
      explanation:
        'Oracle computes a hash value of the exact SQL text (the SQL_ID) and looks in the Library Cache for an existing shared cursor with that hash. This decides between a soft parse and a hard parse.',
      notes: [
        'The text must match exactly: "select" vs "SELECT" or an extra space gives a different hash.',
        'Use the "Soft parse" switch below the timeline to choose which branch to play.',
      ],
      whyItMatters:
        'Applications that build SQL with literals (WHERE empno = 7839, then 7840, ...) create a new SQL_ID every time and flood the shared pool. Bind variables (WHERE empno = :id) let every execution share one cursor.',
      highlight: ['serverProcess', 'libraryCache', 'sharedPool'],
      packetPath: ['serverProcess', 'libraryCache'],
      packetLabel: 'SQL_ID hash',
      cameraTarget: CAM.libraryLookup,
    },
    {
      id: `${prefix}-soft-parse`,
      condition: 'softParse',
      branchLabel: 'Soft parse',
      title: 'Soft parse: cursor found in the Library Cache',
      explanation:
        'A shareable cursor for this exact statement already exists. Oracle reuses its execution plan and skips optimization entirely. This is fast and is why applications should use bind variables.',
      notes: ['Visible as "parse count (total)" increasing while "parse count (hard)" stays the same.'],
      whyItMatters: 'A healthy OLTP system soft parses almost everything. In an AWR report, a high hard-parse rate per second is one of the first things to check.',
      highlight: ['libraryCache', 'serverProcess'],
      packetPath: ['libraryCache', 'serverProcess'],
      packetLabel: 'reuse plan ♻',
      packetColor: '#8cffc1',
      cameraTarget: CAM.sharedPool,
    },
    {
      id: `${prefix}-hard-parse`,
      condition: 'hardParse',
      branchLabel: 'Hard parse',
      title: 'Hard parse: optimizer builds a new execution plan',
      explanation:
        'No shareable cursor exists. The server process runs the optimizer, which uses object statistics from the dictionary to compare access paths (full table scan vs. index unique scan on PK_EMP) and picks the cheapest plan. The new plan is stored in the Library Cache so the next execution can soft parse.',
      notes: [
        'Hard parsing is CPU-heavy and takes shared pool latches/mutexes.',
        blockNeed
          ? 'An INSERT ... VALUES has no access path to choose, so its plan is simple, but it still needs a cursor in the library cache.'
          : 'For empno = 7839 the optimizer will choose INDEX UNIQUE SCAN on PK_EMP then TABLE ACCESS BY ROWID.',
      ],
      whyItMatters:
        'Plans depend on optimizer statistics. Stale or missing statistics are the most common reason a query suddenly picks a bad plan, so gathering stats (DBMS_STATS) is a core DBA task.',
      highlight: ['libraryCache', 'dictCache', 'serverProcess', 'sharedPool'],
      packetPath: ['libraryCache', 'serverProcess', 'libraryCache'],
      packetLabel: 'new plan ⚙',
      packetColor: '#ffb86b',
      cameraTarget: CAM.hardParse,
    },
    {
      id: `${prefix}-buffer-lookup`,
      title: 'Execute: look for the block in the Database Buffer Cache',
      explanation: `Following the plan, the server process needs ${blockNeed ?? 'the block that contains the row for EMPNO 7839'}. It hashes the block address (file# + block#) and looks for that block in the Database Buffer Cache.`,
      notes: [
        isQuery
          ? 'Every block visit here counts as a logical read (consistent get).'
          : `An ${verb} gets the block in current mode ("db block gets"), because it must change the latest version.`,
        'Use the "Cache hit" switch to choose whether the block is already cached.',
      ],
      whyItMatters: 'Logical reads are the main unit of work in Oracle. SQL tuning is mostly about making a statement visit fewer blocks.',
      highlight: ['serverProcess', 'bufferCache'],
      packetPath: ['serverProcess', 'bufferCache'],
      packetLabel: 'need block (file 4, block 151)',
      cameraTarget: CAM.bufferLookup,
    },
    {
      id: `${prefix}-cache-miss`,
      condition: 'cacheMiss',
      branchLabel: 'Cache miss',
      title: 'Cache miss: the server process reads the block from the Data File',
      explanation:
        'The block is not in memory. The server process itself (not DBWn!) reads it from the data file on disk and places it into a free buffer in the buffer cache. This is a physical read, and the most expensive part of the statement.',
      notes: [
        'Wait event: "db file sequential read" (single-block read via index).',
        'The block stays cached so later statements can find it without disk I/O.',
      ],
      whyItMatters:
        'Disk reads are thousands of times slower than memory. "db file sequential read" and "db file scattered read" are often the top wait events in AWR, and "who reads blocks, DBWn or the server process?" is a classic interview trap.',
      highlight: ['serverProcess', 'dataFiles', 'bufferCache'],
      packetPath: ['dataFiles', 'bufferCache'],
      packetLabel: 'data block ▣',
      packetShape: 'cube',
      packetColor: '#56f0a0',
      effects: { block: 'loaded' },
      cameraTarget: CAM.diskRead,
    },
    {
      id: `${prefix}-cache-hit`,
      condition: 'cacheHit',
      branchLabel: 'Cache hit',
      title: 'Cache hit: block already in the buffer cache',
      explanation:
        'Another session (or an earlier run) already brought this block into memory. The server process uses it directly from the buffer cache: a logical read with no disk I/O at all.',
      notes: ['Statistics for this run: physical reads = 0.'],
      whyItMatters: 'This is why a query is often faster the second time you run it, and why you must be careful when comparing timings during tuning.',
      highlight: ['serverProcess', 'bufferCache'],
      packetPath: ['bufferCache'],
      packetLabel: 'logical read ⚡',
      packetShape: 'cube',
      packetColor: '#56f0a0',
      effects: { block: 'hit' },
      cameraTarget: CAM.bufferClose,
    },
  ]
}

// ───────────────────────────────── scenarios ─────────────────────────────────
export const scenarios: Scenario[] = [
  // ── 1. SELECT ──────────────────────────────────────────────────────────────
  {
    id: 'select-query',
    title: 'How a SELECT query works',
    summary:
      'Follow one query from the client to the data block and back: parsing in the shared pool, looking for the block in the buffer cache, reading it from disk on a cache miss, and returning the row.',
    sqlExample: 'SELECT ename, sal FROM emp WHERE empno = 7839;',
    result: { columns: ['ENAME', 'SAL'], rows: [['KING', '5000']] },
    steps: [
      ...makeParseAndReadSteps({ verb: 'SELECT', prefix: 'sel' }),
      {
        id: 'sel-fetch-rows',
        title: 'Fetch: rows go back to the user process',
        explanation:
          'The server process extracts ENAME and SAL from the row in the cached block and sends the result back to the user process over Oracle Net. SQL*Plus displays it.',
        notes: ['A SELECT does not generate redo and does not need LGWR or DBWn.', 'Large results are fetched in batches (array size).'],
        whyItMatters: 'Fetching row by row over a slow network can dominate response time. Raising the client array/fetch size is a cheap, common fix.',
        highlight: ['bufferCache', 'serverProcess', 'userProcess'],
        packetPath: ['bufferCache', 'serverProcess', 'userProcess'],
        packetLabel: '1 row: KING 5000',
        packetColor: '#e9d8ff',
        targetBlock: true,
        showResult: true,
        cameraTarget: CAM.fetch,
      },
    ],
  },

  // ── 2. UPDATE ──────────────────────────────────────────────────────────────
  {
    id: 'update-dml',
    title: 'How an UPDATE works (undo, redo, dirty block)',
    summary:
      'Change one salary and see everything Oracle does to make that change safe: the same parse steps, reading the block, saving the old value as undo, recording the change as redo, and modifying the block in memory so it becomes dirty.',
    sqlExample: 'UPDATE emp SET sal = sal * 1.1 WHERE empno = 7839;',
    result: { columns: ['Result'], rows: [['1 row updated.']] },
    initialState: { scn: 2201456 },
    steps: [
      ...makeParseAndReadSteps({ verb: 'UPDATE', prefix: 'upd' }),
      {
        id: 'upd-undo',
        title: 'Generate undo: save the before image (SAL = 5000)',
        explanation:
          'Before changing anything, the server process records how to reverse the change: an undo record holding the old value SAL = 5000. It is written into an undo segment in the undo tablespace. The transaction gets a slot in the undo segment header, and the row is locked (TX lock).',
        notes: [
          'The undo block itself is a normal block: it is cached in the buffer cache and written to the undo tablespace later by DBWn.',
          'Other sessions that query EMP now will use this undo to see SAL = 5000 (read consistency).',
        ],
        whyItMatters:
          'Undo is what makes ROLLBACK, read consistency and flashback possible. Too little undo space causes ORA-01555 "snapshot too old" and ORA-30036 "unable to extend undo segment".',
        highlight: ['serverProcess', 'undoTablespace', 'bufferCache'],
        packetPath: ['serverProcess', 'undoTablespace'],
        packetLabel: 'undo: old SAL = 5000',
        packetColor: '#d9f99d',
        cameraTarget: CAM.undo,
      },
      {
        id: 'upd-redo',
        title: 'Write change vectors to the Redo Log Buffer',
        explanation:
          'The server process describes the change as redo: one change vector for the undo block and one for the data block (SAL 5000 → 5500). It copies these redo entries into the Redo Log Buffer in the SGA. Redo is written before the block is changed in memory.',
        notes: [
          'Redo protects both the data change AND the undo, so both can be rebuilt after a crash.',
          'LGWR will write this redo to the online redo logs later (at the latest at COMMIT).',
        ],
        whyItMatters:
          'Redo is the heart of Oracle recovery. Without it, nothing could be recovered after a crash or restored from a backup. Heavy redo generation is also a common cause of slow batch jobs.',
        highlight: ['serverProcess', 'redoBuffer'],
        packetPath: ['serverProcess', 'redoBuffer'],
        packetLabel: 'redo: undo + data change',
        packetColor: '#bae6fd',
        cameraTarget: CAM.redoBuffer,
      },
      {
        id: 'upd-modify-block',
        title: 'Modify the block in the buffer cache: it becomes dirty',
        explanation:
          'Now the server process changes the row in the cached block: SAL becomes 5500. The block in memory is now different from the copy on disk, so it is marked dirty (red). Nothing has been written to the data file.',
        notes: [
          'Dirty buffers sit on the checkpoint queue until DBWn writes them.',
          'Only this session sees SAL = 5500 until it commits.',
        ],
        whyItMatters:
          'All changes happen in memory first. This is why Oracle is fast, and why the redo logs are critical: right now the only durable record of this change will be the redo.',
        highlight: ['serverProcess', 'bufferCache'],
        packetPath: ['serverProcess', 'bufferCache'],
        packetLabel: 'SAL 5000 → 5500',
        packetColor: '#ff8a94',
        packetShape: 'cube',
        effects: { block: 'dirty' },
        cameraTarget: CAM.bufferClose,
      },
      {
        id: 'upd-row-updated',
        title: '"1 row updated." returns to the user',
        explanation:
          'The server process tells SQL*Plus that one row was updated. The transaction is still open: it is not committed, the row is locked, and other sessions still see the old salary.',
        notes: ['Next: run the COMMIT scenario to see what makes the change permanent.'],
        whyItMatters:
          'Uncommitted transactions hold row locks. A user who updates a row and goes to lunch blocks everyone else who wants that row: one of the most common "the application is hanging" calls a DBA gets (check V$SESSION.BLOCKING_SESSION).',
        highlight: ['serverProcess', 'userProcess'],
        packetPath: ['serverProcess', 'userProcess'],
        packetLabel: '1 row updated.',
        packetColor: '#e9d8ff',
        showResult: true,
        cameraTarget: CAM.client,
      },
    ],
  },

  // ── 2b. INSERT ─────────────────────────────────────────────────────────────
  {
    id: 'insert-dml',
    title: 'How an INSERT works (undo, redo, dirty block)',
    summary:
      'Add a new employee and follow the same path as an UPDATE: parse, find a block with free space, write a tiny undo record, generate redo, and put the new row into the block, which becomes dirty.',
    sqlExample: "INSERT INTO emp (empno, ename, sal, deptno) VALUES (8001, 'ASHA', 3000, 10);",
    result: { columns: ['Result'], rows: [['1 row created.']] },
    initialState: { scn: 2201456 },
    steps: [
      ...makeParseAndReadSteps({
        verb: 'INSERT',
        prefix: 'ins',
        blockNeed: 'a block of EMP with enough free space for the new row (found through the segment\'s space bitmaps, ASSM)',
      }),
      {
        id: 'ins-undo',
        title: 'Generate undo: how to remove the new row',
        explanation:
          'For an INSERT, the undo record is small: it just says "delete the row at this ROWID". It is written into an undo segment in the undo tablespace, and the transaction gets a slot in the undo segment header.',
        notes: ['Other sessions cannot see the new row until COMMIT.', 'The primary key index PK_EMP also gets a new entry, with its own undo and redo.'],
        whyItMatters:
          'INSERT produces the least undo of the three DML statements, which is why bulk loads are mostly limited by redo and index maintenance rather than undo.',
        highlight: ['serverProcess', 'undoTablespace'],
        packetPath: ['serverProcess', 'undoTablespace'],
        packetLabel: 'undo: delete ROWID',
        packetColor: '#d9f99d',
        cameraTarget: CAM.undo,
      },
      {
        id: 'ins-redo',
        title: 'Write change vectors to the Redo Log Buffer',
        explanation:
          'The server process describes the insert as redo (the full new row, the undo change and the index change) and copies it into the Redo Log Buffer, before the block itself is changed.',
        notes: ['Direct-path inserts (INSERT /*+ APPEND */) into a NOLOGGING table can skip most redo, but those changes cannot be recovered from the redo logs.'],
        whyItMatters:
          'NOLOGGING loads are fast but break recoverability and standby databases until you take a new backup. Many shops enable FORCE LOGGING for this reason.',
        highlight: ['serverProcess', 'redoBuffer'],
        packetPath: ['serverProcess', 'redoBuffer'],
        packetLabel: 'redo: new row + index entry',
        packetColor: '#bae6fd',
        cameraTarget: CAM.redoBuffer,
      },
      {
        id: 'ins-modify-block',
        title: 'Put the new row into the block: it becomes dirty',
        explanation:
          'The server process writes the new row (8001, ASHA, 3000, 10) into the free space of the cached block. The block is now dirty (red): it differs from the copy on disk. DBWn will write it later.',
        whyItMatters:
          'If tables are loaded faster than DBWn can clean buffers, sessions start waiting on "free buffer waits". Large loads are often done with direct-path inserts that bypass the buffer cache.',
        highlight: ['serverProcess', 'bufferCache'],
        packetPath: ['serverProcess', 'bufferCache'],
        packetLabel: 'new row: 8001 ASHA',
        packetColor: '#ff8a94',
        packetShape: 'cube',
        effects: { block: 'dirty' },
        cameraTarget: CAM.bufferClose,
      },
      {
        id: 'ins-row-created',
        title: '"1 row created." returns to the user',
        explanation:
          'SQL*Plus prints "1 row created.". The transaction is still open: run COMMIT to make the new employee visible to everyone, or ROLLBACK to remove it using the undo.',
        whyItMatters: 'A duplicate EMPNO would have failed with ORA-00001 (unique constraint violated) at the index step, a very common application error to explain to developers.',
        highlight: ['serverProcess', 'userProcess'],
        packetPath: ['serverProcess', 'userProcess'],
        packetLabel: '1 row created.',
        packetColor: '#e9d8ff',
        showResult: true,
        cameraTarget: CAM.client,
      },
    ],
  },

  // ── 2c. DELETE ─────────────────────────────────────────────────────────────
  {
    id: 'delete-dml',
    title: 'How a DELETE works (undo, redo, dirty block)',
    summary:
      'Remove an employee. DELETE follows the UPDATE pattern, but its undo is the biggest of all: the whole row must be saved so it can be put back.',
    sqlExample: 'DELETE FROM emp WHERE empno = 7839;',
    result: { columns: ['Result'], rows: [['1 row deleted.']] },
    initialState: { scn: 2201456 },
    steps: [
      ...makeParseAndReadSteps({ verb: 'DELETE', prefix: 'del' }),
      {
        id: 'del-undo',
        title: 'Generate undo: save the whole row',
        explanation:
          'To be able to undo a DELETE, Oracle must keep the entire row (7839, KING, PRESIDENT, 5000, ...) as an undo record. It is written into an undo segment in the undo tablespace and the row is locked.',
        notes: ['Index entries for the row are deleted too, with their own undo.'],
        whyItMatters:
          'Deleting millions of rows generates huge amounts of undo and redo and can take as long to roll back. For removing all rows, TRUNCATE (DDL, almost no undo) is far faster, but it cannot be rolled back.',
        highlight: ['serverProcess', 'undoTablespace'],
        packetPath: ['serverProcess', 'undoTablespace'],
        packetLabel: 'undo: full row (KING ...)',
        packetColor: '#d9f99d',
        cameraTarget: CAM.undo,
      },
      {
        id: 'del-redo',
        title: 'Write change vectors to the Redo Log Buffer',
        explanation: 'Redo describing the row deletion, the index changes and the undo is copied into the Redo Log Buffer, before the block itself is changed.',
        whyItMatters: 'Big deletes can switch the redo logs many times. Watch the alert log and the archive destination space during large purge jobs.',
        highlight: ['serverProcess', 'redoBuffer'],
        packetPath: ['serverProcess', 'redoBuffer'],
        packetLabel: 'redo: delete row',
        packetColor: '#bae6fd',
        cameraTarget: CAM.redoBuffer,
      },
      {
        id: 'del-modify-block',
        title: 'Mark the row as deleted in the block: it becomes dirty',
        explanation:
          'The server process marks the row as deleted in the cached block. The space it used becomes reusable after the transaction commits. The block is now dirty (red) and will be written by DBWn later.',
        notes: ['DELETE does not lower the high water mark or shrink the data file.'],
        whyItMatters:
          '"I deleted half the table but the tablespace is still full" is a classic question. Freed space stays inside the segment; use ALTER TABLE ... SHRINK SPACE or MOVE to give it back.',
        highlight: ['serverProcess', 'bufferCache'],
        packetPath: ['serverProcess', 'bufferCache'],
        packetLabel: 'row 7839 deleted',
        packetColor: '#ff8a94',
        packetShape: 'cube',
        effects: { block: 'dirty' },
        cameraTarget: CAM.bufferClose,
      },
      {
        id: 'del-row-deleted',
        title: '"1 row deleted." returns to the user',
        explanation:
          'SQL*Plus prints "1 row deleted.". Until COMMIT, other sessions still see KING (rebuilt from undo), and ROLLBACK would bring the row back.',
        whyItMatters: 'A forgotten WHERE clause deletes every row. As long as you have not committed, ROLLBACK saves you; after commit you need Flashback or a restore.',
        highlight: ['serverProcess', 'userProcess'],
        packetPath: ['serverProcess', 'userProcess'],
        packetLabel: '1 row deleted.',
        packetColor: '#e9d8ff',
        showResult: true,
        cameraTarget: CAM.client,
      },
    ],
  },

  // ── 3. COMMIT ──────────────────────────────────────────────────────────────
  {
    id: 'commit',
    title: 'How COMMIT works (SCN, LGWR, fast commit)',
    summary:
      'The UPDATE has changed the block in memory (it is dirty). Now the user commits. See the SCN being assigned, LGWR writing the redo to disk, and why the data files are NOT written at commit time.',
    sqlExample: 'COMMIT;',
    result: { columns: ['Result'], rows: [['Commit complete.']] },
    initialState: { block: 'dirty', scn: 2201456, currentRedoGroup: 1, logSequence: 41 },
    steps: [
      {
        id: 'cmt-send',
        title: 'User process sends COMMIT',
        explanation: 'The user types COMMIT. The request goes to the same server process that made the update.',
        whyItMatters: 'Commit frequency is a design decision: committing every row in a loop generates huge overhead (one log file sync each time); never committing holds locks and undo.',
        highlight: ['userProcess', 'serverProcess'],
        packetPath: ['userProcess', 'serverProcess'],
        packetLabel: 'COMMIT',
        packetColor: '#e9d8ff',
        cameraTarget: CAM.client,
      },
      {
        id: 'cmt-scn',
        title: 'A System Change Number (SCN) is assigned',
        explanation:
          'Oracle assigns the transaction a commit SCN, here 2201457. The SCN is the database\'s logical clock: every committed change is ordered by it. Watch the SCN counter in the top-left corner.',
        notes: ['Current value: SELECT current_scn FROM v$database;', 'The transaction is marked committed in its undo segment header slot.'],
        whyItMatters:
          'SCNs are everywhere in DBA work: recovery "until SCN", flashback queries AS OF SCN, Data Guard apply lag, and consistency of backups and exports (FLASHBACK_SCN in Data Pump).',
        highlight: ['serverProcess'],
        packetPath: ['serverProcess'],
        packetLabel: 'SCN 2201457',
        packetColor: '#fde047',
        effects: { scn: 2201457 },
        cameraTarget: CAM.serverClose,
      },
      {
        id: 'cmt-commit-record',
        title: 'Commit record goes into the Redo Log Buffer',
        explanation:
          'A commit record (with the commit SCN) is added to the redo log buffer, after the change vectors from the UPDATE. Then the server process posts LGWR and waits.',
        whyItMatters: 'From here on the session is waiting on "log file sync". If users complain that commits are slow, this wait (and LGWR\'s disk speed) is where you look.',
        highlight: ['serverProcess', 'redoBuffer'],
        packetPath: ['serverProcess', 'redoBuffer'],
        packetLabel: 'commit record @ SCN 2201457',
        packetColor: '#fde047',
        cameraTarget: CAM.redoBuffer,
      },
      {
        id: 'cmt-lgwr-flush',
        title: 'LGWR flushes the redo log buffer to the CURRENT online redo log group',
        explanation:
          'LGWR writes all redo in the buffer, including the UPDATE\'s change vectors and the commit record, sequentially to every member of the current online redo log group (Group 1). Once this write is on disk, the transaction is durable.',
        notes: ['Session wait: "log file sync". LGWR\'s own wait: "log file parallel write".', 'LGWR also writes redo of other sessions in the same write (group commit).'],
        whyItMatters:
          'Durability comes from the redo log, not the data files. Put redo logs on fast, dedicated storage and multiplex them: losing the current redo group can mean losing committed transactions.',
        highlight: ['redoBuffer', 'lgwr', 'redo1'],
        packetPath: ['redoBuffer', 'lgwr', 'redo1'],
        packetLabel: 'redo write (sync)',
        packetColor: '#bae6fd',
        cameraTarget: CAM.lgwrFlush,
      },
      {
        id: 'cmt-complete',
        title: '"Commit complete." returns to the user',
        explanation:
          'LGWR tells the server process the write is done, and the server process returns "Commit complete." to the user. The row lock is released and other sessions now see SAL = 5500.',
        whyItMatters: 'The user gets control back as soon as the REDO is safe, without waiting for the much larger data file writes. This is called "fast commit".',
        highlight: ['lgwr', 'serverProcess', 'userProcess'],
        packetPath: ['lgwr', 'serverProcess', 'userProcess'],
        packetLabel: 'Commit complete.',
        packetColor: '#e9d8ff',
        showResult: true,
        cameraTarget: CAM.commitReturn,
      },
      {
        id: 'cmt-dbwn-idle',
        title: 'DBWn does NOT write the data file at commit',
        explanation:
          'Look at the buffer cache: the block is still red (dirty). COMMIT never makes DBWn write the changed block to the data file. DBWn writes it later, in batches, for example at a checkpoint. If the instance crashed now, the change would be rebuilt from the redo log during instance recovery.',
        notes: [
          'Also true the other way round: DBWn may write UNCOMMITTED changes to disk before a commit. Undo protects them.',
          'Next: run the CHECKPOINT scenario to see the block being written.',
        ],
        whyItMatters:
          '"Does COMMIT write the data to the data files?" is one of the most asked Oracle interview questions. The answer is NO: commit only waits for LGWR. Understanding this explains crash recovery, the write-ahead rule and why redo logs are so important.',
        highlight: ['dbwn', 'bufferCache', 'dataFiles'],
        packetPath: ['bufferCache'],
        targetBlock: true,
        packetLabel: 'still dirty: DBWn not involved',
        packetShape: 'cube',
        packetColor: '#ff8a94',
        cameraTarget: CAM.dbwnIdle,
      },
    ],
  },

  // ── 4. CHECKPOINT ──────────────────────────────────────────────────────────
  {
    id: 'checkpoint',
    title: 'How a CHECKPOINT works (CKPT + DBWn)',
    summary:
      'The committed change is still only in memory (dirty block) and in the redo log. At a checkpoint, CKPT signals DBWn to write dirty blocks to the data files, then records the checkpoint in the control file and data file headers.',
    sqlExample: 'ALTER SYSTEM CHECKPOINT;',
    initialState: { block: 'dirty', scn: 2201457, currentRedoGroup: 1, logSequence: 41 },
    steps: [
      {
        id: 'ckpt-trigger',
        title: 'A checkpoint is triggered',
        explanation:
          'Checkpoints happen for several reasons: a log switch, the incremental checkpoint target (FAST_START_MTTR_TARGET), a tablespace going offline or into backup mode, a clean shutdown, or a DBA running ALTER SYSTEM CHECKPOINT. The checkpoint gets an SCN: 2201460.',
        whyItMatters: 'The checkpoint position decides how much redo SMON has to apply after a crash, so it directly controls how long crash recovery takes.',
        highlight: ['ckpt'],
        packetPath: ['ckpt'],
        packetLabel: 'checkpoint @ SCN 2201460',
        packetColor: '#fde047',
        effects: { scn: 2201460 },
        cameraTarget: CAM.ckpt,
      },
      {
        id: 'ckpt-signal',
        title: 'CKPT signals DBWn',
        explanation: 'CKPT does not write data blocks itself. It tells DBWn to write all dirty buffers up to the checkpoint SCN.',
        whyItMatters: '"Does CKPT write data blocks?" is another interview classic. CKPT coordinates and records; DBWn does the writing.',
        highlight: ['ckpt', 'dbwn'],
        packetPath: ['ckpt', 'dbwn'],
        packetLabel: 'write dirty buffers',
        packetColor: '#fdba74',
        cameraTarget: CAM.ckptDbwn,
      },
      {
        id: 'ckpt-dbwn-write',
        title: 'DBWn writes the dirty block to the data file',
        explanation:
          'DBWn takes the dirty buffer from the buffer cache and writes it to its data file. The block in memory is now the same as on disk, so it is clean again (back to blue). It stays in the cache for future reads.',
        notes: [
          'Write-ahead rule: DBWn only writes a block after LGWR has written the redo that describes its changes.',
          'DBWn writes many blocks per I/O, in the background. Users do not wait for it.',
        ],
        whyItMatters:
          'If DBWn cannot keep up, sessions wait on "free buffer waits" because there is no clean buffer to read new blocks into. More DBWn processes (DB_WRITER_PROCESSES) or async I/O are the usual fixes.',
        highlight: ['bufferCache', 'dbwn', 'dataFiles'],
        packetPath: ['bufferCache', 'dbwn', 'dataFiles'],
        packetLabel: 'dirty block → disk',
        packetShape: 'cube',
        packetColor: '#ff8a94',
        effects: { block: 'written' },
        cameraTarget: CAM.dbwnWrite,
      },
      {
        id: 'ckpt-headers',
        title: 'CKPT updates the control file and the data file headers',
        explanation:
          'When the writes are done, CKPT records the checkpoint SCN (2201460) in the control file and in the header of every data file. This marks the point from which recovery would have to start.',
        notes: ['Compare: SELECT checkpoint_change# FROM v$database; and FROM v$datafile_header;'],
        whyItMatters:
          'At startup Oracle compares the checkpoint SCN in the control file with the one in each data file header. A mismatch is how it knows a file needs media recovery ("ORA-01113: file needs media recovery").',
        highlight: ['ckpt', 'controlFiles', 'dataFiles'],
        packetPath: ['ckpt', 'controlFiles', 'ckpt', 'dataFiles'],
        packetLabel: 'checkpoint SCN 2201460',
        packetColor: '#fde047',
        cameraTarget: CAM.ckptHeaders,
      },
      {
        id: 'ckpt-result',
        title: 'Older redo is no longer needed for crash recovery',
        explanation:
          'All changes up to SCN 2201460 are now in the data files. Redo older than the checkpoint is no longer needed for instance recovery, so those redo log groups can become INACTIVE and be reused (after archiving in ARCHIVELOG mode).',
        whyItMatters:
          'Too-small redo logs cause frequent log switches and checkpoints and the alert log message "checkpoint not complete": every session freezes until DBWn catches up. Sizing redo logs correctly prevents this.',
        highlight: ['ckpt', 'redo1', 'redo2', 'redo3'],
        packetPath: ['redo1'],
        packetLabel: 'redo before SCN 2201460: not needed for crash recovery',
        packetColor: '#bae6fd',
        cameraTarget: CAM.redoFiles,
      },
    ],
  },

  // ── 5. LOG SWITCH ──────────────────────────────────────────────────────────
  {
    id: 'log-switch',
    title: 'How a LOG SWITCH works (LGWR + ARCn)',
    summary:
      'LGWR writes to one online redo log group at a time. When it fills up, LGWR switches to the next group. In ARCHIVELOG mode, ARCn then copies the filled group to an archived log. Use the ARCHIVELOG switch to compare both modes.',
    sqlExample: 'ALTER SYSTEM SWITCH LOGFILE;',
    initialState: { block: 'present', scn: 2201460, currentRedoGroup: 1, logSequence: 41 },
    steps: [
      {
        id: 'ls-fill',
        title: 'Redo keeps flowing until the CURRENT group is full',
        explanation:
          'Sessions keep generating redo and LGWR keeps writing it to Group 1 (CURRENT, log sequence 41). Online redo logs have a fixed size, so Group 1 eventually fills up.',
        notes: ['Check status with: SELECT group#, sequence#, status, archived FROM v$log;'],
        whyItMatters: 'The size of the redo logs decides how often switches happen. Oracle\'s usual guidance is roughly one switch every 15 to 20 minutes at peak load.',
        highlight: ['redoBuffer', 'lgwr', 'redo1'],
        packetPath: ['redoBuffer', 'lgwr', 'redo1'],
        packetLabel: 'Group 1: 100% full',
        packetColor: '#bae6fd',
        cameraTarget: CAM.redoFiles,
      },
      {
        id: 'ls-switch',
        title: 'Log switch: LGWR moves to the next group',
        explanation:
          'LGWR closes Group 1 and starts writing to Group 2, which becomes CURRENT with a new log sequence number (42). Group 1 becomes ACTIVE: it is still needed for crash recovery until the checkpoint it triggered completes.',
        notes: ['A log switch also triggers a checkpoint.', 'Watch the CURRENT badge move from G1 to G2.'],
        whyItMatters: 'The alert log records every switch ("Thread 1 advanced to log sequence 42"). Counting them per hour is a quick health check of redo sizing.',
        highlight: ['lgwr', 'redo1', 'redo2'],
        packetPath: ['lgwr', 'redo2'],
        packetLabel: 'switch → Group 2 (seq 42)',
        packetColor: '#fde047',
        effects: { currentRedoGroup: 2, logSequence: 42, scn: 2201475 },
        cameraTarget: CAM.redoFiles,
      },
      {
        id: 'ls-archive',
        condition: 'archivelog',
        branchLabel: 'ARCHIVELOG',
        title: 'ARCn copies the filled group to an archived log',
        explanation:
          'Because the database is in ARCHIVELOG mode, ARCn reads the filled Group 1 and copies it to the archive destination as archived log sequence 41. Group 1 cannot be reused until this copy is complete.',
        notes: ['Archived logs are listed in V$ARCHIVED_LOG and usually stored in the Fast Recovery Area.'],
        whyItMatters:
          'Archived logs plus a backup let you recover to any point in time, take online (hot) backups, and feed Data Guard standbys. But if the archive destination fills up, ARCn stops and the whole database hangs at the next switch.',
        highlight: ['redo1', 'arcn', 'archivedLogs'],
        packetPath: ['redo1', 'arcn', 'archivedLogs'],
        packetLabel: 'archive seq 41',
        packetColor: '#bbf7d0',
        cameraTarget: CAM.archive,
      },
      {
        id: 'ls-noarchive',
        condition: 'noarchivelog',
        branchLabel: 'NOARCHIVELOG',
        title: 'NOARCHIVELOG: the filled group will simply be overwritten',
        explanation:
          'In NOARCHIVELOG mode ARCn does nothing. Once the checkpoint completes, Group 1 is INACTIVE and LGWR will overwrite it when the cycle comes back around. That redo is gone forever.',
        notes: ['Check the mode with: ARCHIVE LOG LIST (or SELECT log_mode FROM v$database).'],
        whyItMatters:
          'Without archived logs you can only restore the last full cold backup: every change since then is lost. Almost every production database runs in ARCHIVELOG mode.',
        highlight: ['redo1'],
        packetPath: ['redo1'],
        packetLabel: 'not archived: will be overwritten',
        packetColor: '#fca5a5',
        cameraTarget: CAM.redoFiles,
      },
      {
        id: 'ls-cycle',
        title: 'The groups are reused in a circle: 1 → 2 → 3 → 1',
        explanation:
          'LGWR continues in Group 2, then Group 3, then comes back to Group 1. It can only reuse Group 1 if its checkpoint is complete and, in ARCHIVELOG mode, it has been archived.',
        notes: ['If it cannot, LGWR waits: "checkpoint not complete" or "log file switch (archiving needed)".'],
        whyItMatters:
          'Those two waits freeze every session that wants to change data. Enough groups, large enough logs, and a healthy archive destination keep the database flowing.',
        highlight: ['lgwr', 'redo1', 'redo2', 'redo3'],
        packetPath: ['lgwr', 'redo2'],
        packetLabel: 'G1 → G2 → G3 → G1',
        packetColor: '#bae6fd',
        cameraTarget: CAM.redoFiles,
      },
    ],
  },
  // ── 6. CONNECTING ──────────────────────────────────────────────────────────
  {
    id: 'connect',
    title: 'Connecting to Oracle (listener, server process, PGA)',
    summary:
      'What happens between typing sqlplus hr@orclpdb and getting the SQL> prompt: name resolution, the listener on port 1521, a server process being created, memory being allocated and the session being authenticated. Turn on the Shared Server switch to see dispatchers instead of a dedicated server process.',
    sqlExample: 'sqlplus hr/********@//db01:1521/orclpdb',
    result: { columns: ['Result'], rows: [['Connected.']] },
    initialState: { instanceStatus: 'OPEN', absent: ['serverProcess', 'pga'] },
    steps: [
      {
        id: 'con-request',
        title: 'User process sends a connect request to the listener (port 1521)',
        explanation:
          'The client resolves the connect identifier (tnsnames.ora, EZConnect //host:port/service, or LDAP) to a host, a port and a service name, then opens a TCP connection to the listener on the database server, usually on port 1521.',
        notes: ['Test it with: tnsping orclpdb (checks the listener is reachable, not the login).', 'No listener on that host/port → ORA-12541: TNS:no listener.'],
        whyItMatters:
          'Most "I can\'t connect" tickets are solved at this step: a wrong host, port or service name, a firewall blocking 1521, or a tnsnames.ora entry pointing to the wrong server.',
        highlight: ['userProcess', 'listener'],
        packetPath: ['userProcess', 'listener'],
        packetLabel: 'CONNECT orclpdb @ db01:1521',
        packetColor: '#e9d8ff',
        cameraTarget: CAM.connect,
      },
      {
        id: 'con-service',
        title: 'Listener checks that it knows the requested service',
        explanation:
          'The listener looks up the service name in its list of services. The database registers its services with the listener automatically (the LREG background process), so the listener knows which instance can serve "orclpdb" and how.',
        notes: ['Check with: lsnrctl status / lsnrctl services.', 'Unknown service → ORA-12514: TNS:listener does not currently know of service requested.'],
        whyItMatters:
          'ORA-12514 right after a database restart usually just means the instance has not registered yet (or LOCAL_LISTENER is wrong). Knowing about dynamic registration saves a lot of panic.',
        highlight: ['listener'],
        packetPath: ['listener'],
        packetLabel: 'service orclpdb? ✓ registered',
        packetColor: '#d2b3ff',
        cameraTarget: CAM.connect,
      },
      {
        id: 'con-spawn',
        condition: 'dedicatedServer',
        branchLabel: 'Dedicated',
        title: 'Listener spawns a dedicated server process',
        explanation:
          'In dedicated server mode (the default) the listener asks the operating system to start a new server process (on Linux: oracleORCL (LOCAL=NO)) just for this client, and hands the network connection over to it.',
        notes: ['One client connection = one OS process on the database server.', 'Too many → ORA-00020: maximum number of processes exceeded.'],
        whyItMatters:
          'Every dedicated connection costs an OS process and memory. Applications that open thousands of connections can exhaust PROCESSES or RAM, which is why connection pools exist.',
        highlight: ['listener', 'serverProcess'],
        packetPath: ['listener', 'serverProcess'],
        packetLabel: 'spawn server process',
        packetColor: '#fdba74',
        effects: { show: ['serverProcess'] },
        cameraTarget: CAM.spawn,
      },
      {
        id: 'con-pga',
        condition: 'dedicatedServer',
        branchLabel: 'Dedicated',
        title: 'PGA is allocated for the new server process',
        explanation:
          'The new server process gets its own private memory, the PGA. In dedicated mode the session memory (UGA: logon information, session variables, cursor state) lives inside this PGA.',
        whyItMatters: 'Total PGA grows with the number of sessions. PGA_AGGREGATE_LIMIT protects the server: when it is hit, the sessions using the most PGA are killed.',
        highlight: ['serverProcess', 'pga'],
        packetPath: ['serverProcess', 'pga'],
        packetLabel: 'allocate PGA (UGA inside)',
        packetColor: '#8cc2ff',
        effects: { show: ['pga'] },
        cameraTarget: CAM.serverClose,
      },
      {
        id: 'con-direct',
        condition: 'dedicatedServer',
        branchLabel: 'Dedicated',
        title: 'Client and server process now talk directly',
        explanation:
          'The listener has stepped out. From now on the user process talks directly to its own server process over this connection. The listener is no longer involved in anything this session does.',
        whyItMatters: 'This is why stopping or restarting the listener does not disconnect existing sessions: only new connections are affected.',
        highlight: ['userProcess', 'serverProcess'],
        packetPath: ['userProcess', 'serverProcess'],
        packetLabel: 'direct connection',
        packetColor: '#e9d8ff',
        cameraTarget: CAM.client,
      },
      {
        id: 'con-dispatcher',
        condition: 'sharedServer',
        branchLabel: 'Shared Server',
        title: 'Listener hands the connection to a dispatcher',
        explanation:
          'In Shared Server mode no new process is started. The listener passes the connection to the least-loaded dispatcher (D000). One dispatcher can handle hundreds of client connections.',
        notes: ['Clients can still force a dedicated server with (SERVER=DEDICATED) in the connect descriptor.'],
        whyItMatters: 'Shared Server lets a database serve far more connections than it could start processes for. But DBA work (SYSDBA, RMAN) and long batch jobs should always use dedicated servers.',
        highlight: ['listener', 'dispatcher'],
        packetPath: ['listener', 'dispatcher'],
        packetLabel: 'hand off to D000',
        packetColor: '#fdba74',
        cameraTarget: CAM.shared,
      },
      {
        id: 'con-queue',
        condition: 'sharedServer',
        branchLabel: 'Shared Server',
        title: 'Requests go through queues in the SGA to a shared server',
        explanation:
          'The client sends its requests to the dispatcher. The dispatcher puts each request on the request queue in the SGA; any idle shared server process (S000, S001...) takes it, runs it, and puts the answer on the dispatcher\'s response queue. Session memory (UGA) is kept in the Large Pool so any shared server can serve any session.',
        notes: ['No private PGA for the session: the UGA moves into the SGA (Large Pool).', 'Views: V$QUEUE, V$SHARED_SERVER, V$CIRCUIT.'],
        whyItMatters:
          'If the Large Pool is too small, Shared Server sessions fail with ORA-04031 errors. Long-running queries hog a shared server and make every other session wait in the queue.',
        highlight: ['userProcess', 'dispatcher', 'largePool', 'sharedServers'],
        packetPath: ['userProcess', 'dispatcher', 'largePool', 'sharedServers'],
        packetLabel: 'request queue → S000',
        packetColor: '#fdba74',
        cameraTarget: CAM.shared,
      },
      {
        id: 'con-auth-dedicated',
        condition: 'dedicatedServer',
        branchLabel: 'Dedicated',
        title: 'Authentication and session creation: "Connected."',
        explanation:
          'The server process checks the username and password hash against the data dictionary and that the user has the CREATE SESSION privilege. A session is created (it now appears in V$SESSION) and the client prints "Connected.".',
        notes: ['Wrong password → ORA-01017. Locked account → ORA-28000.'],
        whyItMatters: 'Repeated failed logins can lock an account (FAILED_LOGIN_ATTEMPTS in the profile), a classic cause of application outages after a password change.',
        highlight: ['serverProcess', 'dictCache', 'userProcess'],
        packetPath: ['serverProcess', 'dictCache', 'serverProcess', 'userProcess'],
        packetLabel: 'Connected.',
        packetColor: '#8cffc1',
        showResult: true,
        cameraTarget: CAM.dictCache,
      },
      {
        id: 'con-auth-shared',
        condition: 'sharedServer',
        branchLabel: 'Shared Server',
        title: 'Authentication and session creation: "Connected."',
        explanation:
          'A shared server checks the credentials and the CREATE SESSION privilege against the data dictionary, the session is created (V$SESSION shows SERVER = SHARED), and the answer goes back through the dispatcher to the client.',
        whyItMatters: 'Seeing SERVER = SHARED or NONE in V$SESSION tells you a session is using Shared Server, which matters when you trace or tune it.',
        highlight: ['sharedServers', 'dictCache', 'dispatcher', 'userProcess'],
        packetPath: ['sharedServers', 'dictCache', 'sharedServers', 'dispatcher', 'userProcess'],
        packetLabel: 'Connected.',
        packetColor: '#8cffc1',
        showResult: true,
        cameraTarget: CAM.shared,
      },
    ],
  },

  // ── 7. STARTUP ─────────────────────────────────────────────────────────────
  {
    id: 'startup',
    title: 'Instance startup: NOMOUNT → MOUNT → OPEN',
    summary:
      'Start from a shut-down database and watch STARTUP go through its three stages: NOMOUNT (parameter file read, SGA allocated, background processes started), MOUNT (control files opened) and OPEN (data files and online redo logs opened).',
    sqlExample: 'STARTUP;   -- same as STARTUP NOMOUNT; ALTER DATABASE MOUNT; ALTER DATABASE OPEN;',
    initialState: { instanceStatus: 'SHUTDOWN', block: 'absent', absent: [...INSTANCE_PARTS, 'serverProcess', 'pga'], closed: DB_FILES },
    steps: [
      {
        id: 'st-connect',
        title: 'DBA connects AS SYSDBA to an idle instance',
        explanation:
          'Nothing is running yet: no SGA, no background processes, all files closed. The DBA runs sqlplus / as sysdba. Because the dictionary is not available, SYSDBA is authenticated by the operating system (dba group) or, for remote connections, by the password file. SQL*Plus answers "Connected to an idle instance."',
        whyItMatters: 'This is why SYSDBA can always log in, even when the database is down, and why the password file must be kept in sync (and copied to standbys).',
        highlight: ['userProcess', 'serverProcess', 'passwordFile'],
        packetPath: ['userProcess', 'passwordFile'],
        packetLabel: 'connect / as sysdba',
        packetColor: '#e9d8ff',
        effects: { show: ['serverProcess', 'pga'] },
        cameraTarget: CAM.startupSpfile,
      },
      {
        id: 'st-spfile',
        title: 'NOMOUNT 1: the parameter file (SPFILE) is read',
        explanation:
          'STARTUP looks for spfile<SID>.ora, then spfile.ora, then init<SID>.ora in $ORACLE_HOME/dbs. The parameters decide the SGA size, process limits, the control file locations and much more.',
        notes: ['Typo in a parameter → the instance will not even reach NOMOUNT (e.g. LRM-00101, ORA-01078).'],
        whyItMatters:
          'A bad change written with SCOPE=SPFILE only bites at the next restart. Keep a PFILE backup (CREATE PFILE FROM SPFILE) so you can always start the instance.',
        highlight: ['spfile', 'instance'],
        packetPath: ['spfile', 'sga'],
        packetLabel: 'read init parameters',
        packetColor: '#c9ffe1',
        cameraTarget: CAM.startupSpfile,
      },
      {
        id: 'st-nomount',
        title: 'NOMOUNT 2: SGA allocated and background processes started',
        explanation:
          'Oracle allocates the SGA in shared memory and starts the background processes (PMON, SMON, DBWn, LGWR, CKPT, MMON, ...). The instance now exists, but no database is attached to it: no data files, redo logs or even control files are open.',
        notes: ['V$INSTANCE.STATUS = STARTED.', 'NOMOUNT is used to create a database or restore a control file with RMAN.'],
        whyItMatters:
          'If the server does not have enough memory or huge pages / shared memory limits are wrong, startup fails right here (ORA-27102: out of memory). NOMOUNT is also the starting point for RMAN duplicate and control file restores.',
        highlight: ['instance', ...INSTANCE_PARTS],
        packetPath: ['sga'],
        packetLabel: 'SGA allocated, processes started',
        packetColor: '#8cc2ff',
        effects: { show: INSTANCE_PARTS, instanceStatus: 'NOMOUNT' },
        cameraTarget: CAM.overview,
      },
      {
        id: 'st-mount',
        title: 'MOUNT: the control files are opened',
        explanation:
          'Oracle opens every control file listed in CONTROL_FILES and reads the database structure: the database name, and the names and locations of all data files and online redo logs. The database is now associated with the instance, but the data files are still closed.',
        notes: ['V$INSTANCE.STATUS = MOUNTED.', 'Missing or mismatched control file copy → ORA-00205: error in identifying control file.'],
        whyItMatters:
          'MOUNT is where many DBA tasks are done: switching ARCHIVELOG mode, renaming data files, full database recovery with RMAN, and managing a physical standby.',
        highlight: ['controlFiles', 'sga'],
        packetPath: ['controlFiles', 'sga'],
        packetLabel: 'DB name, file list, SCNs',
        packetColor: '#c9ffe1',
        effects: { open: ['controlFiles'], instanceStatus: 'MOUNTED' },
        cameraTarget: CAM.startupMount,
      },
      {
        id: 'st-open',
        title: 'OPEN: data files and online redo logs are opened',
        explanation:
          'Oracle opens every online data file and the online redo log groups. SMON checks that the data file headers are consistent with the control file (same checkpoint SCN). If they are not, because the instance crashed, instance recovery runs automatically first.',
        notes: ['V$DATABASE.OPEN_MODE = READ WRITE.', 'Missing data file → ORA-01157; file needs recovery → ORA-01113.'],
        whyItMatters:
          'Errors at OPEN tell you exactly which file is missing or out of date. Knowing which stage failed narrows the problem to the parameter file, the control files or the data files.',
        highlight: ['dataFiles', 'undoTablespace', 'redo1', 'redo2', 'redo3', 'smon'],
        packetPath: ['sga', 'dataFiles'],
        packetLabel: 'open data files + redo logs',
        packetColor: '#c9ffe1',
        effects: { open: OPEN_FILES, instanceStatus: 'OPEN', currentRedoGroup: 2, logSequence: 42 },
        cameraTarget: CAM.startupOpen,
      },
      {
        id: 'st-register',
        title: 'Services are registered with the listener: users can connect',
        explanation:
          'The LREG process registers the database services with the listener. From now on, application users can connect through the listener, and the database is fully available.',
        notes: ['Force registration with: ALTER SYSTEM REGISTER;'],
        whyItMatters: 'After a restart, connections can fail for a few seconds until registration happens. Applications should retry instead of failing hard.',
        highlight: ['listener', 'instance'],
        packetPath: ['sga', 'listener'],
        packetLabel: 'register services (LREG)',
        packetColor: '#d2b3ff',
        cameraTarget: CAM.overview,
      },
    ],
  },

  // ── 8. CRASH & RECOVERY ────────────────────────────────────────────────────
  {
    id: 'crash-recovery',
    title: 'Instance crash & recovery (SMON roll forward / roll back)',
    summary:
      'Two transactions are in memory: one COMMITTED (KING\'s raise, only in the redo log so far) and one NOT committed. The instance crashes and the SGA is lost. At the next startup SMON rolls forward with redo and rolls back with undo so that the database is consistent again, without losing a single committed change.',
    sqlExample: 'SHUTDOWN ABORT;   -- or a power failure, an OS crash, a killed background process...',
    initialState: { instanceStatus: 'OPEN', block: 'dirty', scn: 2201500, currentRedoGroup: 2, logSequence: 42 },
    steps: [
      {
        id: 'cr-before',
        title: 'Before the crash: changes are still only in memory',
        explanation:
          'Transaction A (KING\'s salary 5000 → 5500) is COMMITTED: its redo is safe in the online redo log, but the changed block is still dirty in the buffer cache. Transaction B (another update) is NOT committed. The data files on disk do not contain either change yet.',
        whyItMatters: 'This situation is completely normal and happens all the time. It is safe only because of the redo log; this is the whole point of the write-ahead logging design.',
        highlight: ['bufferCache', 'redo2'],
        packetPath: ['bufferCache'],
        targetBlock: true,
        packetLabel: 'committed, not yet on disk',
        packetShape: 'cube',
        packetColor: '#ff8a94',
        cameraTarget: CAM.overview,
      },
      {
        id: 'cr-crash',
        title: 'CRASH: the instance dies and the SGA is lost',
        explanation:
          'Power failure, an OS crash, SHUTDOWN ABORT or a critical background process dying: the instance disappears instantly. Everything in memory is gone, including the dirty block with KING\'s committed change. No checkpoint was taken and the files were not closed cleanly.',
        notes: ['The files on disk survive. The alert log shows the reason for the termination.'],
        whyItMatters:
          'After a crash, the database is not "corrupted": the files are just inconsistent. Oracle fixes this automatically at the next startup. Understanding this keeps you calm at 3 a.m.',
        highlight: ['instance'],
        packetPath: ['sga'],
        packetLabel: '💥 instance crashed',
        packetColor: '#ff3b4e',
        effects: { instanceStatus: 'CRASHED', alert: ['instance'], hide: [...INSTANCE_PARTS, 'serverProcess', 'pga'], close: DB_FILES, block: 'absent' },
        cameraTarget: CAM.overview,
      },
      {
        id: 'cr-startup',
        title: 'STARTUP: NOMOUNT and MOUNT as usual',
        explanation:
          'The DBA (or Oracle Restart / Clusterware) runs STARTUP. The SPFILE is read, a new SGA is allocated, background processes start (NOMOUNT), and the control files are opened (MOUNT).',
        whyItMatters: 'Instance recovery needs no DBA action: you just start the instance. Only media recovery (a lost or damaged file) needs RMAN.',
        highlight: ['spfile', 'instance', 'controlFiles'],
        packetPath: ['spfile', 'sga'],
        packetLabel: 'STARTUP',
        packetColor: '#c9ffe1',
        effects: { instanceStatus: 'MOUNTED', clearAlert: ['instance'], show: INSTANCE_PARTS, open: ['controlFiles'] },
        cameraTarget: CAM.startupSpfile,
      },
      {
        id: 'cr-detect',
        title: 'Oracle detects that instance recovery is needed',
        explanation:
          'When opening, Oracle sees that the data files were not closed cleanly: their headers still show the last checkpoint SCN and the control file says the database was open. Recovery must start at the checkpoint position recorded by CKPT.',
        whyItMatters: 'The distance between the last checkpoint and the end of the redo decides how long recovery takes. FAST_START_MTTR_TARGET lets you control it.',
        highlight: ['controlFiles', 'smon', 'dataFiles'],
        packetPath: ['controlFiles', 'smon'],
        packetLabel: 'not closed cleanly → recover',
        packetColor: '#fde047',
        effects: { instanceStatus: 'OPENING: recovery', open: OPEN_FILES },
        cameraTarget: CAM.recovery,
      },
      {
        id: 'cr-roll-forward',
        title: 'SMON roll forward: apply redo from the online redo logs',
        explanation:
          'SMON reads the online redo logs from the checkpoint position to the end and re-applies every change to the data blocks (reading them into the buffer cache). This brings back KING\'s committed change, but also transaction B\'s uncommitted change and the undo for it: redo replays everything.',
        notes: ['Also called cache recovery. Only ONLINE redo logs are needed, never archived logs.', 'The alert log shows "Started redo application ... Completed redo application".'],
        whyItMatters:
          'This is why committed transactions are never lost in a crash, and why losing the CURRENT online redo log group is so serious: it is the only copy of recent committed changes.',
        highlight: ['redo2', 'smon', 'bufferCache'],
        packetPath: ['redo2', 'smon', 'bufferCache'],
        packetLabel: 'apply redo → changes rebuilt',
        packetColor: '#bae6fd',
        effects: { block: 'dirty', scn: 2201500 },
        cameraTarget: CAM.recovery,
      },
      {
        id: 'cr-open',
        title: 'The database OPENS',
        explanation:
          'As soon as roll forward is finished, the database is opened and users can work again. Transaction B is still in the blocks, but its rows stay locked until it is rolled back.',
        notes: ['This is "fast-start" recovery: users do not wait for the roll back phase.'],
        whyItMatters: 'Opening before roll back finishes keeps downtime short. Users only wait if they hit a row still locked by a dead transaction.',
        highlight: ['instance', 'smon'],
        packetPath: ['smon'],
        packetLabel: 'OPEN',
        packetColor: '#8cffc1',
        effects: { instanceStatus: 'OPEN' },
        cameraTarget: CAM.overview,
      },
      {
        id: 'cr-roll-back',
        title: 'SMON roll back: undo uncommitted transactions',
        explanation:
          'Using the undo records (which were themselves recovered by roll forward), SMON and parallel recovery slaves roll back transaction B because it never committed. KING\'s committed change stays. The database is now exactly as it was at the moment of the crash, with only committed data.',
        notes: ['Also called transaction recovery. Progress: V$FAST_START_TRANSACTIONS.'],
        whyItMatters:
          'Redo guarantees no committed change is lost; undo guarantees no uncommitted change survives. Together they give you consistency after any crash, the "C" and "D" in ACID.',
        highlight: ['undoTablespace', 'smon', 'bufferCache'],
        packetPath: ['undoTablespace', 'smon', 'bufferCache'],
        packetLabel: 'undo uncommitted txn B',
        packetColor: '#d9f99d',
        cameraTarget: CAM.rollback,
      },
      {
        id: 'cr-pmon',
        title: 'Related: when only one user process fails, PMON cleans up',
        explanation:
          'Not every failure is an instance crash. If one client dies (laptop closed, network cut, process killed), the instance keeps running. PMON (with its helper processes CLMN/CLnn) detects the dead session, rolls back its open transaction, releases its locks and frees its server process and PGA.',
        notes: ['Without this, a dead session would hold row locks forever.'],
        whyItMatters: 'This is why killed sessions sometimes stay "KILLED" for a while in V$SESSION: PMON is still rolling back a big transaction before it can release the locks.',
        highlight: ['pmon', 'serverProcess', 'userProcess'],
        packetPath: ['pmon', 'serverProcess'],
        packetLabel: 'clean up dead session',
        packetColor: '#fdba74',
        cameraTarget: CAM.fetch,
      },
    ],
  },
  // ═══════════════════════ READ CONSISTENCY & UNDO MODULE ═══════════════════════
  {
    id: 'read-consistency',
    module: 'undo',
    title: 'Read consistency in action (undo & CR blocks)',
    summary:
      'Session A starts a long query at SCN 1000. While it runs, Session B changes employee 7839 from 5000 to 9000 and commits. Watch how Session A still gets the answer as of SCN 1000 by building a consistent-read copy from undo, and how neither session ever waits for the other.',
    sqlExample: 'A: SELECT SUM(sal) FROM emp;\nB: UPDATE emp SET sal = 9000 WHERE empno = 7839; COMMIT;',
    initialState: { block: 'present', scn: 998, currentRedoGroup: 1, absent: ['undoBlock', 'crClone'], undo: UNDO_START },
    steps: [
      {
        id: 'rc-a-starts',
        title: 'Session A starts a long query at SCN 1000',
        explanation:
          'Session A runs SELECT SUM(sal) FROM emp over a large table. When the statement starts, Oracle records the current SCN, 1000, as its query SCN. Every row this query returns must look exactly as it did at SCN 1000.',
        notes: ['This is statement-level read consistency, the default (READ COMMITTED) behaviour.', 'The blue badge on Session A shows its snapshot SCN.'],
        whyItMatters:
          'This is why a report never shows a half-applied transfer (money gone from one account but not yet in the other), even while hundreds of users change data under it.',
        views: ['V$DATABASE.CURRENT_SCN', 'V$SESSION', 'V$SQL (ELAPSED_TIME)'],
        scnMarker: 'A query starts (SCN 1000)',
        highlight: ['sessionA', 'serverA', 'pgaA'],
        packetPath: ['sessionA', 'serverA', 'pgaA'],
        packetLabel: 'SELECT SUM(sal) @ SCN 1000',
        packetColor: '#93c5fd',
        effects: { scn: 1000, undo: { snapshotScn: 1000, aProgress: 0.05 } },
        cameraTarget: UCAM.sessionA,
      },
      {
        id: 'rc-a-reads',
        title: 'Session A reads block after block',
        explanation:
          'The server process reads the table block by block into the buffer cache and adds up the salaries. For each block it checks: was it changed after SCN 1000? So far no, so the blocks are used as they are. It has not reached the block holding employee 7839 yet.',
        notes: ['Reads in "consistent mode" are counted as consistent gets.', 'The progress bar on Session A shows how far the query has got.'],
        whyItMatters:
          'The query takes no row locks while reading. That is the first half of "readers don\'t block writers": there is nothing for a writer to wait for.',
        views: ['V$SESSTAT: consistent gets', 'V$SESSION_LONGOPS'],
        highlight: ['serverA', 'bufferCache'],
        packetPath: ['serverA', 'bufferCache'],
        packetLabel: 'consistent gets',
        packetShape: 'cube',
        packetColor: '#93c5fd',
        effects: { undo: { aProgress: 0.4 } },
        cameraTarget: UCAM.readBlocks,
      },
      {
        id: 'rc-b-update',
        title: 'Session B updates 7839: the before image goes to undo',
        explanation:
          'Session B runs UPDATE emp SET sal = 9000 WHERE empno = 7839. Its server process first writes an undo record with the before image (SAL = 5000) into an undo block, then changes the row to 9000 in the data block. The block\'s ITL (interested transaction list) entry records transaction B and points to that undo.',
        notes: [
          'B does not wait for A: A holds no locks. B locks only row 7839 (against other writers).',
          'The undo block is an ordinary buffer in the buffer cache; DBWn writes it to the undo tablespace later.',
          'Orange in the undo ring = ACTIVE undo of an open transaction. It can never be overwritten.',
        ],
        whyItMatters:
          'Undo holds the before image so the change can be rolled back and so other sessions can still see the old value. Every UPDATE and DELETE therefore costs undo space, which you must size for.',
        views: ['V$TRANSACTION (USED_UBLK, START_SCN)', 'V$LOCK (TX lock)', 'DBA_UNDO_EXTENTS.STATUS = ACTIVE'],
        scnMarker: 'B updates',
        highlight: ['sessionB', 'serverB', 'bufferCache', 'undoBlock', 'undoTablespace'],
        packetPath: ['bufferCache', 'undoBlock'],
        packetLabel: 'before image: 5000',
        packetShape: 'cube',
        packetColor: '#fb923c',
        targetBlock: true,
        effects: {
          block: 'dirty',
          scn: 1002,
          show: ['undoBlock'],
          undo: { dataSal: 9000, itl: 'active', bSees: '9000 (not committed)', bTxn: 'active', ringPhase: 'bUpdate' },
        },
        cameraTarget: UCAM.blockAndUndo,
      },
      {
        id: 'rc-b-redo',
        title: 'Redo records both changes (briefly)',
        explanation:
          'The server process also writes redo into the redo log buffer: one change vector for the data block (SAL 5000 → 9000) and one for the undo block (the new undo record). Redo is for recovery; undo is for rollback and read consistency.',
        notes: ['Undo = before images, used to undo changes and to rebuild old versions.', 'Redo = change vectors, used to replay changes after a crash or media failure.'],
        whyItMatters:
          'Because undo blocks are protected by redo, Oracle can recover the undo after a crash and then roll back transactions that never committed.',
        views: ['V$SESSTAT: redo size', 'V$SESSTAT: undo change vector size'],
        highlight: ['serverB', 'redoBuffer'],
        packetPath: ['serverB', 'redoBuffer'],
        packetLabel: 'redo: data + undo change',
        packetColor: '#fca5a5',
        cameraTarget: UCAM.redo,
      },
      {
        id: 'rc-b-commit',
        title: 'Session B commits at SCN 1005',
        explanation:
          'Session B commits. Its transaction gets commit SCN 1005 and LGWR writes the redo, including the commit record, to the online redo log. The undo is NOT deleted: it turns from active (orange) to unexpired (yellow) and is kept for UNDO_RETENTION if space allows.',
        notes: [
          'Strictly, Oracle may leave the commit SCN in the undo segment header\'s transaction table and update the block later (delayed block cleanout). The result for readers is the same.',
          'New queries that start now will see 9000.',
        ],
        whyItMatters:
          'Committed undo is still precious: long-running queries that started before the commit may need it. That is what UNDO_RETENTION protects.',
        views: ['V$TRANSACTION (B is gone)', 'DBA_UNDO_EXTENTS.STATUS = UNEXPIRED', 'UNDO_RETENTION'],
        scnMarker: 'B commits (SCN 1005)',
        highlight: ['sessionB', 'serverB', 'redoBuffer', 'lgwr', 'redo1', 'undoTablespace'],
        packetPath: ['redoBuffer', 'lgwr', 'redo1'],
        packetLabel: 'commit SCN 1005',
        packetColor: '#fde047',
        effects: { scn: 1005, undo: { itl: 'committed', blockScn: 1005, bSees: '9000', bTxn: 'committed', ringPhase: 'bCommit' } },
        cameraTarget: UCAM.commit,
      },
      {
        id: 'rc-a-reaches',
        title: 'Session A reaches the 7839 block: "too new for me"',
        explanation:
          'Session A finally reaches the block that holds employee 7839. The block was changed by a transaction that committed at SCN 1005, which is later than A\'s query SCN 1000. Using this version would mix data from two points in time, so A cannot use the block as it is.',
        notes: ['The ⚠ on the block: block change SCN 1005 > query SCN 1000.', 'A does not wait and does not lock anything. It just needs an older version.'],
        whyItMatters:
          'This check happens for every block a query touches. On a busy system, long queries can spend a lot of time building old versions: watch "consistent gets" and "undo records applied".',
        views: ['V$SESSTAT: consistent changes', 'V$BH'],
        scnMarker: 'A reads block',
        highlight: ['serverA', 'bufferCache', 'sessionA'],
        packetPath: ['serverA', 'bufferCache'],
        packetLabel: 'SCN 1005 > 1000 ⚠',
        packetShape: 'cube',
        packetColor: '#fbbf24',
        targetBlock: true,
        effects: { undo: { warning: true, aProgress: 0.75 } },
        cameraTarget: UCAM.dataBlock,
      },
      {
        id: 'rc-a-clone',
        title: 'Session A builds a CR clone from undo',
        explanation:
          'A\'s server process copies the current block in the buffer cache (the CR clone, blue outline). It follows the ITL pointer to B\'s undo record and applies the before image to the clone: SAL goes back to 5000. Now the clone looks exactly as the block did at SCN 1000.',
        notes: [
          'The current block still says 9000, and the data file is not changed back. The clone lives only in the buffer cache.',
          'If several transactions changed the block, Oracle applies their undo one after another, newest first.',
        ],
        whyItMatters:
          'This is the mechanism behind "writers don\'t block readers". A reader never needs the writer to finish or roll back, because the undo already holds the old version.',
        views: ['V$SESSTAT: CR blocks created', 'data blocks consistent reads - undo records applied', 'V$BH (STATUS = cr)'],
        highlight: ['bufferCache', 'undoBlock', 'crClone', 'serverA'],
        packetPath: ['bufferCache', 'undoBlock', 'crClone'],
        packetLabel: 'apply undo: SAL = 5000',
        packetShape: 'cube',
        packetColor: '#60a5fa',
        targetBlock: true,
        effects: { show: ['crClone'], undo: { clone: 'applied', itl: 'following' } },
        cameraTarget: UCAM.cloneClose,
      },
      {
        id: 'rc-a-result',
        title: 'Session A reads the clone: its sum uses 5000',
        explanation:
          'Session A reads the CR clone instead of the current block and adds 5000, not 9000, to its SUM. Session A saw consistent data as of SCN 1000. Session B was never blocked. Session A was never blocked.',
        notes: ['Run the same query again now and it starts at a new SCN (after 1005), so it will see 9000.'],
        whyItMatters:
          'Users sometimes report "my report doesn\'t show the change I just committed". If the report started before the commit, that is read consistency working as designed.',
        views: ['V$SQL (ROWS_PROCESSED)'],
        highlight: ['crClone', 'serverA', 'sessionA'],
        packetPath: ['crClone', 'serverA', 'sessionA'],
        packetLabel: 'SAL = 5000 ✓',
        packetColor: '#93c5fd',
        effects: { undo: { aSees: '5000', aProgress: 1, itl: 'committed', warning: false } },
        cameraTarget: UCAM.sessions,
      },
      {
        id: 'rc-summary',
        title: 'Summary: what A saw vs. what B saw',
        explanation:
          'The same row, at the same moment, had two correct answers: 5000 for Session A (as of SCN 1000) and 9000 for Session B (its own change, then committed). Oracle produced both without a single lock wait, using undo.',
        whyItMatters:
          'Read consistency + undo is the core of Oracle\'s concurrency model. Interviewers love it: "readers don\'t block writers, writers don\'t block readers, and the old version comes from undo".',
        views: ['V$UNDOSTAT', 'DBA_UNDO_EXTENTS', 'UNDO_RETENTION', 'UNDO_TABLESPACE'],
        summary: 'read-consistency',
        highlight: ['sessionA', 'sessionB', 'bufferCache', 'crClone', 'undoBlock', 'undoTablespace'],
        packetPath: [],
        packetLabel: '',
        cameraTarget: UCAM.overview,
      },
    ],
  },
  {
    id: 'snapshot-too-old',
    module: 'undo',
    usesUndoLab: true,
    title: 'ORA-01555: snapshot too old (Undo Lab)',
    summary:
      'Same start as the read consistency scenario, but now many other transactions commit while Session A\'s long query runs. Use the Undo Lab sliders to size the undo tablespace, set UNDO_RETENTION and the workload, then play: the simulation decides whether B\'s before image survives or Session A fails with ORA-01555.',
    sqlExample: 'A: SELECT SUM(sal) FROM emp;   -- long-running\nB: UPDATE emp SET sal = 9000 WHERE empno = 7839; COMMIT;\nT1..Tn: other short transactions',
    initialState: { block: 'present', scn: 998, currentRedoGroup: 1, absent: ['undoBlock', 'crClone'], undo: UNDO_START },
    steps: [
      {
        id: 'so-a-starts',
        title: 'Session A starts a long query at SCN 1000',
        explanation:
          'Session A starts SELECT SUM(sal) FROM emp with query SCN 1000. Its duration comes from the "Query duration" slider. Everything it reads must look as of SCN 1000, so it may need undo that is up to that old.',
        whyItMatters: 'The longer a query runs, the older the undo it may need. Your longest query sets the minimum undo retention your system needs.',
        views: ['V$UNDOSTAT.MAXQUERYLEN', 'V$SESSION_LONGOPS'],
        scnMarker: 'A query starts (SCN 1000)',
        highlight: ['sessionA', 'serverA', 'pgaA'],
        packetPath: ['sessionA', 'serverA', 'bufferCache'],
        packetLabel: 'SELECT SUM(sal) @ SCN 1000',
        packetColor: '#93c5fd',
        effects: { scn: 1000, undo: { snapshotScn: 1000, aProgress: 0.1 } },
        cameraTarget: UCAM.sessionA,
      },
      {
        id: 'so-b-update',
        title: 'Session B updates 7839: before image 5000 goes to undo',
        explanation:
          'As before, Session B writes the before image (SAL = 5000) into an undo block, changes the row to 9000 and records an ITL entry that points to the undo. Redo is written for both changes.',
        whyItMatters: 'This undo record is the only place the old value 5000 still exists. Session A will need it later.',
        views: ['V$TRANSACTION', 'DBA_UNDO_EXTENTS.STATUS = ACTIVE'],
        scnMarker: 'B updates',
        highlight: ['sessionB', 'serverB', 'bufferCache', 'undoBlock', 'undoTablespace'],
        packetPath: ['bufferCache', 'undoBlock'],
        packetLabel: 'before image: 5000',
        packetShape: 'cube',
        packetColor: '#fb923c',
        targetBlock: true,
        effects: {
          block: 'dirty',
          scn: 1002,
          show: ['undoBlock'],
          undo: { dataSal: 9000, itl: 'active', bSees: '9000 (not committed)', bTxn: 'active', ringPhase: 'bUpdate', aProgress: 0.2 },
        },
        cameraTarget: UCAM.blockAndUndo,
      },
      {
        id: 'so-b-commit',
        title: 'Session B commits (SCN 1005): its undo becomes unexpired',
        explanation:
          'B commits at SCN 1005. Its undo turns yellow (unexpired): Oracle will try to keep it for UNDO_RETENTION seconds. "Try" is the key word: without RETENTION GUARANTEE, unexpired undo can still be overwritten when the undo tablespace runs out of space.',
        whyItMatters: 'UNDO_RETENTION is a target, not a promise, unless the tablespace has RETENTION GUARANTEE.',
        views: ['DBA_UNDO_EXTENTS.STATUS = UNEXPIRED', 'UNDO_RETENTION'],
        scnMarker: 'B commits (SCN 1005)',
        highlight: ['sessionB', 'redoBuffer', 'lgwr', 'undoTablespace'],
        packetPath: ['serverB', 'redoBuffer', 'lgwr'],
        packetLabel: 'commit SCN 1005',
        packetColor: '#fde047',
        effects: { scn: 1005, undo: { itl: 'committed', blockScn: 1005, bSees: '9000', bTxn: 'committed', ringPhase: 'bCommit', aProgress: 0.25 } },
        cameraTarget: UCAM.undoRing,
      },
      {
        id: 'so-churn',
        title: 'Other sessions commit transactions: the undo ring fills and wraps',
        explanation:
          'While A\'s query keeps running, other sessions (gray) run and commit their own transactions. Each one needs undo space. Oracle uses free blocks first, then expired undo, then (if allowed) grows the tablespace. If none of that works, it overwrites the oldest unexpired undo.',
        notes: ['Watch the ring: orange = active, yellow = unexpired, gray = expired. The block with B\'s before image is marked "5000".', 'The Undo Lab log below shows exactly what happened, with the simulated clock.'],
        whyItMatters:
          'Undo space is a circular buffer shared by the whole database. A burst of small transactions elsewhere can destroy the undo a long-running report needs.',
        views: ['V$UNDOSTAT (UNDOBLKS, TXNCOUNT, UNXPSTEALCNT, EXPSTEALCNT)', 'DBA_UNDO_EXTENTS'],
        showSimLog: true,
        highlight: ['otherSessions', 'undoTablespace'],
        packetPath: ['otherSessions', 'undoTablespace'],
        packetLabel: 'new undo',
        packetColor: '#cbd5e1',
        travelSeconds: 6,
        effects: { hide: ['undoBlock'], scn: 1093, undo: { ringPhase: 'churn', aProgress: 0.7 } },
        cameraTarget: UCAM.churn,
      },
      {
        id: 'so-lost',
        condition: 'undoOverwritten',
        branchLabel: 'Undo overwritten',
        title: 'B\'s before image is overwritten',
        explanation:
          'The undo tablespace ran out of reusable space, so Oracle reused the block that held B\'s before image (SAL = 5000). B\'s transaction is committed, so nothing is lost for B. But the only copy of the old value is now gone.',
        notes: ['This is allowed: B committed, so its undo is no longer needed for rollback, only for read consistency.'],
        whyItMatters: 'In V$UNDOSTAT, UNXPSTEALCNT > 0 means unexpired undo was stolen: a warning sign for ORA-01555.',
        views: ['V$UNDOSTAT.UNXPSTEALCNT', 'V$UNDOSTAT.EXPSTEALCNT', 'V$UNDOSTAT.SSOLDERRCNT'],
        highlight: ['undoTablespace'],
        packetPath: [],
        packetLabel: '',
        effects: { undo: { ringPhase: 'final' } },
        cameraTarget: UCAM.undoRing,
      },
      {
        id: 'so-kept',
        condition: 'undoSurvives',
        branchLabel: 'Undo survived',
        title: 'B\'s before image is still in undo',
        explanation:
          'The undo tablespace had enough reusable space (or could grow, or was protected by RETENTION GUARANTEE), so the block holding B\'s before image (SAL = 5000) was never overwritten.',
        whyItMatters: 'This is the goal of undo sizing: keep committed undo at least as long as your longest query runs.',
        views: ['V$UNDOSTAT.TUNED_UNDORETENTION', 'V$UNDOSTAT.MAXQUERYLEN'],
        highlight: ['undoTablespace'],
        packetPath: [],
        packetLabel: '',
        effects: { undo: { ringPhase: 'final' } },
        cameraTarget: UCAM.undoRing,
      },
      {
        id: 'so-follow-broken',
        condition: 'undoOverwritten',
        branchLabel: 'Undo overwritten',
        title: 'Session A follows the ITL to undo… and finds it gone',
        explanation:
          'Session A reaches block 7839, sees it is newer than SCN 1000 and follows the ITL pointer to B\'s undo record to build a CR clone. But that undo block now belongs to another transaction. The old version cannot be rebuilt.',
        whyItMatters: 'Oracle never guesses or returns mixed data. If it cannot prove what the block looked like at SCN 1000, the query fails.',
        views: ['V$UNDOSTAT.SSOLDERRCNT'],
        scnMarker: 'A reads block',
        highlight: ['serverA', 'bufferCache', 'undoTablespace'],
        packetPath: ['serverA', 'bufferCache', 'undoTablespace'],
        packetLabel: 'need undo for SCN 1000',
        packetShape: 'cube',
        packetColor: '#fbbf24',
        targetBlock: true,
        effects: { alert: ['undoTablespace'], undo: { warning: true, itl: 'broken', aProgress: 0.95 } },
        cameraTarget: UCAM.itl,
      },
      {
        id: 'so-error',
        condition: 'undoOverwritten',
        branchLabel: 'Undo overwritten',
        title: 'Session A fails with ORA-01555',
        explanation:
          'After running for its full duration, Session A\'s query fails with ORA-01555: snapshot too old. All the work is lost and the report must be rerun. Session B and the other sessions were not affected at all.',
        whyItMatters: 'ORA-01555 hits the long-running reports and batch jobs that are the most expensive to rerun, so it is worth preventing.',
        views: ['alert log (ORA-01555 with the SQL text and query duration)', 'V$UNDOSTAT.SSOLDERRCNT'],
        scnMarker: 'ORA-01555',
        highlight: ['sessionA', 'serverA'],
        packetPath: ['serverA', 'sessionA'],
        packetLabel: 'ORA-01555',
        packetColor: '#f87171',
        effects: {
          alert: ['sessionA'],
          clearAlert: ['undoTablespace'],
          undo: { aSees: 'ORA-01555', error: 'ORA-01555: snapshot too old: rollback segment number 12 with name "_SYSSMU12_1849293$" too small' },
        },
        cameraTarget: UCAM.sessionA,
      },
      {
        id: 'so-fixes',
        condition: 'undoOverwritten',
        branchLabel: 'Undo overwritten',
        title: 'Why it happened and how to fix it',
        explanation:
          'The undo Session A needed was overwritten before its query finished. Change the Undo Lab settings and replay to see which fixes work.',
        whyItMatters: 'In the alert log, ORA-01555 lines include "Query Duration=… sec". Compare that with UNDO_RETENTION and V$UNDOSTAT.TUNED_UNDORETENTION.',
        views: ['V$UNDOSTAT', 'DBA_UNDO_EXTENTS', 'UNDO_RETENTION', 'UNDO_TABLESPACE'],
        summary: 'ora-01555',
        highlight: ['undoTablespace', 'sessionA'],
        packetPath: [],
        packetLabel: '',
        cameraTarget: UCAM.overview,
      },
      {
        id: 'so-follow-ok',
        condition: 'undoSurvives',
        branchLabel: 'Undo survived',
        title: 'Session A follows the ITL and reads B\'s undo block',
        explanation:
          'Session A reaches block 7839, sees that it is newer than SCN 1000 and follows the ITL pointer to B\'s undo. The undo block is read from the undo tablespace back into the buffer cache.',
        whyItMatters: 'Reading old undo can mean physical reads from the undo tablespace, which is one reason long queries get slower on busy systems.',
        views: ['V$SESSTAT: consistent gets', 'V$SESSTAT: physical reads'],
        scnMarker: 'A reads block',
        highlight: ['serverA', 'bufferCache', 'undoTablespace', 'undoBlock'],
        packetPath: ['bufferCache', 'undoTablespace', 'undoBlock'],
        packetLabel: 'follow ITL → undo',
        packetShape: 'cube',
        packetColor: '#fbbf24',
        targetBlock: true,
        effects: { show: ['undoBlock'], undo: { warning: true, itl: 'following', aProgress: 0.9 } },
        cameraTarget: UCAM.itl,
      },
      {
        id: 'so-clone-ok',
        condition: 'undoSurvives',
        branchLabel: 'Undo survived',
        title: 'Session A builds the CR clone: SAL = 5000',
        explanation:
          'The server process clones the current block in the buffer cache and applies B\'s before image to the clone. The clone shows SAL = 5000, exactly as at SCN 1000. The current block and the data file still say 9000.',
        whyItMatters: 'Same mechanism as in the read consistency scenario: the undo was kept long enough, so the query succeeds.',
        views: ['V$SESSTAT: CR blocks created', 'data blocks consistent reads - undo records applied'],
        highlight: ['undoBlock', 'crClone', 'bufferCache'],
        packetPath: ['undoBlock', 'crClone'],
        packetLabel: 'apply undo: SAL = 5000',
        packetShape: 'cube',
        packetColor: '#60a5fa',
        effects: { show: ['crClone'], undo: { clone: 'applied' } },
        cameraTarget: UCAM.cloneClose,
      },
      {
        id: 'so-result-ok',
        condition: 'undoSurvives',
        branchLabel: 'Undo survived',
        title: 'Session A finishes: consistent result as of SCN 1000',
        explanation:
          'Session A finishes its query using 5000 for employee 7839. The undo was kept long enough. Now try a smaller undo tablespace, more transactions or a longer query in the Undo Lab and replay.',
        whyItMatters: 'Rule of thumb: committed undo must survive at least as long as your longest query (V$UNDOSTAT.MAXQUERYLEN).',
        views: ['V$UNDOSTAT.MAXQUERYLEN', 'V$UNDOSTAT.TUNED_UNDORETENTION'],
        summary: 'read-consistency',
        highlight: ['crClone', 'serverA', 'sessionA'],
        packetPath: ['crClone', 'serverA', 'sessionA'],
        packetLabel: 'SAL = 5000 ✓',
        packetColor: '#93c5fd',
        effects: { undo: { aSees: '5000', aProgress: 1, warning: false, itl: 'committed' } },
        cameraTarget: UCAM.sessions,
      },
    ],
  },
  // ═══════════════════════════ LOCKS & DEADLOCKS MODULE ═══════════════════════════
  {
    id: 'row-locks',
    module: 'locks',
    title: 'Row locks basics (TX, TM, ITL)',
    summary:
      'Session A and Session B update two different EMP rows at the same time, and Session C reads the table. See where Oracle keeps row locks (in the block: lock byte + ITL slot), the TM table lock, and why readers are never blocked.',
    sqlExample: 'A: UPDATE emp SET sal = 6000 WHERE empno = 7839;\nB: UPDATE emp SET sal = 3500 WHERE empno = 7902;\nC: SELECT * FROM emp;',
    steps: [
      {
        id: 'lk-a-update',
        title: 'Session A updates 7839: TX row lock + TM table lock',
        explanation:
          'Session A changes the row for 7839. Oracle takes a TM lock on EMP in row-exclusive (SX) mode, so nobody can drop or alter the table meanwhile, and locks just this row: the row\'s lock byte points to an ITL slot in the block header that names A\'s transaction (TX).',
        notes: [
          'As in the UPDATE scenario, the before image (5000) goes to undo and redo is written for both changes.',
          'There is no central list of row locks: the lock lives in the block, next to the data.',
        ],
        whyItMatters:
          'Because row locks cost nothing extra in memory, Oracle never needs to "escalate" many row locks into a table lock. Locking 1 row or 1 million rows blocks only those rows.',
        views: ['V$LOCK (TX lmode 6, TM lmode 3)', 'V$TRANSACTION', 'V$SESSION'],
        highlight: ['sessionA', 'serverA', 'tableShelf', 'row7839'],
        packetPath: ['sessionA', 'serverA', 'row7839'],
        packetLabel: 'UPDATE 7839: TX + TM',
        packetColor: '#60a5fa',
        lockActions: [{ type: 'update', s: 'A', row: '7839', value: 6000 }],
        cameraTarget: LCAM.shelfWide,
      },
      {
        id: 'lk-b-update',
        title: 'Session B updates 7902: different row, no conflict',
        explanation:
          'Session B changes 7902 at the same time. It is a different row, so there is no conflict: B gets its own ITL slot and its own row lock (red padlock), and also a TM lock in SX mode, which is compatible with A\'s. Row-level locking: both work at the same time.',
        whyItMatters: 'Two transactions only collide when they want the SAME row. Good application design keeps hot rows (counters, status rows) to a minimum.',
        views: ['V$LOCK', 'V$SESSION (both INACTIVE, no waits)'],
        highlight: ['sessionB', 'serverB', 'tableShelf', 'row7902'],
        packetPath: ['sessionB', 'serverB', 'row7902'],
        packetLabel: 'UPDATE 7902: own row lock',
        packetColor: '#f87171',
        lockActions: [{ type: 'update', s: 'B', row: '7902', value: 3500 }],
        cameraTarget: LCAM.shelfWide,
      },
      {
        id: 'lk-c-select',
        title: 'Session C reads the table: readers are never blocked',
        explanation:
          'Session C runs SELECT * FROM emp. A plain SELECT takes no row locks and never waits. For 7839 and 7902, which have uncommitted changes, C gets the committed values (5000 and 3000) from consistent-read copies built with undo, as in the read consistency module.',
        notes: ['Only SELECT … FOR UPDATE locks rows.'],
        whyItMatters: 'Reports and OLTP can run together: a long report never holds up the application, and the application never holds up the report.',
        views: ['V$SESSION (C: no wait event)', 'V$SESSTAT: consistent gets'],
        highlight: ['sessionC', 'serverC', 'tableShelf', 'row7839', 'row7902'],
        packetPath: ['sessionC', 'serverC', 'tableShelf'],
        packetLabel: 'SELECT: no locks',
        packetColor: '#4ade80',
        lockActions: [{ type: 'select', s: 'C' }],
        cameraTarget: LCAM.shelfWide,
      },
      {
        id: 'lk-commit',
        title: 'A and B commit: padlocks open, ITL slots and TM locks released',
        explanation:
          'Both sessions commit. Their row locks and TM locks are released, the padlocks open and the ITL slots are freed. Locks are released only by COMMIT or ROLLBACK, never because time passed.',
        notes: ['Oracle never escalates row locks to a table lock, however many rows a transaction locks.'],
        whyItMatters: 'A session that changed rows and then went to lunch without committing keeps those rows locked for hours. That is the classic cause of "the application hangs".',
        views: ['V$LOCK (no TX / TM rows)', 'V$TRANSACTION (empty)'],
        highlight: ['sessionA', 'sessionB', 'tableShelf', 'row7839', 'row7902'],
        packetPath: ['serverA', 'row7839', 'row7902', 'serverB'],
        packetLabel: 'COMMIT: locks released',
        packetColor: '#fde047',
        lockActions: [
          { type: 'commit', s: 'A' },
          { type: 'commit', s: 'B' },
        ],
        cameraTarget: LCAM.shelfWide,
      },
    ],
  },
  {
    id: 'blocking',
    module: 'locks',
    title: 'Blocking & waiting (enq: TX - row lock contention)',
    summary:
      'Session A updates 7839 and does not commit. Sessions B and C try to update the same row and queue up behind it. Find the blocker like a DBA, then choose how A releases the lock: commit, rollback, or the DBA kills the session.',
    sqlExample: 'A: UPDATE emp SET sal = 6000 WHERE empno = 7839;   -- no commit\nB: UPDATE emp SET sal = 7000 WHERE empno = 7839;\nC: UPDATE emp SET sal = 8000 WHERE empno = 7839;',
    steps: [
      {
        id: 'bl-a',
        title: 'Session A updates 7839 and does not commit',
        explanation: 'Session A locks row 7839 (blue padlock) and holds the TM lock on EMP. Then the user goes for coffee without committing.',
        whyItMatters: 'Every blocking problem starts like this: an open transaction that holds row locks.',
        views: ['V$TRANSACTION', 'V$LOCK'],
        highlight: ['sessionA', 'serverA', 'row7839'],
        packetPath: ['sessionA', 'serverA', 'row7839'],
        packetLabel: 'UPDATE 7839 (no commit)',
        packetColor: '#60a5fa',
        lockActions: [{ type: 'update', s: 'A', row: '7839', value: 6000 }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'bl-b',
        title: 'Session B wants the same row: it waits',
        explanation:
          'Session B updates 7839 too. Its server process finds the row locked by A\'s transaction (lock byte → ITL → active TX), so it joins the wait queue and sleeps on the wait event "enq: TX - row lock contention". In V$SESSION, B shows BLOCKING_SESSION = A (SID 101).',
        whyItMatters: 'Waiting is not an error: B will wait for as long as A holds the lock, by default forever. Users just see a hanging screen.',
        views: ['V$SESSION (EVENT, BLOCKING_SESSION, SECONDS_IN_WAIT)', 'V$LOCK (REQUEST = 6)'],
        waitEvent: 'enq: TX - row lock contention',
        highlight: ['sessionB', 'serverB', 'row7839'],
        packetPath: ['sessionB', 'serverB', 'row7839'],
        packetLabel: 'UPDATE 7839 → blocked',
        packetColor: '#f87171',
        lockActions: [
          { type: 'update', s: 'B', row: '7839', value: 7000 },
          { type: 'tick', seconds: 2 },
        ],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'bl-c',
        title: 'Session C queues behind B',
        explanation: 'Session C also updates 7839. It joins the queue behind B. Both wait for A\'s transaction; whoever queued first gets the row first.',
        whyItMatters: 'One forgotten transaction can stall a whole application: every session that touches that row piles up behind it.',
        views: ['V$SESSION', 'DBA_WAITERS'],
        waitEvent: 'enq: TX - row lock contention',
        highlight: ['sessionC', 'serverC', 'row7839'],
        packetPath: ['sessionC', 'serverC', 'row7839'],
        packetLabel: 'UPDATE 7839 → queued',
        packetColor: '#4ade80',
        lockActions: [
          { type: 'update', s: 'C', row: '7839', value: 8000 },
          { type: 'tick', seconds: 2 },
        ],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'bl-chain',
        title: 'Find the blocker: the chain A → B, C',
        explanation:
          'As a DBA you look for sessions whose BLOCKING_SESSION is set. Here both B and C report A (SID 101) as their blocker. A itself is INACTIVE ("SQL*Net message from client"): it is idle, but its open transaction holds the lock.',
        whyItMatters: 'The blocker is usually idle, not busy. Tools that only show "active" sessions miss it; BLOCKING_SESSION finds it.',
        views: ['V$SESSION.BLOCKING_SESSION', 'DBA_BLOCKERS', 'DBA_WAITERS', 'V$LOCK (BLOCK = 1)'],
        waitEvent: 'enq: TX - row lock contention',
        summary: 'blocking-chain',
        highlight: ['sessionA', 'sessionB', 'sessionC', 'row7839'],
        packetPath: [],
        packetLabel: '',
        lockActions: [{ type: 'tick', seconds: 4 }],
        cameraTarget: LCAM.sessionsWide,
      },
      {
        id: 'bl-a-commit',
        condition: 'releaseCommit',
        branchLabel: 'A commits',
        title: 'Session A commits: B gets the row, C keeps waiting',
        explanation:
          'A commits. Its lock is released, and the first waiter, B, gets the row: B\'s UPDATE finally runs (red padlock) and its screen comes back. C now waits for B.',
        whyItMatters: 'The lock passes to the next waiter, not to everyone: queues drain one transaction at a time.',
        views: ['V$SESSION (C: BLOCKING_SESSION = 102)'],
        highlight: ['sessionA', 'sessionB', 'row7839'],
        packetPath: ['sessionA', 'serverA', 'row7839'],
        packetLabel: 'COMMIT',
        packetColor: '#fde047',
        lockActions: [{ type: 'commit', s: 'A' }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'bl-a-rollback',
        condition: 'releaseRollback',
        branchLabel: 'A rolls back',
        title: 'Session A rolls back: same release, old value restored',
        explanation:
          'A rolls back. Its change is undone (7839 back to 5000) and the lock is released exactly as with COMMIT: B gets the row and its UPDATE runs. C now waits for B.',
        whyItMatters: 'COMMIT and ROLLBACK both end the transaction, and both release its locks.',
        views: ['V$SESSION (C: BLOCKING_SESSION = 102)'],
        highlight: ['sessionA', 'sessionB', 'row7839'],
        packetPath: ['sessionA', 'serverA', 'row7839'],
        packetLabel: 'ROLLBACK',
        packetColor: '#fde047',
        lockActions: [{ type: 'rollback', s: 'A' }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'bl-a-kill',
        condition: 'releaseKill',
        branchLabel: 'DBA kills A',
        title: 'The DBA kills Session A: its transaction is rolled back',
        explanation:
          'The DBA runs ALTER SYSTEM KILL SESSION \'101,serial#\'. Oracle rolls back A\'s transaction (7839 back to 5000) and only then releases the lock. B gets the row; C waits for B. A\'s next call gets ORA-00028: your session has been killed.',
        notes: ['A big transaction takes a while to roll back; until then the session shows as KILLED and still holds its locks.'],
        whyItMatters: 'Killing the blocker is a last resort: the user loses their work. Try to contact them first.',
        views: ['V$SESSION (STATUS = KILLED)', 'ALTER SYSTEM KILL SESSION'],
        highlight: ['sessionA', 'sessionB', 'row7839'],
        packetPath: ['sessionA', 'row7839'],
        packetLabel: 'KILL SESSION → rollback',
        packetColor: '#f97316',
        lockActions: [{ type: 'kill', s: 'A' }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'bl-b-commit',
        title: 'Session B commits: C proceeds',
        explanation: 'B commits and releases the row. C was next in the queue, so its UPDATE runs now (green padlock).',
        whyItMatters: 'Short transactions keep queues short. Commit as soon as the business transaction is complete.',
        views: ['V$SESSION (no waits left)'],
        highlight: ['sessionB', 'sessionC', 'row7839'],
        packetPath: ['sessionB', 'serverB', 'row7839'],
        packetLabel: 'COMMIT',
        packetColor: '#fde047',
        lockActions: [{ type: 'commit', s: 'B' }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'bl-c-commit',
        title: 'Session C commits: no locks left',
        explanation: 'C commits. The row is free, no ITL slot is in use and nobody waits. The queue is gone.',
        whyItMatters: 'After a blocking incident, check V$SESSION again: an empty BLOCKING_SESSION column means the pile-up is over.',
        views: ['V$LOCK', 'V$SESSION'],
        highlight: ['sessionC', 'row7839'],
        packetPath: ['sessionC', 'serverC', 'row7839'],
        packetLabel: 'COMMIT',
        packetColor: '#fde047',
        lockActions: [{ type: 'commit', s: 'C' }],
        cameraTarget: LCAM.shelfWide,
      },
    ],
  },
  {
    id: 'deadlock',
    module: 'locks',
    title: 'Deadlock (ORA-00060)',
    summary:
      'Session A locks 7839, Session B locks 7902, then each one asks for the other\'s row. Watch the wait-for graph close into a cycle, Oracle detect it, and roll back ONE statement of ONE session with ORA-00060.',
    sqlExample: 'A: UPDATE emp … WHERE empno = 7839;  then  … WHERE empno = 7902;\nB: UPDATE emp … WHERE empno = 7902;  then  … WHERE empno = 7839;',
    steps: [
      {
        id: 'dl-a',
        title: 'Session A locks 7839',
        explanation: 'Session A updates 7839 and holds its row lock (blue padlock).',
        whyItMatters: 'Nothing wrong yet: deadlocks only appear when two transactions lock rows in opposite order.',
        views: ['V$LOCK'],
        highlight: ['sessionA', 'serverA', 'row7839'],
        packetPath: ['sessionA', 'serverA', 'row7839'],
        packetLabel: 'UPDATE 7839',
        packetColor: '#60a5fa',
        lockActions: [{ type: 'update', s: 'A', row: '7839', value: 6000 }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'dl-b',
        title: 'Session B locks 7902',
        explanation: 'Session B updates 7902 and holds its row lock (red padlock). Different rows: no conflict so far.',
        whyItMatters: 'Each session is fine on its own. The danger is the order of the NEXT statements.',
        views: ['V$LOCK'],
        highlight: ['sessionB', 'serverB', 'row7902'],
        packetPath: ['sessionB', 'serverB', 'row7902'],
        packetLabel: 'UPDATE 7902',
        packetColor: '#f87171',
        lockActions: [{ type: 'update', s: 'B', row: '7902', value: 3500 }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'dl-a-wait',
        title: 'Session A wants 7902: it waits for B',
        explanation: 'Now A updates 7902, which B holds. A waits for B: an arrow A → B appears in the wait-for graph.',
        whyItMatters: 'A normal wait so far. It would end as soon as B commits.',
        views: ['V$SESSION (A: BLOCKING_SESSION = 102)'],
        waitEvent: 'enq: TX - row lock contention',
        highlight: ['sessionA', 'serverA', 'row7902'],
        packetPath: ['sessionA', 'serverA', 'row7902'],
        packetLabel: 'UPDATE 7902 → waits for B',
        packetColor: '#60a5fa',
        lockActions: [
          { type: 'update', s: 'A', row: '7902', value: 3100 },
          { type: 'tick', seconds: 1 },
        ],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'dl-b-wait',
        title: 'Session B wants 7839: the cycle closes',
        explanation:
          'B now updates 7839, which A holds. B waits for A, and A waits for B: a cycle (A → B → A). Neither can ever continue on its own. This is a deadlock.',
        whyItMatters: 'Without detection, both sessions would wait forever.',
        views: ['V$SESSION (both waiting, each blocking the other)'],
        waitEvent: 'enq: TX - row lock contention',
        highlight: ['sessionA', 'sessionB', 'row7839', 'row7902'],
        packetPath: ['sessionB', 'serverB', 'row7839'],
        packetLabel: 'UPDATE 7839 → waits for A',
        packetColor: '#f87171',
        lockActions: [{ type: 'update', s: 'B', row: '7839', value: 5100 }],
        cameraTarget: LCAM.shelfWide,
      },
      {
        id: 'dl-detect',
        title: 'Oracle detects the cycle (about 3 seconds)',
        explanation:
          'Every waiting session checks the wait-for graph after about 3 seconds of waiting. A has waited longest, so its check comes first and finds the cycle.',
        whyItMatters: 'Deadlock detection is automatic and fast. You never need to intervene to "break" a deadlock; you need to fix the code that causes it.',
        views: ['V$SESSION.SECONDS_IN_WAIT'],
        waitEvent: 'enq: TX - row lock contention',
        highlight: ['sessionA', 'sessionB', 'row7839', 'row7902'],
        packetPath: [],
        packetLabel: '',
        lockActions: [{ type: 'tick', seconds: 1.9 }],
        cameraTarget: LCAM.shelfWide,
      },
      {
        id: 'dl-ora60',
        title: 'ORA-00060: only A\'s current statement is rolled back',
        explanation:
          'Oracle raises ORA-00060 "deadlock detected while waiting for resource" in Session A and rolls back only A\'s current statement (the UPDATE of 7902). A\'s transaction is still open and A still holds 7839. The session is not killed. Oracle writes a trace file and an alert log entry.',
        notes: ['B is still waiting: for A\'s lock on 7839.'],
        whyItMatters:
          'The application must handle ORA-00060: it should ROLLBACK (or COMMIT) and maybe retry. If it just carries on, the other session keeps waiting.',
        views: ['alert log: "ORA-00060: Deadlock detected. See trace file"', 'trace file (deadlock graph)', 'V$SESSION'],
        highlight: ['sessionA', 'serverA', 'row7839'],
        packetPath: ['row7902', 'serverA', 'sessionA'],
        packetLabel: 'ORA-00060',
        packetColor: '#ef4444',
        lockActions: [{ type: 'tick', seconds: 0.2 }],
        cameraTarget: LCAM.sessionsWide,
      },
      {
        id: 'dl-rollback',
        title: 'Session A rolls back: B proceeds',
        explanation: 'A handles the error with ROLLBACK. Its remaining lock on 7839 is released, so B\'s waiting UPDATE of 7839 finally runs.',
        whyItMatters: 'Only the end of A\'s transaction frees B. Statement rollback alone did not.',
        views: ['V$LOCK', 'V$SESSION'],
        highlight: ['sessionA', 'sessionB', 'row7839'],
        packetPath: ['sessionA', 'serverA', 'row7839'],
        packetLabel: 'ROLLBACK',
        packetColor: '#fde047',
        lockActions: [{ type: 'rollback', s: 'A' }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'dl-summary',
        title: 'How to avoid deadlocks',
        explanation: 'B commits and everything is clean again. Deadlocks are application design problems, and they are avoidable.',
        whyItMatters: 'A trace file with a "Deadlock graph" in the alert log tells you which SQL statements and rows were involved.',
        views: ['alert log', 'trace files (deadlock graph)'],
        summary: 'deadlock-avoid',
        highlight: ['sessionA', 'sessionB', 'tableShelf'],
        packetPath: [],
        packetLabel: '',
        lockActions: [{ type: 'commit', s: 'B' }],
        cameraTarget: LCAM.sessionsWide,
      },
    ],
  },
  {
    id: 'nowait',
    module: 'locks',
    title: 'NOWAIT & WAIT n (ORA-00054, ORA-30006)',
    summary: 'Session A holds 7839. Session B uses SELECT … FOR UPDATE NOWAIT and WAIT 5 so it does not hang forever.',
    sqlExample: 'B: SELECT * FROM emp WHERE empno = 7839 FOR UPDATE NOWAIT;\nB: SELECT * FROM emp WHERE empno = 7839 FOR UPDATE WAIT 5;',
    steps: [
      {
        id: 'nw-a',
        title: 'Session A holds 7839',
        explanation: 'Session A updates 7839 and does not commit.',
        whyItMatters: 'Same starting point as the blocking scenario.',
        views: ['V$LOCK'],
        highlight: ['sessionA', 'serverA', 'row7839'],
        packetPath: ['sessionA', 'serverA', 'row7839'],
        packetLabel: 'UPDATE 7839',
        packetColor: '#60a5fa',
        lockActions: [{ type: 'update', s: 'A', row: '7839', value: 6000 }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'nw-nowait',
        title: 'B: FOR UPDATE NOWAIT fails at once with ORA-00054',
        explanation:
          'B runs SELECT … FOR UPDATE NOWAIT. The row is locked, so instead of queuing Oracle returns ORA-00054 "resource busy and acquire with NOWAIT specified" immediately. B does not wait and holds nothing.',
        whyItMatters: 'Interactive applications use NOWAIT to tell the user "this record is being edited by someone else" instead of freezing.',
        views: ['V$SESSION (B: no wait)'],
        highlight: ['sessionB', 'serverB', 'row7839'],
        packetPath: ['sessionB', 'serverB', 'row7839'],
        packetLabel: 'FOR UPDATE NOWAIT',
        packetColor: '#f87171',
        lockActions: [{ type: 'selectForUpdate', s: 'B', row: '7839', wait: 'nowait' }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'nw-wait5',
        title: 'B: FOR UPDATE WAIT 5 waits with a countdown',
        explanation: 'B tries again with WAIT 5. Now it queues like a normal waiter, but only for up to 5 seconds. The countdown shows how long it has left.',
        whyItMatters: 'WAIT n is a middle ground: short contention resolves itself, long contention fails fast.',
        views: ['V$SESSION (EVENT, SECONDS_IN_WAIT)'],
        waitEvent: 'enq: TX - row lock contention',
        highlight: ['sessionB', 'serverB', 'row7839'],
        packetPath: ['sessionB', 'serverB', 'row7839'],
        packetLabel: 'FOR UPDATE WAIT 5',
        packetColor: '#f87171',
        lockActions: [
          { type: 'selectForUpdate', s: 'B', row: '7839', wait: 5 },
          { type: 'tick', seconds: 2 },
        ],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'nw-timeout',
        title: 'A did not commit: B gets ORA-30006',
        explanation: 'Five seconds pass and A still holds the row. B\'s statement gives up with ORA-30006 "resource busy; acquire with WAIT timeout expired" and leaves the queue.',
        whyItMatters: 'Catch ORA-00054 and ORA-30006 in the application and show a friendly message or retry later.',
        views: ['V$SESSION'],
        highlight: ['sessionB', 'row7839'],
        packetPath: ['row7839', 'serverB', 'sessionB'],
        packetLabel: 'ORA-30006',
        packetColor: '#ef4444',
        lockActions: [{ type: 'tick', seconds: 3 }],
        cameraTarget: LCAM.shelf,
      },
      {
        id: 'nw-summary',
        title: 'Summary: choosing how long to wait',
        explanation: 'A commits and releases the row. Default DML waits forever, NOWAIT never waits, WAIT n waits up to n seconds.',
        whyItMatters: 'Pick the behaviour per use case: batch jobs can wait, interactive screens should not hang.',
        views: ['V$LOCK'],
        summary: 'nowait',
        highlight: ['sessionA', 'sessionB', 'row7839'],
        packetPath: [],
        packetLabel: '',
        lockActions: [{ type: 'commit', s: 'A' }],
        cameraTarget: LCAM.shelfWide,
      },
    ],
  },
  {
    id: 'lock-lab',
    module: 'locks',
    lockSandbox: true,
    title: 'Lock Lab (sandbox)',
    summary:
      'Free play: drive Sessions A, B and C yourself. Update rows, read, SELECT … FOR UPDATE with NOWAIT or WAIT n, commit, roll back or kill a session. Build your own blocking chains and deadlocks and watch the monitor.',
    sqlExample: '-- use the A / B / C consoles below',
    steps: [],
  },
  // ── Troubleshooting replays ("What really happened"), not listed in Learn ──
  {
    id: 'unindexed-fk',
    module: 'locks',
    hidden: true,
    show: ['otherSessions'],
    hide: ['tableShelf', 'row7369', 'row7499', 'row7839', 'row7902'],
    title: 'Unindexed foreign key: deleting a parent row locks the child table',
    summary:
      'CUSTOMERS is the parent table, ORDERS the child (ORDERS.CUSTOMER_ID references CUSTOMERS). There is no index on ORDERS.CUSTOMER_ID. Watch what a single DELETE of a customer does to everyone inserting orders.',
    sqlExample: 'B: INSERT INTO orders (…, customer_id) VALUES (…, 77);   -- not committed yet\nA: DELETE FROM customers WHERE customer_id = 1042;\nC: INSERT INTO orders (…, customer_id) VALUES (…, 310);',
    steps: [
      {
        id: 'fk-b',
        title: 'Session B inserts an order and has not committed yet',
        explanation:
          'B inserts a row into ORDERS. Like any DML it takes a TX lock on its new row and a TM lock on ORDERS in row-exclusive mode (SX, mode 3). The customer is still on the payment page, so the transaction stays open.',
        whyItMatters: 'Open transactions on the child table are normal on a busy order system. By themselves they block nobody.',
        views: ['V$LOCK (TYPE = TM, LMODE = 3)'],
        highlight: ['sessionB', 'serverB', 'bufferCache'],
        packetPath: ['sessionB', 'serverB', 'bufferCache'],
        packetLabel: 'INSERT INTO orders (no commit)',
        packetColor: '#f87171',
        cameraTarget: LCAM.sessionsWide,
      },
      {
        id: 'fk-a',
        title: 'Session A deletes customer 1042: it needs a share lock on all of ORDERS',
        explanation:
          'Before the parent row can go, Oracle must be sure no ORDERS row still points to customer 1042. With no index on ORDERS.CUSTOMER_ID it cannot check just the matching entries, so it protects the check with a share (S, mode 4) TM lock on the whole ORDERS table. Share mode is not compatible with B’s row-exclusive lock, so A waits on "enq: TM - contention".',
        notes: ['V$LOCK: A has REQUEST = 4 on the TM lock whose ID1 is the object id of ORDERS.'],
        whyItMatters: 'The DELETE touches one customer, yet it needs a table-level lock on another table. That is why the symptom looks so out of proportion.',
        views: ['V$SESSION (EVENT = enq: TM - contention)', 'V$LOCK (TYPE = TM, REQUEST = 4)'],
        waitEvent: 'enq: TM - contention',
        highlight: ['sessionA', 'serverA', 'bufferCache'],
        packetPath: ['sessionA', 'serverA', 'bufferCache'],
        packetLabel: 'TM share lock on ORDERS → wait',
        packetColor: '#60a5fa',
        effects: { alert: ['sessionA'] },
        cameraTarget: LCAM.sessionsWide,
      },
      {
        id: 'fk-c',
        title: 'Session C inserts an order: it queues behind A',
        explanation:
          'C only needs row-exclusive mode on ORDERS, which is compatible with B’s lock. But A’s share request is already waiting, and enqueue requests are granted in order. C joins the queue behind A and also waits on "enq: TM - contention".',
        whyItMatters: 'One waiting DELETE now stops every new order. The order screen "hangs" for everyone.',
        views: ['V$SESSION (BLOCKING_SESSION)', 'V$LOCK (REQUEST = 3)'],
        waitEvent: 'enq: TM - contention',
        highlight: ['sessionC', 'serverC', 'bufferCache'],
        packetPath: ['sessionC', 'serverC', 'bufferCache'],
        packetLabel: 'INSERT INTO orders → queued',
        packetColor: '#4ade80',
        effects: { alert: ['sessionC'] },
        cameraTarget: LCAM.sessionsWide,
      },
      {
        id: 'fk-pile',
        title: 'More and more order sessions pile up',
        explanation: 'Every new order joins the same queue. The waits grow until B commits and A’s DELETE gets its lock and finishes, or someone cancels the DELETE.',
        whyItMatters: 'This is how a harmless admin action can freeze an application during business hours.',
        views: ['V$SESSION', 'DBA_WAITERS'],
        waitEvent: 'enq: TM - contention',
        highlight: ['otherSessions', 'sessionC', 'sessionA'],
        packetPath: [],
        packetLabel: '',
        effects: { alert: ['otherSessions'] },
        cameraTarget: LCAM.sessionsWide,
      },
      {
        id: 'fk-find',
        title: 'The DBA finds the unindexed foreign key',
        explanation:
          'DBA_CONSTRAINTS shows FK_ORDERS_CUSTOMER on ORDERS(CUSTOMER_ID) referencing CUSTOMERS. DBA_IND_COLUMNS shows that no index on ORDERS starts with CUSTOMER_ID.',
        whyItMatters: 'Checking foreign keys for a supporting index is a standard part of a schema review.',
        views: ['DBA_CONSTRAINTS', 'DBA_CONS_COLUMNS', 'DBA_IND_COLUMNS'],
        highlight: ['dataFiles'],
        packetPath: [],
        packetLabel: '',
        cameraTarget: CAM.overview,
      },
      {
        id: 'fk-fix',
        title: 'Fix: index the foreign key column',
        explanation:
          'Clear the queue (B finishes its order, or the DELETE is cancelled), then CREATE INDEX orders_customer_ix ON orders(customer_id) ONLINE. From then on, deleting a customer just looks up 1042 in the index; no share lock on the whole ORDERS table is needed and inserts keep flowing.',
        whyItMatters: 'Index foreign keys whenever parent rows are deleted or parent keys are updated.',
        views: ['CREATE INDEX … ONLINE'],
        highlight: ['sessionA', 'sessionB', 'sessionC', 'otherSessions'],
        packetPath: [],
        packetLabel: '',
        effects: { clearAlert: ['sessionA', 'sessionC', 'otherSessions'] },
        cameraTarget: LCAM.sessionsWide,
      },
    ],
  },
  {
    id: 'commit-per-row',
    hidden: true,
    title: 'Commit after every row: the cost of log file sync',
    summary: 'The new stock screen saves 300 order lines and commits after each one. Watch how every COMMIT waits for LGWR to write redo to slow disks.',
    sqlExample: "FOR each of 300 lines LOOP\n  INSERT INTO stock_moves …;\n  COMMIT;\nEND LOOP;",
    initialState: { block: 'present', scn: 8_410_220_000, currentRedoGroup: 1, logSequence: 8811 },
    steps: [
      {
        id: 'cp-save',
        title: 'The user presses Save: 300 order lines',
        explanation: 'The application sends the lines one by one to its server process.',
        whyItMatters: 'How an application groups its work into transactions matters as much as the SQL itself.',
        highlight: ['userProcess', 'serverProcess'],
        packetPath: ['userProcess', 'serverProcess'],
        packetLabel: 'Save: 300 lines',
        cameraTarget: CAM.client,
      },
      {
        id: 'cp-insert',
        title: 'Line 1: the INSERT changes a block and writes redo to the log buffer',
        explanation: 'The change is made in the buffer cache and its redo goes into the redo log buffer. This part is fast: memory only.',
        whyItMatters: 'DML itself is cheap here. The cost comes at COMMIT.',
        highlight: ['serverProcess', 'bufferCache', 'redoBuffer'],
        packetPath: ['serverProcess', 'redoBuffer'],
        packetLabel: 'INSERT line 1 (redo)',
        effects: { block: 'dirty' },
        targetBlock: true,
        cameraTarget: CAM.redoBuffer,
      },
      {
        id: 'cp-commit',
        title: 'COMMIT: the session waits for LGWR ("log file sync")',
        explanation:
          'A COMMIT is durable only once its redo is on disk. The session posts LGWR and waits on "log file sync" until LGWR has written the redo to the online redo log.',
        whyItMatters: 'Every commit costs at least one synchronous disk write by LGWR.',
        views: ['V$SYSTEM_EVENT (log file sync)'],
        waitEvent: 'log file sync',
        highlight: ['serverProcess', 'redoBuffer', 'lgwr', 'redo1'],
        packetPath: ['redoBuffer', 'lgwr', 'redo1'],
        packetLabel: 'log file sync ≈ 8 ms',
        packetColor: '#fde047',
        cameraTarget: CAM.lgwrFlush,
      },
      {
        id: 'cp-slow',
        title: 'LGWR writes to slow, shared RAID-5 disks',
        explanation: 'Each "log file parallel write" takes about 7.4 ms on this storage, where fast redo storage needs well under 1 ms. The commit cannot finish faster than this write.',
        whyItMatters: 'Redo log latency is directly visible to every user who commits.',
        views: ['V$SYSTEM_EVENT (log file parallel write)', 'V$LOGFILE'],
        waitEvent: 'log file parallel write',
        highlight: ['lgwr', 'redo1', 'redo2', 'redo3'],
        packetPath: ['lgwr', 'redo1'],
        packetLabel: '7.4 ms per write',
        packetColor: '#fca5a5',
        effects: { alert: ['redo1'] },
        cameraTarget: CAM.redoFiles,
      },
      {
        id: 'cp-repeat',
        title: '…and again for each of the 300 lines',
        explanation: '300 lines × (INSERT + COMMIT) = 300 log file sync waits of ≈ 8 ms: about 2.4 seconds per save, and about 412 commits per second across the warehouse.',
        whyItMatters: 'Many small commits multiply a small latency into a delay users can feel.',
        views: ['V$SYSMETRIC (User Commits Per Sec)'],
        waitEvent: 'log file sync',
        highlight: ['serverProcess', 'redoBuffer', 'lgwr', 'redo1'],
        packetPath: ['serverProcess', 'redoBuffer', 'lgwr', 'redo1'],
        packetLabel: '× 300 ≈ 2.4 s',
        packetColor: '#fde047',
        cameraTarget: CAM.commitReturn,
      },
      {
        id: 'cp-fix',
        title: 'Fix: one commit per save, and faster redo storage',
        explanation:
          'Commit once per business transaction: all 300 lines, then one COMMIT, so one log file sync instead of 300. Long term, put the online redo logs on fast, dedicated storage. The 89% buffer cache hit ratio was never the problem.',
        whyItMatters: 'Commit when the business transaction is complete, not after every statement.',
        highlight: ['serverProcess', 'lgwr', 'redo1'],
        packetPath: ['serverProcess', 'redoBuffer', 'lgwr', 'redo1'],
        packetLabel: '1 COMMIT per save',
        packetColor: '#86efac',
        effects: { clearAlert: ['redo1'] },
        cameraTarget: CAM.commitReturn,
      },
    ],
  },
  {
    id: 'archiver-stuck',
    hidden: true,
    title: 'Archiver stuck: the recovery area is full',
    summary:
      'ARCHIVELOG mode, three online redo groups, and a Fast Recovery Area that nobody has cleaned up for five days. Watch how a full archive destination stops every change in the database.',
    sqlExample: 'SELECT group#, sequence#, status, archived FROM v$log;',
    initialState: { block: 'present', scn: 9_120_004_400, currentRedoGroup: 1, logSequence: 1201 },
    steps: [
      {
        id: 'as-fill',
        title: 'Archived logs pile up in the Fast Recovery Area',
        explanation:
          'ARCn copies each filled redo group to the FRA. Normally an RMAN job backs up the archived logs and deletes them. That job stopped 5 days ago, so the FRA keeps growing towards DB_RECOVERY_FILE_DEST_SIZE (200 GB).',
        whyItMatters: 'Archived logs are only removed by RMAN (or by FRA space management once they are backed up). Nothing cleans them by magic.',
        views: ['V$RECOVERY_FILE_DEST', 'V$RECOVERY_AREA_USAGE'],
        highlight: ['redo1', 'arcn', 'archivedLogs'],
        packetPath: ['redo1', 'arcn', 'archivedLogs'],
        packetLabel: 'archive seq 1200',
        packetColor: '#bbf7d0',
        cameraTarget: CAM.archive,
      },
      {
        id: 'as-full',
        title: 'The recovery area reaches 100%',
        explanation: 'The alert log warns: "ORA-19815: WARNING: db_recovery_file_dest_size of 214748364800 bytes is 100.00% used, and has 0 remaining bytes available."',
        whyItMatters: 'This warning arrives before the outage. Monitoring it gives you time to act.',
        views: ['Alert log (ORA-19815)'],
        highlight: ['archivedLogs'],
        packetPath: [],
        packetLabel: '',
        effects: { alert: ['archivedLogs'] },
        cameraTarget: CAM.archive,
      },
      {
        id: 'as-fail',
        title: 'ARCn cannot archive group 1',
        explanation:
          'Group 1 (sequence 1201) fills and LGWR switches to group 2. ARCn tries to archive group 1 and fails: "ORA-19809: limit exceeded for recovery files". It keeps retrying.',
        whyItMatters: 'ARCn does not give up, but it cannot make space by itself.',
        views: ['Alert log (ORA-19809, ORA-16038)', 'V$LOG (ARCHIVED = NO)'],
        highlight: ['redo1', 'arcn', 'archivedLogs'],
        packetPath: ['redo1', 'arcn', 'archivedLogs'],
        packetLabel: '✗ ORA-19809',
        packetColor: '#f87171',
        effects: { currentRedoGroup: 2, logSequence: 1202, alert: ['arcn'] },
        cameraTarget: CAM.archive,
      },
      {
        id: 'as-stuck',
        title: 'Groups 2 and 3 fill: LGWR cannot switch',
        explanation:
          'LGWR moves on to group 3, but when it fills, the next group (1) is still not archived. In ARCHIVELOG mode a group cannot be reused before it is archived: "Thread 1 cannot allocate new log … All online logs need archiving".',
        whyItMatters: 'From this moment no redo can be written, so no change can be made anywhere in the database.',
        views: ['V$LOG', 'Alert log'],
        highlight: ['lgwr', 'redo1', 'redo2', 'redo3'],
        packetPath: ['lgwr', 'redo3'],
        packetLabel: 'cannot allocate new log',
        packetColor: '#fca5a5',
        effects: { currentRedoGroup: 3, logSequence: 1203, alert: ['lgwr', 'redo1', 'redo2', 'redo3'] },
        cameraTarget: CAM.redoFiles,
      },
      {
        id: 'as-freeze',
        title: 'Every session that changes data freezes',
        explanation:
          'Any session that needs to write redo waits on "log file switch (archiving needed)". Queries that only read keep working, which is why logins and reports still seem fine.',
        whyItMatters: 'A full archive destination looks like a total hang of every application, without any error on screen.',
        views: ['V$SESSION (EVENT = log file switch (archiving needed))'],
        waitEvent: 'log file switch (archiving needed)',
        highlight: ['userProcess', 'serverProcess', 'redoBuffer'],
        packetPath: ['userProcess', 'serverProcess', 'redoBuffer'],
        packetLabel: 'INSERT … waits',
        packetColor: '#f87171',
        effects: { alert: ['userProcess', 'serverProcess'] },
        cameraTarget: CAM.client,
      },
      {
        id: 'as-fix',
        title: 'Fix: free space with RMAN, and ARCn catches up on its own',
        explanation:
          'RMAN> BACKUP ARCHIVELOG ALL DELETE INPUT; frees the FRA (or raise DB_RECOVERY_FILE_DEST_SIZE if the disk has room). ARCn archives groups 1, 2 and 3, LGWR switches, and the waiting sessions continue. No restart needed.',
        notes: ['Never delete archived logs with rm: RMAN would not know, and you may delete logs that have no backup.'],
        whyItMatters: 'Monitor FRA usage and keep the archived-log backup job healthy, so this never reaches 100%.',
        views: ['RMAN', 'V$RECOVERY_FILE_DEST'],
        highlight: ['redo1', 'arcn', 'archivedLogs', 'lgwr'],
        packetPath: ['redo1', 'arcn', 'archivedLogs'],
        packetLabel: 'archived seq 1201 ✓',
        packetColor: '#86efac',
        effects: { currentRedoGroup: 1, logSequence: 1204, clearAlert: ['archivedLogs', 'arcn', 'lgwr', 'redo1', 'redo2', 'redo3', 'userProcess', 'serverProcess'] },
        cameraTarget: CAM.archive,
      },
    ],
  },
]

scenarios.push(...planScenarios, ...dgScenarios, ...racScenarios)

export const scenarioById: Record<string, Scenario> = Object.fromEntries(scenarios.map((s) => [s.id, s]))

/** Scenarios listed in the Learn tab (sandboxes live in the Lab tab, replays in Troubleshoot). */
export const learnScenarios: Scenario[] = scenarios.filter((s) => !s.hidden && !s.lockSandbox && !s.planSandbox && s.module !== 'dataguard' && s.module !== 'rac')

/** Scenarios of the Data Guard tab's Learn sub-tab. */
export const dgLearnScenarios: Scenario[] = scenarios.filter((s) => s.module === 'dataguard' && !s.hidden && !s.dgSandbox)

/** Scenarios of the RAC tab's Learn sub-tab. */
export const racLearnScenarios: Scenario[] = scenarios.filter((s) => s.module === 'rac' && !s.hidden && !s.racSandbox)

/** Returns the steps that apply for the chosen simulation options (branch resolution). */
export function resolveSteps(scenario: Scenario, options: SimulationOptions, undoLab: UndoLabSettings = DEFAULT_UNDO_LAB): ScenarioStep[] {
  return scenario.steps.filter((step) => conditionMatches(step.condition, options, undoLab))
}

function conditionMatches(condition: ScenarioStep['condition'], options: SimulationOptions, undoLab: UndoLabSettings): boolean {
  switch (condition) {
    // Decided by the undo ring simulation, not hard-coded.
    case 'undoSurvives':
      return getUndoSimulation(undoLab).outcome === 'ok'
    case 'undoOverwritten':
      return getUndoSimulation(undoLab).outcome === 'ora-01555'
    case 'dgMaxPerformance':
      return options.dgMode === 'MaxPerformance'
    case 'dgMaxAvailability':
      return options.dgMode === 'MaxAvailability'
    case 'dgMaxProtection':
      return options.dgMode === 'MaxProtection'
    case 'releaseCommit':
      return options.lockRelease === 'commit'
    case 'releaseRollback':
      return options.lockRelease === 'rollback'
    case 'releaseKill':
      return options.lockRelease === 'kill'
    case 'cacheHit':
      return options.cacheHit
    case 'cacheMiss':
      return !options.cacheHit
    case 'softParse':
      return options.softParse
    case 'hardParse':
      return !options.softParse
    case 'archivelog':
      return options.archivelog
    case 'noarchivelog':
      return !options.archivelog
    case 'sharedServer':
      return options.sharedServer
    case 'dedicatedServer':
      return !options.sharedServer
    default:
      return true
  }
}

/** Which simulation switches matter for a scenario (only those are shown in the UI). */
export function optionsUsedBy(scenario: Scenario): (keyof SimulationOptions)[] {
  const used = new Set<keyof SimulationOptions>()
  for (const step of scenario.steps) {
    if (step.condition === 'cacheHit' || step.condition === 'cacheMiss') used.add('cacheHit')
    if (step.condition === 'softParse' || step.condition === 'hardParse') used.add('softParse')
    if (step.condition === 'archivelog' || step.condition === 'noarchivelog') used.add('archivelog')
    if (step.condition === 'sharedServer' || step.condition === 'dedicatedServer') used.add('sharedServer')
    if (step.condition?.startsWith('dg')) used.add('dgMode')
  }
  return [...used]
}

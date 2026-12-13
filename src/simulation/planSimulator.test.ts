import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PLAN, choosePlan, costs, crossoverSelectivity, fullScanWork, indexIgnoredReason, indexShape, indexWork,
  planFor, tableBlocks, JOIN_EXEC_ORDER, JOIN_PARENT, type PlanSettings,
} from './planSimulator'

const s = (o: Partial<PlanSettings>): PlanSettings => ({ ...DEFAULT_PLAN, ...o })

describe('index structure', () => {
  it('EMP_BIG (100,000 rows) has 1,250 blocks and an index of height 3', () => {
    expect(tableBlocks(100_000, 80)).toBe(1250)
    const sh = indexShape(100_000)
    expect(sh.leafBlocks).toBe(500)
    expect(sh.branchLevels).toEqual([5, 1])
    expect(sh.blevel).toBe(2)
    expect(sh.height).toBe(3)
  })
  it('height grows slowly with the table', () => {
    expect(indexShape(100).height).toBe(1)
    expect(indexShape(10_000).height).toBe(2)
    expect(indexShape(10_000_000).height).toBe(4)
  })
})

describe('one row lookup', () => {
  it('full scan reads every block below the HWM in multiblock reads', () => {
    const w = fullScanWork(DEFAULT_PLAN)
    expect(w.logicalReads).toBe(1250)
    expect(w.ioCalls).toBe(157)
    expect(w.waitEvent).toBe('db file scattered read')
  })
  it('index unique scan reads 4 blocks with single-block reads', () => {
    const w = indexWork(s({ column: 'empno', operator: '=' }))!
    expect(w.logicalReads).toBe(4)
    expect(w.ioCalls).toBe(4)
    expect(w.waitEvent).toBe('db file sequential read')
    expect(choosePlan(DEFAULT_PLAN).path).toBe('INDEX UNIQUE SCAN')
  })
  it('a warm cache removes the physical reads but not the logical reads', () => {
    const w = fullScanWork(s({ cache: 'warm' }))
    expect(w.physicalReads).toBe(0)
    expect(w.logicalReads).toBe(1250)
  })
})

describe('selectivity crossover', () => {
  const range = s({ column: 'sal', operator: 'between' })
  it('index wins for few rows, full scan wins for many', () => {
    expect(choosePlan({ ...range, selectivity: 0.001 }).path).toBe('INDEX RANGE SCAN')
    expect(choosePlan({ ...range, selectivity: 0.3 }).path).toBe('TABLE ACCESS FULL')
  })
  it('crossover is around 9% with a good clustering factor and far lower with a bad one', () => {
    const good = crossoverSelectivity({ ...range, clustering: 'good' })
    const bad = crossoverSelectivity({ ...range, clustering: 'bad' })
    expect(good).toBeGreaterThan(0.07)
    expect(good).toBeLessThan(0.11)
    expect(bad).toBeLessThan(0.005)
    expect(bad).toBeLessThan(good)
  })
  it('a bad clustering factor makes the same range use a full scan', () => {
    expect(choosePlan({ ...range, selectivity: 0.02, clustering: 'good' }).path).toBe('INDEX RANGE SCAN')
    expect(choosePlan({ ...range, selectivity: 0.02, clustering: 'bad' }).path).toBe('TABLE ACCESS FULL')
  })
  it('costs are monotonic in selectivity', () => {
    const a = costs({ ...range, selectivity: 0.01 }).index!
    const b = costs({ ...range, selectivity: 0.05 }).index!
    expect(b).toBeGreaterThan(a)
  })
})

describe('index ignored rules', () => {
  it('a function on the column needs a function-based index', () => {
    const q = s({ column: 'ename', operator: 'upper-eq' })
    expect(indexIgnoredReason(q)).toBe('function')
    expect(choosePlan(q).path).toBe('TABLE ACCESS FULL')
    expect(indexIgnoredReason({ ...q, fbiUpper: true })).toBeNull()
    expect(choosePlan({ ...q, fbiUpper: true }).path).toBe('INDEX RANGE SCAN')
  })
  it('a leading wildcard cannot use the index, a prefix can', () => {
    expect(indexIgnoredReason(s({ column: 'ename', operator: 'like-suffix' }))).toBe('leading-wildcard')
    expect(indexIgnoredReason(s({ column: 'ename', operator: 'like-prefix' }))).toBeNull()
  })
  it('comparing VARCHAR2 with a number is an implicit conversion', () => {
    expect(indexIgnoredReason(s({ column: 'emp_code', numberLiteral: true }))).toBe('implicit-conversion')
    expect(choosePlan(s({ column: 'emp_code', numberLiteral: false })).path).toBe('INDEX UNIQUE SCAN')
  })
  it('low selectivity: deptno = 10 (3 values) uses a full scan even with an index', () => {
    const q = s({ column: 'deptno', indexes: { ...DEFAULT_PLAN.indexes, deptno: true } })
    expect(indexIgnoredReason(q)).toBeNull()
    expect(choosePlan(q).path).toBe('TABLE ACCESS FULL')
  })
  it('IS NULL cannot use a single-column B-tree index, and no index means no index path', () => {
    expect(indexIgnoredReason(s({ column: 'sal', operator: 'is-null' }))).toBe('nulls')
    expect(indexIgnoredReason(s({ column: 'deptno' }))).toBe('no-index')
  })
})

describe('plans', () => {
  it('index plan is a tree whose child (the index scan) runs first', () => {
    const lines = planFor(DEFAULT_PLAN, 'index')
    expect(lines.map((l) => l.operation)).toEqual(['SELECT STATEMENT', 'TABLE ACCESS BY INDEX ROWID', 'INDEX UNIQUE SCAN'])
    expect(planFor(DEFAULT_PLAN, 'full')[1].operation).toBe('TABLE ACCESS FULL')
  })
  it('stale statistics make estimates differ from actual rows', () => {
    const q = s({ column: 'sal', operator: 'between', selectivity: 0.3, stats: 'stale' })
    const p = choosePlan(q)
    expect(p.estimatedRows).toBeLessThan(p.actualRows)
  })
  it('join execution order runs every child before its parent', () => {
    JOIN_EXEC_ORDER.forEach((id, i) => {
      const parent = JOIN_PARENT[id]
      if (parent !== null) expect(JOIN_EXEC_ORDER.indexOf(parent)).toBeGreaterThan(i)
    })
  })
})

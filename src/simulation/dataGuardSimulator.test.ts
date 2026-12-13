import { describe, expect, it } from 'vitest'
import { applyDgAction, applyLagSec, archiveGap, createDgState, isSynchronized, primaryDb, replayDg, rpoSec, standbyDb, tick, transportLagSec } from './dataGuardSimulator'

const run = (s: ReturnType<typeof createDgState>, ...a: Parameters<typeof applyDgAction>[1][]) => replayDg(s, a)

describe('redo transport and apply', () => {
  it('SYNC keeps the standby fully in sync; ASYNC lags by about the latency', () => {
    const sync = tick(createDgState({ mode: 'MaxAvailability', latencyMs: 20 }), 10)
    expect(transportLagSec(sync)).toBe(0)
    expect(isSynchronized(sync)).toBe(true)
    const async = tick(createDgState({ mode: 'MaxPerformance', latencyMs: 200 }), 10)
    expect(transportLagSec(async)).toBeGreaterThan(0.5)
    expect(transportLagSec(async)).toBeLessThan(1)
    expect(applyLagSec(async)).toBeLessThan(1.5)
  })
  it('SYNC commit time grows with latency, ASYNC does not', () => {
    const a = tick(createDgState({ mode: 'MaxAvailability', latencyMs: 5 }), 1).lastCommitMs
    const b = tick(createDgState({ mode: 'MaxAvailability', latencyMs: 40 }), 1).lastCommitMs
    expect(b).toBeGreaterThan(a + 60)
    expect(tick(createDgState({ mode: 'MaxPerformance', latencyMs: 40 }), 1).lastCommitMs).toBe(1)
  })
  it('a stopped Redo Apply lets the apply lag grow while transport lag stays ~0', () => {
    const s = tick(run(createDgState({ mode: 'MaxAvailability' }), { type: 'stopApply' }), 120)
    expect(transportLagSec(s)).toBe(0)
    expect(applyLagSec(s)).toBeGreaterThan(100)
  })
})

describe('data loss on disaster', () => {
  it('SYNC (Maximum Availability) loses nothing; ASYNC loses the redo in flight', () => {
    const sync = run(tick(createDgState({ mode: 'MaxAvailability', latencyMs: 50 }), 20), { type: 'disaster' }, { type: 'failover', to: 'hyd' })
    expect(sync.lastFailover?.lostSec).toBe(0)
    const async = run(tick(createDgState({ mode: 'MaxPerformance', latencyMs: 50 }), 20), { type: 'disaster' }, { type: 'failover', to: 'hyd' })
    expect(async.lastFailover!.lostSec).toBeGreaterThan(0)
    expect(primaryDb(async)?.name).toBe('hyd')
  })
  it('RPO estimate equals the transport lag', () => {
    const s = tick(createDgState({ mode: 'MaxPerformance', latencyMs: 100 }), 5)
    expect(rpoSec(s)).toBeCloseTo(transportLagSec(s))
  })
})

describe('network loss by protection mode', () => {
  it('Maximum Performance keeps running and falls behind', () => {
    const s = tick(run(createDgState({ mode: 'MaxPerformance' }), { type: 'cutNetwork' }), 60)
    expect(primaryDb(s)?.openMode).toBe('READ WRITE')
    expect(transportLagSec(s)).toBeGreaterThan(50)
  })
  it('Maximum Availability stalls for NET_TIMEOUT, then continues unprotected, then resyncs', () => {
    let s = tick(run(createDgState({ mode: 'MaxAvailability' }), { type: 'cutNetwork' }), 10)
    expect(s.commitsStalled).toBe(true)
    s = tick(s, 30)
    expect(s.unprotected).toBe(true)
    expect(s.commitsStalled).toBe(false)
    s = tick(run(s, { type: 'restoreNetwork' }), 120)
    expect(s.unprotected).toBe(false)
    expect(transportLagSec(s)).toBe(0)
  })
  it('Maximum Protection never runs unprotected: the primary shuts down', () => {
    let s = tick(run(createDgState({ mode: 'MaxProtection' }), { type: 'cutNetwork' }), 10)
    expect(s.commitsStalled).toBe(true)
    const scn = s.primaryScn
    s = tick(s, 40)
    expect(s.unprotected).toBe(false)
    expect(s.dbs[0].openMode).toBe('DOWN')
    expect(s.primaryScn).toBe(scn)
  })
  it('Maximum Protection cannot be set with ASYNC transport', () => {
    const r = applyDgAction(createDgState({ mode: 'MaxPerformance' }), { type: 'setMode', mode: 'MaxProtection' })
    expect(r.error).toMatch(/ORA-16627/)
  })
})

describe('gap resolution', () => {
  it('logs archived during an outage are fetched automatically when the network returns', () => {
    let s = tick(run(createDgState({ mode: 'MaxPerformance' }), { type: 'cutNetwork' }), 200)
    expect(archiveGap(s)).not.toBeNull()
    s = tick(run(s, { type: 'restoreNetwork' }), 120)
    expect(archiveGap(s)).toBeNull()
    expect(transportLagSec(s)).toBeLessThan(1)
    expect(applyLagSec(s)).toBeLessThan(1.5)
  })
  it('a deleted archived log blocks the gap until it is restored from backup', () => {
    let s = tick(run(createDgState({ mode: 'MaxPerformance' }), { type: 'cutNetwork' }), 200)
    const g = archiveGap(s)!
    s = tick(run(s, { type: 'deleteArchived', seqs: [g.low] }, { type: 'restoreNetwork' }), 120)
    expect(archiveGap(s)?.low).toBe(g.low)
    s = tick(run(s, { type: 'restoreArchived', seqs: [g.low] }), 200)
    expect(archiveGap(s)).toBeNull()
  })
})

describe('roles', () => {
  it('switchover swaps roles with no data loss', () => {
    const s = run(tick(createDgState({ mode: 'MaxPerformance', latencyMs: 80 }), 10), { type: 'switchover', to: 'hyd' })
    expect(primaryDb(s)?.name).toBe('hyd')
    expect(standbyDb(s)?.name).toBe('mum')
    expect(transportLagSec(s)).toBe(0)
  })
  it('reinstate needs Flashback Database on the failed primary', () => {
    const base = run(tick(createDgState({ mode: 'MaxAvailability', flashback: false }), 5), { type: 'disaster' }, { type: 'failover', to: 'hyd' }, { type: 'restoreSite', name: 'mum' })
    const r = applyDgAction(base, { type: 'reinstate', name: 'mum' })
    expect(r.error).toMatch(/ORA-16653/)
    const fixed = run(base, { type: 'setFlashback', name: 'mum', on: true })
    const r2 = applyDgAction(fixed, { type: 'reinstate', name: 'mum' })
    expect(r2.error).toBeNull()
    expect(standbyDb(r2.state)?.name).toBe('mum')
  })
  it('fast-start failover happens after the threshold and reinstates the old primary when it returns', () => {
    let s = run(createDgState({ mode: 'MaxAvailability' }), { type: 'setObserver', on: true }, { type: 'setFsfo', on: true }, { type: 'disaster' })
    s = tick(s, 20)
    expect(primaryDb(s)?.name).toBe('mum')
    expect(s.observer.countdown).toBeGreaterThan(5)
    s = tick(s, 15)
    expect(primaryDb(s)?.name).toBe('hyd')
    s = tick(run(s, { type: 'restoreSite', name: 'mum' }), 1)
    expect(standbyDb(s)?.name).toBe('mum')
  })
  it('snapshot standby receives but does not apply redo, and catches up after converting back', () => {
    let s = tick(run(createDgState({ mode: 'MaxPerformance' }), { type: 'convertSnapshot' }, { type: 'snapshotWrite', rows: 50 }), 60)
    expect(applyLagSec(s)).toBeGreaterThan(50)
    expect(transportLagSec(s)).toBeLessThan(1)
    s = tick(run(s, { type: 'convertPhysical' }), 20)
    expect(s.snapshotChanges).toBe(0)
    expect(applyLagSec(s)).toBeLessThan(1.5)
  })
})

describe('DGMGRL console', async () => {
  const { runDgmgrl } = await import('./dgmgrl')
  it('shows the configuration and refuses REINSTATE without flashback', () => {
    const s0 = createDgState({ mode: 'MaxAvailability', flashback: false })
    expect(runDgmgrl(s0, 'show configuration').lines.join('\n')).toMatch(/Protection Mode: MaxAvailability[\s\S]*SUCCESS/)
    let r = runDgmgrl(run(s0, { type: 'disaster' }), "FAILOVER TO 'hyd';")
    expect(r.error).toBe(false)
    r = runDgmgrl(run(r.state, { type: 'restoreSite', name: 'mum' }), "reinstate database 'mum'")
    expect(r.error).toBe(true)
    expect(r.lines[0]).toMatch(/ORA-16653/)
    expect(runDgmgrl(s0, 'bogus').error).toBe(true)
  })
})

import { describe, expect, it } from 'vitest'
import { applyLockAction, createLockState, findAnyCycle, replayLockActions, vLock, vSession, type LockAction } from './lockSimulator'

const run = (actions: LockAction[]) => replayLockActions(actions)

describe('row locks', () => {
  it('locks only the changed row; different rows do not conflict', () => {
    const s = run([
      { type: 'update', s: 'A', row: '7839', value: 6000 },
      { type: 'update', s: 'B', row: '7902', value: 3500 },
    ])
    expect(s.rows['7839'].owner).toBe('A')
    expect(s.rows['7902'].owner).toBe('B')
    expect(s.sessions.B.status).toBe('inTxn')
    expect(s.sessions.A.tm && s.sessions.B.tm).toBe(true)
    expect(s.itl.filter(Boolean)).toEqual(['A', 'B'])
  })

  it('plain SELECT takes no locks, is never blocked and sees committed data', () => {
    const s = run([
      { type: 'update', s: 'A', row: '7839', value: 6000 },
      { type: 'select', s: 'C' },
    ])
    expect(s.sessions.C.status).toBe('idle')
    expect(s.sessions.C.held).toEqual([])
    expect(s.sessions.C.tm).toBe(false)
    expect(s.sessions.C.lastRead?.['7839']).toEqual({ value: 5000, cr: true })
  })

  it('locks are released only by COMMIT or ROLLBACK, never by time', () => {
    let s = run([{ type: 'update', s: 'A', row: '7839', value: 6000 }, { type: 'tick', seconds: 3600 }])
    expect(s.rows['7839'].owner).toBe('A')
    s = applyLockAction(s, { type: 'rollback', s: 'A' })
    expect(s.rows['7839']).toMatchObject({ owner: null, value: 5000, committed: 5000 })
    expect(s.sessions.A.tm).toBe(false)
  })
})

describe('wait queue', () => {
  it('queues waiters first in, first out and hands the lock over on commit', () => {
    let s = run([
      { type: 'update', s: 'A', row: '7839', value: 6000 },
      { type: 'update', s: 'B', row: '7839', value: 7000 },
      { type: 'update', s: 'C', row: '7839', value: 8000 },
    ])
    expect(s.rows['7839'].queue).toEqual(['B', 'C'])
    expect(vSession(s).find((r) => r.session === 'B')).toMatchObject({ event: 'enq: TX - row lock contention', blockingSession: 101 })
    expect(vLock(s).find((r) => r.session === 'A' && r.type === 'TX')?.block).toBe(1)

    s = applyLockAction(s, { type: 'commit', s: 'A' })
    expect(s.rows['7839']).toMatchObject({ owner: 'B', value: 7000, committed: 6000, queue: ['C'] })
    expect(s.sessions.C.status).toBe('waiting')
    expect(vSession(s).find((r) => r.session === 'C')?.blockingSession).toBe(102)

    s = applyLockAction(s, { type: 'commit', s: 'B' })
    expect(s.rows['7839']).toMatchObject({ owner: 'C', value: 8000, committed: 7000, queue: [] })
  })

  it('killing the blocker rolls back its transaction, then the waiter gets the row', () => {
    const s = run([
      { type: 'update', s: 'A', row: '7839', value: 6000 },
      { type: 'update', s: 'B', row: '7839', value: 7000 },
      { type: 'kill', s: 'A' },
    ])
    expect(s.sessions.A.status).toBe('killed')
    expect(s.rows['7839']).toMatchObject({ owner: 'B', value: 7000, committed: 5000 })
  })

  it('NOWAIT fails immediately with ORA-00054 and does not queue', () => {
    const s = run([
      { type: 'update', s: 'A', row: '7839', value: 6000 },
      { type: 'selectForUpdate', s: 'B', row: '7839', wait: 'nowait' },
    ])
    expect(s.sessions.B.lastError?.code).toBe('ORA-00054')
    expect(s.rows['7839'].queue).toEqual([])
    expect(s.sessions.B.status).toBe('idle')
  })

  it('WAIT n gives up with ORA-30006 after n seconds', () => {
    let s = run([
      { type: 'update', s: 'A', row: '7839', value: 6000 },
      { type: 'selectForUpdate', s: 'B', row: '7839', wait: 5 },
      { type: 'tick', seconds: 4.9 },
    ])
    expect(s.sessions.B.status).toBe('waiting')
    s = applyLockAction(s, { type: 'tick', seconds: 0.2 })
    expect(s.sessions.B.lastError?.code).toBe('ORA-30006')
    expect(s.rows['7839'].queue).toEqual([])
  })
})

describe('deadlock', () => {
  const deadlock: LockAction[] = [
    { type: 'update', s: 'A', row: '7839', value: 6000 },
    { type: 'update', s: 'B', row: '7902', value: 3500 },
    { type: 'update', s: 'A', row: '7902', value: 3100 },
    { type: 'tick', seconds: 1 },
    { type: 'update', s: 'B', row: '7839', value: 5100 },
  ]

  it('finds the cycle in the wait-for graph (DFS)', () => {
    const s = run(deadlock)
    expect(findAnyCycle(s)?.sort()).toEqual(['A', 'B'])
    expect(findAnyCycle(createLockState())).toBeNull()
  })

  it('a chain without a cycle is not a deadlock', () => {
    const s = run([
      { type: 'update', s: 'A', row: '7839', value: 6000 },
      { type: 'update', s: 'B', row: '7839', value: 7000 },
      { type: 'update', s: 'C', row: '7839', value: 8000 },
      { type: 'tick', seconds: 30 },
    ])
    expect(s.deadlock).toBeNull()
    expect(s.sessions.B.status).toBe('waiting')
  })

  it('is detected by the first waiter whose 3-second check sees the cycle', () => {
    expect(run([...deadlock, { type: 'tick', seconds: 1.9 }]).deadlock).toBeNull()
    const s = run([...deadlock, { type: 'tick', seconds: 2.1 }])
    expect(s.deadlock?.victim).toBe('A') // A started waiting first, so its check fires first
  })

  it('rolls back only the victim statement: the transaction and its other lock stay, session not killed', () => {
    const s = run([...deadlock, { type: 'tick', seconds: 3 }])
    expect(s.sessions.A.lastError?.code).toBe('ORA-00060')
    expect(s.sessions.A.status).toBe('inTxn')
    expect(s.sessions.A.held).toEqual(['7839'])
    expect(s.rows['7839']).toMatchObject({ owner: 'A', value: 6000 })
    expect(s.rows['7902']).toMatchObject({ owner: 'B', value: 3500, queue: [] })
    // B is still waiting for A until A ends its transaction.
    expect(s.sessions.B.status).toBe('waiting')
    const after = applyLockAction(s, { type: 'rollback', s: 'A' })
    expect(after.rows['7839']).toMatchObject({ owner: 'B', value: 5100 })
    expect(after.sessions.B.status).toBe('inTxn')
  })
})

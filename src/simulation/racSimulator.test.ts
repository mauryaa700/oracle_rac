import { describe, expect, it } from 'vitest'
import { applyRacAction, createRacState, decideSurvivors, replayRac, tick, upNodes, type RacState } from './racSimulator'

const run = (s: RacState, secs: number) => tick(s, secs)

describe('racSimulator', () => {
  it('split brain: the larger sub-cluster survives, on a tie the lowest node number survives', () => {
    expect(decideSurvivors([[1], [2]])).toEqual([1])
    expect(decideSurvivors([[2, 3], [1]])).toEqual([2, 3])
    // Two nodes, interconnect cut: node1 survives, node2 is evicted after misscount.
    let s = replayRac(createRacState(), [{ type: 'cutInterconnect' }])
    s = run(s, 10)
    expect(upNodes(s).map((n) => n.id)).toEqual([1, 2])
    s = run(s, 25)
    expect(upNodes(s).map((n) => n.id)).toEqual([1])
    expect(s.nodes.find((n) => n.id === 2)!.state).toBe('REBOOTING')
    // Three nodes, node1's interconnect NIC fails: {2,3} is larger and survives.
    let t = replayRac(createRacState({ nodes: 3 }), [{ type: 'cutInterconnect', node: 1 }])
    t = run(t, 35)
    expect(upNodes(t).map((n) => n.id)).toEqual([2, 3])
  })

  it('chooses 2-way when the master holds the block and 3-way when a third instance is master', () => {
    let s = createRacState({ nodes: 3 })
    // b42: master orcl1, current on orcl1. orcl2 asks: 2-way.
    let r = applyRacAction(s, { type: 'requestBlock', node: 2, block: 'b42', mode: 'current' })
    expect(r.message).toBe('gc current block 2-way')
    expect(r.state.lastTransfer!.path).toEqual([2, 1, 2])
    // b17: master orcl3, holder orcl1, orcl2 asks: 3-way.
    r = applyRacAction(r.state, { type: 'requestBlock', node: 2, block: 'b17', mode: 'current' })
    expect(r.message).toBe('gc current block 3-way')
    expect(r.state.lastTransfer!.path).toEqual([2, 3, 1, 2])
    // CR copy: orcl1 wants a consistent read of b42, now held by orcl2.
    r = applyRacAction(r.state, { type: 'requestBlock', node: 1, block: 'b42', mode: 'cr' })
    expect(r.message).toBe('gc cr block 2-way')
    // Nobody has b88 cached: disk read, interconnect transfers unchanged.
    const ic = r.state.stats.icBlocks
    r = applyRacAction(r.state, { type: 'requestBlock', node: 1, block: 'b88', mode: 'current' })
    expect(r.state.stats.diskReads).toBe(1)
    expect(r.state.stats.icBlocks).toBe(ic)
    s = r.state
    expect(s.stats.icBlocks).toBe(3)
  })

  it('instance recovery is done by a survivor using the failed instance redo thread and undo', () => {
    let s = replayRac(createRacState(), [{ type: 'addClients', count: 4, service: 'OLTP' }, { type: 'killNode', node: 1 }])
    s = run(s, 31)
    expect(s.nodes.find((n) => n.id === 1)!.state).toBe('DOWN')
    expect(s.recovery).toMatchObject({ failed: 1, by: 2, thread: 1, undo: 'UNDOTBS1' })
    expect(s.nodes.find((n) => n.id === 1)!.vipHost).toBe(2)
    expect(s.services.find((v) => v.name === 'OLTP')!.running).toEqual([2])
    expect(s.sessions.every((x) => x.status === 'FAILED OVER' && x.node === 2)).toBe(true)
    s = run(s, 25)
    expect(s.recovery!.phase).toBe('done')
    expect(s.recoveries[0].thread).toBe(1)
    expect(s.events.some((e) => /reading redo thread 1/.test(e.text))).toBe(true)
  })

  it('sessions connected to a host name hang until the TCP timeout instead of failing over', () => {
    let s = replayRac(createRacState(), [{ type: 'addClients', count: 2, service: 'OLTP', via: 'host', host: 1, failover: false }, { type: 'killNode', node: 1 }])
    s = run(s, 60)
    expect(s.sessions.every((x) => x.status === 'HUNG')).toBe(true)
  })

  it('SCAN sends new clients to the least-loaded node offering the service', () => {
    let s = replayRac(createRacState(), [{ type: 'createService', name: 'BATCH', preferred: [1, 2], available: [] }])
    s = applyRacAction(s, { type: 'addClients', count: 4, service: 'BATCH' }).state
    expect(s.sessions.filter((x) => x.node === 1).length).toBe(2)
    expect(s.sessions.filter((x) => x.node === 2).length).toBe(2)
    const r = applyRacAction(s, { type: 'addClients', count: 1, service: 'REPORTS' })
    expect(r.state.sessions.at(-1)!.node).toBe(2)
  })

  it('a hot-block fix reduces interconnect transfers', () => {
    const base = replayRac(createRacState(), [{ type: 'setWorkload', workload: 'hot' }])
    const hot = run(base, 10)
    const fixes: RacState[] = [
      replayRac(base, [{ type: 'setSequence', cache: 1000, order: false }]),
      replayRac(base, [{ type: 'setIndexType', index: 'reverse' }]),
      replayRac(base, [{ type: 'setIndexType', index: 'hash' }]),
      replayRac(base, [{ type: 'setAffinity', on: true }]),
    ]
    for (const f of fixes) {
      const after = run(f, 10)
      expect(after.stats.icBlocks).toBeLessThan(hot.stats.icBlocks * 0.25)
      expect(after.stats.waits['gc buffer busy acquire'].count).toBeLessThan(hot.stats.waits['gc buffer busy acquire'].count)
    }
  })
})

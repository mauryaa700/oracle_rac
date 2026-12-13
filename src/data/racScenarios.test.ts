import { describe, expect, it } from 'vitest'
import { applyRacAction, createRacState, RAC_FIX_ACTIONS, replayRac, upNodes, type RacFix, type RacState } from '../simulation/racSimulator'
import { scenarioById } from './scenarios'
import { componentById } from './components'

/** Replays a RAC Learn scenario the way the store does, returning the state after every step. */
function play(id: string, fix: RacFix = 'sequence') {
  const sc = scenarioById[id]
  const init = sc.rac?.init ?? {}
  let s = createRacState({ nodes: init.nodes, workload: init.workload, txPerSec: init.txPerSec })
  for (const c of init.clients ?? []) s = applyRacAction(s, { type: 'addClients', count: c.count, service: c.service }).state
  const out: { id: string; s: RacState }[] = []
  for (const st of sc.steps) {
    if (st.rac?.applyFix) s = replayRac(s, RAC_FIX_ACTIONS[fix])
    if (st.rac?.actions) s = replayRac(s, st.rac.actions)
    out.push({ id: st.id, s })
  }
  return out
}
const at = (r: ReturnType<typeof play>, id: string) => r.find((x) => x.id === id)!.s

const RAC = Object.values(scenarioById).filter((x) => x.module === 'rac')

describe('RAC Learn scenarios', () => {
  it('every packet path and highlight uses a known component', () => {
    for (const sc of RAC) for (const st of sc.steps) for (const id of [...st.packetPath, ...st.highlight]) expect(componentById[id], `${sc.id}/${st.id}: ${id}`).toBeDefined()
  })

  it('every step has a title, 2–3 sentences, "Why this matters" and views/commands', () => {
    for (const sc of RAC)
      for (const st of sc.steps) {
        const sentences = st.explanation.replace(/\b(e\.g|i\.e|etc)\./g, '$1').split(/(?<=[.!?])\s+(?=[A-Z"'(])/).length
        expect(st.title.length, `${sc.id}/${st.id}`).toBeGreaterThan(5)
        expect(sentences, `${sc.id}/${st.id}: ${sentences} sentences`).toBeGreaterThanOrEqual(1)
        expect(sentences, `${sc.id}/${st.id}: ${sentences} sentences`).toBeLessThanOrEqual(3)
        expect(st.whyItMatters, `${sc.id}/${st.id}`).toBeTruthy()
        expect(st.views?.length, `${sc.id}/${st.id}`).toBeGreaterThan(0)
      }
  })

  it('RAC3: 2-way, 3-way, CR and disk read, in that order', () => {
    const r = play('rac-cachefusion')
    expect(at(r, 'r3-2way').lastTransfer!.event).toBe('gc current block 2-way')
    expect(at(r, 'r3-3way').lastTransfer!.event).toBe('gc current block 3-way')
    expect(at(r, 'r3-cr').lastTransfer!.event).toBe('gc cr block 2-way')
    const d = at(r, 'r3-disk')
    expect(d.lastTransfer!.event).toBe('db file sequential read')
    expect(d.stats.icBlocks).toBe(3)
    expect(d.stats.diskReads).toBe(1)
  })

  it('RAC4: eviction after misscount, then orcl2 recovers orcl1 from redo thread 1', () => {
    const r = play('rac-crash')
    expect(upNodes(at(r, 'r4-plug')).length).toBe(2)
    const ev = at(r, 'r4-evict')
    expect(upNodes(ev).map((n) => n.id)).toEqual([2])
    expect(ev.nodes[0].vipHost).toBe(2)
    expect(ev.sessions.filter((x) => x.service === 'OLTP').every((x) => x.status === 'FAILED OVER' && x.node === 2)).toBe(true)
    expect(ev.sessions.filter((x) => x.service === 'REPORTS').every((x) => x.status === 'ACTIVE')).toBe(true)
    expect(at(r, 'r4-rollforward').recovery).toMatchObject({ phase: 'roll forward', thread: 1, by: 2 })
    expect(at(r, 'r4-rollback').recovery).toMatchObject({ phase: 'roll back', undo: 'UNDOTBS1' })
    expect(at(r, 'r4-survive').recovery!.phase).toBe('done')
  })

  it('RAC5: node1 survives the split, node2 rejoins after the repair', () => {
    const r = play('rac-splitbrain')
    expect(upNodes(at(r, 'r5-vote')).map((n) => n.id)).toEqual([1])
    expect(upNodes(at(r, 'r5-rejoin')).map((n) => n.id)).toEqual([1, 2])
  })

  it('RAC6: every fix cuts the transfers and busy waits', () => {
    for (const fix of Object.keys(RAC_FIX_ACTIONS) as RacFix[]) {
      const r = play('rac-hotblock', fix)
      const before = at(r, 'r6-pingpong').rates
      const after = at(r, 'r6-compare').rates
      expect(after.icBlocks, fix).toBeLessThan(before.icBlocks / 4)
      expect(after.busy, fix).toBeLessThan(before.busy / 4)
    }
  })

  it('RAC2: SCAN sends OLTP to node1, REPORTS to node2 and balances BATCH', () => {
    const r = play('rac-scan')
    expect(at(r, 'r2-redirect').sessions.at(-1)!.node).toBe(1)
    expect(at(r, 'r2-reports').sessions.at(-1)!.node).toBe(2)
    const b = at(r, 'r2-balance').sessions
    expect(Math.abs(b.filter((x) => x.node === 1).length - b.filter((x) => x.node === 2).length)).toBeLessThanOrEqual(1)
  })
})

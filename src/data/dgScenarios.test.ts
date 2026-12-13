import { describe, expect, it } from 'vitest'
import { createDgState, primaryDb, replayDg, type ProtectionMode } from '../simulation/dataGuardSimulator'
import { resolveSteps, scenarioById } from './scenarios'
import { componentById } from './components'
import type { SimulationOptions } from '../types'

const opts = (dgMode: ProtectionMode) => ({ cacheHit: false, softParse: false, archivelog: true, sharedServer: false, lockRelease: 'commit', dgMode }) as SimulationOptions

/** Replays a Data Guard Learn scenario the way the store does, returning the state after every step. */
function play(id: string, mode: ProtectionMode) {
  const sc = scenarioById[id]
  const init = sc.dg?.init ?? {}
  let s = createDgState({ mode: init.mode ?? mode, latencyMs: init.latencyMs ?? 10, txPerSec: init.txPerSec, flashback: init.flashback })
  if (init.observer) s = replayDg(s, [{ type: 'setObserver', on: true }, { type: 'setFsfo', on: true }])
  const out: { id: string; s: typeof s }[] = []
  for (const st of resolveSteps(sc, opts(mode))) {
    if (st.dg?.actions) s = replayDg(s, st.dg.actions)
    out.push({ id: st.id, s })
  }
  return out
}

describe('Data Guard Learn scenarios', () => {
  it('every packet path and highlight uses a known component', () => {
    for (const sc of Object.values(scenarioById).filter((x) => x.module === 'dataguard'))
      for (const st of sc.steps) for (const id of [...st.packetPath, ...st.highlight]) expect(componentById[id], `${sc.id}/${st.id}: ${id}`).toBeDefined()
  })

  it('DG3: MaxPerf keeps going, MaxAvail stalls then runs unprotected then resyncs, MaxProt shuts down', () => {
    const perf = play('dg-modes', 'MaxPerformance')
    const cut = perf.find((x) => x.id === 'm-cut-perf')!.s
    expect(primaryDb(cut)!.openMode).toBe('READ WRITE')
    expect(cut.primaryScn - cut.receivedScn).toBeGreaterThan(1000)

    const avail = play('dg-modes', 'MaxAvailability')
    expect(avail.find((x) => x.id === 'm-cut-avail')!.s.commitsStalled).toBe(true)
    expect(avail.find((x) => x.id === 'm-unprot')!.s.unprotected).toBe(true)
    const resync = avail.find((x) => x.id === 'm-resync')!.s
    expect(resync.unprotected).toBe(false)
    expect(resync.receivedScn).toBe(resync.primaryScn)

    const prot = play('dg-modes', 'MaxProtection')
    expect(prot.find((x) => x.id === 'm-cut-prot')!.s.commitsStalled).toBe(true)
    const down = prot.find((x) => x.id === 'm-shutdown')!.s
    expect(primaryDb(down)!.openMode).toBe('DOWN')
    expect(down.unprotected).toBe(false)
  })

  it('DG6: SYNC failover loses nothing, ASYNC loses a little; reinstate needs flashback', () => {
    const sync = play('dg-failover', 'MaxAvailability')
    const fo = sync.find((x) => x.id === 'f-failover')!.s
    expect(primaryDb(fo)!.name).toBe('hyd')
    expect(fo.lastFailover!.lostScn).toBe(0)
    expect(fo.lastFailover!.rtoSec).toBeGreaterThan(100)
    const re = sync.find((x) => x.id === 'f-reinstate')!.s
    expect(re.dbs.find((d) => d.name === 'mum')!.role).toBe('PHYSICAL STANDBY')
    expect(re.dbs.find((d) => d.name === 'mum')!.needsReinstate).toBe(false)

    const async = play('dg-failover', 'MaxPerformance')
    const lost = async.find((x) => x.id === 'f-failover')!.s.lastFailover!
    expect(lost.lostScn).toBeGreaterThan(0)
    expect(lost.lostSec).toBeLessThan(5)
  })

  it('DG7: the observer fails over automatically after the threshold and reinstates mum', () => {
    const r = play('dg-fsfo', 'MaxAvailability')
    expect(primaryDb(r.find((x) => x.id === 'o-count')!.s)!.name).toBe('mum')
    expect(primaryDb(r.find((x) => x.id === 'o-failover')!.s)!.name).toBe('hyd')
    const last = r[r.length - 1].s
    expect(last.dbs.find((d) => d.name === 'mum')!.role).toBe('PHYSICAL STANDBY')
  })

  it('DG4 and DG8 end caught up', () => {
    const g = play('dg-gap', 'MaxPerformance')
    expect(g.find((x) => x.id === 'g-gap')!.s.receivedScn).toBeLessThan(g.find((x) => x.id === 'g-gap')!.s.seqStartScn)
    const end = g[g.length - 1].s
    expect(end.primaryScn - end.appliedScn).toBeLessThan(200)
    const a = play('dg-adg', 'MaxPerformance')
    expect(a.find((x) => x.id === 'a-snapshot')!.s.primaryScn - a.find((x) => x.id === 'a-snapshot')!.s.appliedScn).toBeGreaterThan(1000)
  })
})

import { describe, expect, it } from 'vitest'
import { runRacCommand } from './racConsole'
import { createRacState, replayRac, tick } from './racSimulator'

describe('racConsole', () => {
  it('srvctl, crsctl, olsnodes and GV$ queries follow the cluster state', () => {
    let s = createRacState()
    expect(runRacCommand(s, 'srvctl status database -d orcl').result.text).toEqual(['Instance orcl1 is running on node node1', 'Instance orcl2 is running on node node2'])
    expect(runRacCommand(s, 'olsnodes -n -s').result.text).toEqual(['node1     1   Active', 'node2     2   Active'])
    s = tick(replayRac(s, [{ type: 'killNode', node: 1 }]), 31)
    expect(runRacCommand(s, 'srvctl status database -d orcl').result.text![0]).toBe('Instance orcl1 is not running on node node1')
    const res = runRacCommand(s, 'crsctl stat res -t').result.text!.join('\n')
    expect(res).toMatch(/ora\.node1\.vip\n\s+1\s+ONLINE\s+INTERMEDIATE node2\s+FAILED OVER/)
    const gv = runRacCommand(s, 'SELECT inst_id, instance_name, thread# FROM gv$instance').result
    expect(gv.rows).toEqual([['2', 'orcl2', '2']])
  })

  it('srvctl relocate service changes where the service runs', () => {
    const s = createRacState()
    const r = runRacCommand(s, 'srvctl relocate service -d orcl -s OLTP -i orcl1 -t orcl2')
    expect(r.result.error).toBeFalsy()
    expect(runRacCommand(r.state, 'srvctl status service -d orcl -s oltp').result.text).toEqual(['Service OLTP is running on instance(s) orcl2'])
    expect(runRacCommand(s, 'srvctl relocate service -d orcl -s OLTP -i orcl2 -t orcl1').result.error).toBe(true)
  })
})

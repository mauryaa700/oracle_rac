import type { ConsoleResult } from '../engine/caseTypes'
import { selectFrom, type Dataset } from '../data/sqlSelect'
import {
  applyRacAction, GC_EVENTS, nodeById, nodeLoad, upNodes, type NodeId, type RacAction, type RacState,
} from './racSimulator'

/**
 * Simulated RAC command line: srvctl, crsctl, olsnodes and GV$ queries, on top of the RAC
 * simulator. Output follows the shape of the real tools, shortened for teaching.
 */

export interface RacCommandResult {
  state: RacState
  result: ConsoleResult
}

export const RAC_HELP = [
  'srvctl status database -d orcl',
  'srvctl status service -d orcl',
  'srvctl relocate service -d orcl -s OLTP -i orcl1 -t orcl2',
  'srvctl add service -d orcl -s BATCH -r orcl1,orcl2',
  'srvctl status scan_listener',
  'srvctl status vip -n node1',
  'crsctl stat res -t',
  'crsctl check cluster -all',
  'crsctl query css votedisk',
  'crsctl get css misscount',
  'olsnodes -n -s',
  'SELECT inst_id, instance_name, host_name, status, thread# FROM gv$instance',
  'SELECT inst_id, sid, username, service_name, status, failed_over FROM gv$session',
  "SELECT inst_id, event, total_waits, average_wait FROM gv$system_event WHERE event LIKE 'gc%'",
  "SELECT inst_id, name, value FROM gv$sysstat",
  'SELECT * FROM gv$cr_block_server',
  'SELECT * FROM gv$ges_enqueue',
  'SELECT inst_id, name FROM gv$active_services',
]

// ─────────────────────────────── GV$ views ───────────────────────────────

const n0 = (x: number) => String(Math.round(x))
const open = (s: RacState) => upNodes(s)

const gvInstance = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'INSTANCE_NUMBER', 'INSTANCE_NAME', 'HOST_NAME', 'STATUS', 'THREAD#', 'DATABASE_STATUS'],
  rows: open(s).map((n) => [String(n.id), String(n.id), n.instance, n.name, 'OPEN', String(n.id), 'ACTIVE']),
  note: 'GV$ views return one row set per OPEN instance: instances that are down do not answer.',
})

const gvSession = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'SID', 'USERNAME', 'SERVICE_NAME', 'STATUS', 'EVENT', 'FAILOVER_TYPE', 'FAILED_OVER'],
  rows: s.sessions
    .filter((x) => (x.status === 'ACTIVE' || x.status === 'FAILED OVER') && nodeById(s, x.node)?.state === 'UP')
    .map((x) => [
      String(x.node),
      String(x.id),
      x.user,
      x.service,
      'ACTIVE',
      s.workload === 'hot' && s.rates.busy > 50 ? 'gc buffer busy acquire' : s.workload === 'idle' ? 'SQL*Net message from client' : 'gc current block 2-way',
      x.failover && x.via === 'scan' ? 'SELECT' : 'NONE',
      x.status === 'FAILED OVER' ? 'YES' : 'NO',
    ]),
})

function share(s: RacState, id: NodeId) {
  const nodes = open(s)
  const total = nodes.reduce((a, n) => a + s.stats.perNode[n.id].icBlocks + s.stats.perNode[n.id].diskReads, 0)
  if (total <= 0) return 1 / Math.max(1, nodes.length)
  return (s.stats.perNode[id].icBlocks + s.stats.perNode[id].diskReads) / total
}

const gvSystemEvent = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'EVENT', 'TOTAL_WAITS', 'TIME_WAITED', 'AVERAGE_WAIT'],
  rows: open(s).flatMap((n) =>
    GC_EVENTS.map((e) => {
      const w = s.stats.waits[e]
      const f = share(s, n.id)
      const count = w.count * f
      const cs = (w.timeMs * f) / 10
      return [String(n.id), e, n0(count), n0(cs), count > 0 ? (cs / count).toFixed(2) : '0']
    }).filter((r) => r[2] !== '0'),
  ),
  note: 'TIME_WAITED and AVERAGE_WAIT are in centiseconds. Timings are simplified.',
})

const gvSysstat = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'NAME', 'VALUE'],
  rows: open(s).flatMap((n) => {
    const p = s.stats.perNode[n.id]
    return [
      [String(n.id), 'gc current blocks received', n0(p.curReceived)],
      [String(n.id), 'gc cr blocks received', n0(p.crReceived)],
      [String(n.id), 'gc current blocks served', n0(p.curServed)],
      [String(n.id), 'gc cr blocks served', n0(p.crServed)],
      [String(n.id), 'physical reads', n0(p.diskReads)],
    ]
  }),
})

const gvCrBlockServer = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'CR_REQUESTS', 'CURRENT_REQUESTS', 'DATA_REQUESTS', 'UNDO_REQUESTS', 'DISK_READ_RESULTS'],
  rows: open(s).map((n) => {
    const p = s.stats.perNode[n.id]
    return [String(n.id), n0(p.crServed), n0(p.curServed), n0(p.crServed + p.curServed), '0', '0']
  }),
  note: "Requests this instance's LMS processes served for other instances.",
})

const LOCK_MODE = { current: 'KJUSEREX', cr: 'KJUSERNL' }
const gvGesEnqueue = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'RESOURCE_NAME1', 'GRANT_LEVEL', 'REQUEST_LEVEL', 'STATE', 'OWNER_NODE', 'BLOCKED', 'BLOCKER'],
  rows: s.blocks.flatMap((b) => {
    const rows: string[][] = []
    const res = `[0x${(parseInt(b.id.slice(1), 10) + 0x100).toString(16)}][0x4],[BL]`
    if (b.current !== null && nodeById(s, b.current)?.state === 'UP')
      rows.push([String(b.current), res, LOCK_MODE.current, LOCK_MODE.current, 'GRANTED', String(b.current - 1), '0', s.workload === 'hot' && b.id === 'b90' && s.rates.busy > 50 ? '1' : '0'])
    for (const c of b.cr) if (nodeById(s, c)?.state === 'UP') rows.push([String(c), res, LOCK_MODE.cr, LOCK_MODE.cr, 'GRANTED', String(c - 1), '0', '0'])
    if (s.workload === 'hot' && b.id === 'b90' && s.rates.busy > 50)
      for (const n of open(s)) if (n.id !== b.current) rows.push([String(n.id), res, 'KJUSERNL', LOCK_MODE.current, 'OPENING', String(n.id - 1), '1', '0'])
    return rows
  }),
  note: 'Global enqueues and block (BL) resources in the GRD. OWNER_NODE counts from 0 (node1 = 0). Simplified.',
})

const gvActiveServices = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'NAME', 'NETWORK_NAME'],
  rows: s.services.flatMap((v) => v.running.filter((x) => nodeById(s, x)?.state === 'UP').map((x) => [String(x), v.name, v.name.toLowerCase()])),
})

const gvClusterInterconnects = (s: RacState): Dataset => ({
  columns: ['INST_ID', 'NAME', 'IP_ADDRESS', 'IS_PUBLIC', 'SOURCE'],
  rows: open(s).map((n) => [String(n.id), 'eth1', `192.168.10.${n.id}`, 'NO', 'cluster_interconnects (OCR)']),
})

export const RAC_DATASETS: Record<string, { view: string; generate: (s: RacState) => Dataset }> = {
  'gv$instance': { view: 'GV$INSTANCE', generate: gvInstance },
  'gv$session': { view: 'GV$SESSION', generate: gvSession },
  'gv$system_event': { view: 'GV$SYSTEM_EVENT', generate: gvSystemEvent },
  'gv$sysstat': { view: 'GV$SYSSTAT', generate: gvSysstat },
  'gv$cr_block_server': { view: 'GV$CR_BLOCK_SERVER', generate: gvCrBlockServer },
  'gv$ges_enqueue': { view: 'GV$GES_ENQUEUE', generate: gvGesEnqueue },
  'gv$active_services': { view: 'GV$ACTIVE_SERVICES', generate: gvActiveServices },
  'gv$cluster_interconnects': { view: 'GV$CLUSTER_INTERCONNECTS', generate: gvClusterInterconnects },
}

// ─────────────────────────────── srvctl / crsctl / olsnodes ───────────────────────────────

const LINE = '-'.repeat(80)
const pad = (x: string, n: number) => x.padEnd(n)
const instId = (x: string) => Number(x.replace(/^orcl/i, '')) as NodeId

function resLine(target: string, state: string, server: string, details: string, card?: number) {
  return `${pad(card ? `      ${card}` : '', 15)}${pad(target, 8)}${pad(state, 13)}${pad(server, 25)}${details}`
}

export function crsctlStatResT(s: RacState): string[] {
  const out = [LINE, `${pad('Name', 15)}${pad('Target', 8)}${pad('State', 13)}${pad('Server', 25)}State details`, LINE, 'Local Resources', LINE]
  const local = (res: string, details = 'STABLE') => {
    out.push(res)
    for (const n of s.nodes) {
      const up = n.state === 'UP' && n.powered
      out.push(resLine('ONLINE', up ? 'ONLINE' : 'OFFLINE', up ? n.name : '', up ? details : 'STABLE'))
    }
  }
  local('ora.LISTENER.lsnr')
  local('ora.asm', 'Started,STABLE')
  local('ora.net1.network')
  local('ora.ons')
  out.push(LINE, 'Cluster Resources', LINE)
  s.scan.forEach((l, i) => {
    const host = nodeById(s, l.node)
    const up = !!host && host.state === 'UP'
    out.push(`ora.LISTENER_SCAN${i + 1}.lsnr`, resLine('ONLINE', up ? 'ONLINE' : 'OFFLINE', up ? host!.name : '', 'STABLE', 1))
  })
  for (const n of s.nodes) {
    const host = n.vipHost ? nodeById(s, n.vipHost) : null
    const away = host && host.id !== n.id
    out.push(`ora.${n.name}.vip`, resLine('ONLINE', !host ? 'OFFLINE' : away ? 'INTERMEDIATE' : 'ONLINE', host?.name ?? '', away ? 'FAILED OVER,STABLE' : 'STABLE', 1))
  }
  out.push('ora.orcl.db')
  for (const n of s.nodes) {
    const up = n.state === 'UP'
    out.push(resLine('ONLINE', up ? 'ONLINE' : 'OFFLINE', up ? n.name : '', up ? 'Open,HOME=/u01/app/oracle/product/19.0.0/dbhome_1,STABLE' : 'STABLE', n.id))
  }
  for (const v of s.services) {
    out.push(`ora.orcl.${v.name.toLowerCase()}.svc`)
    if (!v.running.length) out.push(resLine('ONLINE', 'OFFLINE', '', 'STABLE', 1))
    v.running.forEach((x, i) => out.push(resLine('ONLINE', nodeById(s, x)?.state === 'UP' ? 'ONLINE' : 'OFFLINE', `node${x}`, 'STABLE', i + 1)))
  }
  s.scan.forEach((l, i) => {
    const host = nodeById(s, l.node)
    out.push(`ora.scan${i + 1}.vip`, resLine('ONLINE', host?.state === 'UP' ? 'ONLINE' : 'OFFLINE', host?.name ?? '', 'STABLE', 1))
  })
  out.push(LINE)
  return out
}

/** Parse "-x value" / "-name value" options. */
function opts(cmd: string): Record<string, string> {
  const o: Record<string, string> = {}
  const re = /-(\w+)(?:\s+([^\s-][^\s]*))?/g
  let m: RegExpExecArray | null
  while ((m = re.exec(cmd))) o[m[1].toLowerCase()] = m[2] ?? ''
  return o
}

const text = (state: RacState, lines: string[], error = false): RacCommandResult => ({ state, result: { text: lines, error } })
const err = (state: RacState, msg: string) => text(state, [msg], true)

function act(state: RacState, a: RacAction, okLines: (s: RacState) => string[]): RacCommandResult {
  const r = applyRacAction(state, a)
  return r.error ? err(state, r.error) : text(r.state, okLines(r.state))
}

const READ_ONLY = /^(srvctl\s+(status|config)\b|crsctl\s+(stat|status|check|query|get)\b|olsnodes\b|ocrcheck\b)/i

/** Is this a srvctl / crsctl / olsnodes command? */
export const isRacTool = (input: string) => /^(srvctl|crsctl|olsnodes|ocrcheck)\b/i.test(input.trim())
export const isRacReadOnly = (input: string) => READ_ONLY.test(input.trim())

/** Runs one command (tool or GV$ query) against the RAC state. Changes come back in `state`. */
export function runRacCommand(state: RacState, input: string): RacCommandResult {
  const raw = input.trim().replace(/^(SQL>|\$|#)\s*/i, '').replace(/;+\s*$/, '').replace(/\s+/g, ' ')
  const cmd = raw.toLowerCase()
  if (!cmd) return text(state, [])
  if (cmd === 'help') return text(state, ['Commands this simulator supports:', ...RAC_HELP.map((c) => `  ${c}`)])
  const s = state

  if (/^select\b/.test(cmd)) {
    const r = selectFrom(raw, (src) => RAC_DATASETS[src]?.generate(s) ?? null)
    if (!r) return err(s, 'This console supports SELECT … FROM a GV$ view (GV$INSTANCE, GV$SESSION, GV$SYSTEM_EVENT, GV$SYSSTAT, GV$CR_BLOCK_SERVER, GV$GES_ENQUEUE, GV$ACTIVE_SERVICES, GV$CLUSTER_INTERCONNECTS).')
    return { state: s, result: r.result }
  }

  if (/^olsnodes\b/.test(cmd)) {
    const o = opts(cmd)
    return text(
      s,
      s.nodes.map((n) => [pad(n.name, 10), 'n' in o ? pad(String(n.id), 4) : '', 's' in o ? (n.state === 'UP' ? 'Active' : 'Inactive') : '', 'i' in o ? `node${n.id}-vip` : ''].join('').trimEnd()),
    )
  }
  if (/^ocrcheck\b/.test(cmd))
    return text(s, ['Status of Oracle Cluster Registry is as follows :', '         Version                  :          4', '         Device/File Name         :      +CRS', '                                    Device/File integrity check succeeded', '         Cluster registry integrity check succeeded'])

  if (/^crsctl (stat|status) res(ource)? -t$/.test(cmd)) return text(s, crsctlStatResT(s))
  if (/^crsctl check cluster( -all)?$/.test(cmd))
    return text(
      s,
      s.nodes.flatMap((n) => {
        const up = n.state === 'UP' && n.powered
        return [
          '**************************************************************',
          `${n.name}:`,
          up ? 'CRS-4537: Cluster Ready Services is online' : 'CRS-4535: Cannot communicate with Cluster Ready Services',
          up ? 'CRS-4529: Cluster Synchronization Services is online' : 'CRS-4530: Communications failure contacting Cluster Synchronization Services daemon',
          up ? 'CRS-4533: Event Manager is online' : 'CRS-4534: Cannot communicate with Event Manager',
        ]
      }).concat('**************************************************************'),
    )
  if (/^crsctl query css votedisk$/.test(cmd))
    return text(s, ['##  STATE    File Universal Id                File Name Disk group', '--  -----    -----------------                --------- ---------', ' 1. ONLINE   6a1f0c3e9b8a4f2abf1e0c7d5a3b2c10 (/dev/asm-crs1) [CRS]', ' 2. ONLINE   7b2e1d4fac9b5e3bc02f1d8e6b4c3d21 (/dev/asm-crs2) [CRS]', ' 3. ONLINE   8c3f2e50bd0c6f4cd1302e9f7c5d4e32 (/dev/asm-crs3) [CRS]', 'Located 3 voting disk(s).'])
  if (/^crsctl get css misscount$/.test(cmd)) return text(s, [`CRS-4678: Successful get misscount ${s.misscount} for Cluster Synchronization Services.`])

  if (/^srvctl status database\b/.test(cmd)) {
    const o = opts(cmd)
    const db = o.d ?? o.db
    if (db && db !== 'orcl') return err(s, `PRCD-1120 : The resource for database ${db} could not be found.`)
    return text(s, s.nodes.map((n) => (n.state === 'UP' ? `Instance ${n.instance} is running on node ${n.name}` : `Instance ${n.instance} is not running on node ${n.name}`)))
  }
  if (/^srvctl status service\b/.test(cmd)) {
    const o = opts(cmd)
    const name = o.s ?? o.service
    const list = name ? s.services.filter((v) => v.name.toLowerCase() === name) : s.services
    if (name && !list.length) return err(s, `PRKO-2017 : Service ${name.toUpperCase()} does not exist for database orcl.`)
    return text(s, list.map((v) => (v.running.length ? `Service ${v.name} is running on instance(s) ${v.running.map((x) => `orcl${x}`).join(',')}` : `Service ${v.name} is not running.`)))
  }
  if (/^srvctl config service\b/.test(cmd))
    return text(s, s.services.flatMap((v) => [`Service name: ${v.name}`, `Preferred instances: ${v.preferred.map((x) => 'orcl' + x).join(',')}`, `Available instances: ${v.available.map((x) => 'orcl' + x).join(',')}`, 'Failover type: SELECT', 'Notification (FAN): true', '']))
  if (/^srvctl status (scan_listener|scan)\b/.test(cmd)) {
    const lsnr = /scan_listener/.test(cmd)
    return text(
      s,
      [
        lsnr ? 'SCAN Listener LISTENER_SCAN1 is enabled' : 'SCAN VIP scan1 is enabled',
        ...s.scan.map((l, i) => {
          const h = nodeById(s, l.node)
          return `${lsnr ? `SCAN listener LISTENER_SCAN${i + 1}` : `SCAN VIP scan${i + 1}`} is ${h?.state === 'UP' ? `running on node ${h.name}` : 'not running'}`
        }),
      ],
    )
  }
  if (/^srvctl status vip\b/.test(cmd)) {
    const o = opts(cmd)
    const name = o.n ?? o.node
    const list = name ? s.nodes.filter((n) => n.name === name) : s.nodes
    if (!list.length) return err(s, `PRKO-2310 : VIP does not exist on node ${name}.`)
    return text(s, list.map((n) => `VIP ${n.name}-vip is enabled\nVIP ${n.name}-vip is ${n.vipHost ? `running on node: node${n.vipHost}` : 'not running'}`).join('\n').split('\n'))
  }
  if (/^srvctl config scan\b/.test(cmd))
    return text(s, ['SCAN name: rac-scan.example.com, Network: 1', ...s.scan.map((l, i) => `SCAN ${i + 1} IPv4 VIP: ${l.ip}`)])
  if (/^srvctl relocate service\b/.test(cmd)) {
    const o = opts(cmd)
    const name = o.s ?? o.service
    const from = o.i ?? o.oldinst
    const to = o.t ?? o.newinst
    if (!name || !from || !to) return err(s, 'Usage: srvctl relocate service -d orcl -s <service> -i <old_inst> -t <new_inst>')
    return act(s, { type: 'relocateService', name, from: instId(from), to: instId(to) }, () => [])
  }
  if (/^srvctl add service\b/.test(cmd)) {
    const o = opts(cmd)
    const name = o.s ?? o.service
    const pref = (o.r ?? o.preferred ?? '').split(',').filter(Boolean).map(instId)
    const avail = (o.a ?? o.available ?? '').split(',').filter(Boolean).map(instId)
    if (!name || !pref.length) return err(s, 'Usage: srvctl add service -d orcl -s <service> -r <preferred_list> [-a <available_list>]')
    return act(s, { type: 'createService', name, preferred: pref, available: avail }, () => [])
  }
  if (/^srvctl (start|stop) (instance|database|service|nodeapps)\b/.test(cmd))
    return err(s, '(simulator) Use the Sandbox buttons to start or stop nodes; srvctl here supports status, config, relocate service and add service.')
  if (/^crsctl (stop|start) (crs|cluster)\b/.test(cmd)) return err(s, '(simulator) Use the Kill / Restart node buttons instead.')
  return err(s, `Unknown command "${raw.split(' ').slice(0, 2).join(' ')}". Type HELP for the commands this simulator supports.`)
}

/** Load per node, for the HUD. */
export const loadByNode = (s: RacState) => s.nodes.map((n) => ({ id: n.id, sessions: nodeLoad(s, n.id) }))

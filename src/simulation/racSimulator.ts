/**
 * RAC (Real Application Clusters) simulator, used by the RAC tab: Learn scenarios, the Sandbox
 * and the RAC troubleshooting cases.
 *
 * Model (simplified for teaching, terminology from the Oracle RAC Administration and
 * Clusterware guides):
 * - Up to 3 nodes, each running one instance (orcl1..orcl3) of ONE database on shared storage.
 *   Each instance has its own redo thread and undo tablespace.
 * - Clusterware (CSS) exchanges network heartbeats over the private interconnect and disk
 *   heartbeats with the voting disks. A node missing network heartbeats for longer than
 *   misscount (30 s by default) is evicted. When the cluster splits, the largest sub-cluster
 *   survives; on a tie the sub-cluster with the lowest node number survives.
 * - After an eviction: GRD reconfiguration (a short freeze, resources remastered), the node VIP
 *   and SCAN listeners fail over, services relocate, and a surviving instance's SMON performs
 *   instance recovery by reading the failed instance's redo thread (roll forward, then roll back).
 * - Cache Fusion: blocks move between buffer caches over the interconnect (2-way or 3-way,
 *   current or consistent read), never by writing them to disk; a block nobody has cached is
 *   read from disk.
 * - SCAN: the client resolves the SCAN name (3 IPs), a SCAN listener redirects it to the local
 *   listener of the least-loaded node offering the service.
 */

export type NodeId = 1 | 2 | 3
export type NodeState = 'UP' | 'STARTING' | 'REBOOTING' | 'EVICTED' | 'DOWN'
export type GcEvent =
  | 'gc current block 2-way'
  | 'gc current block 3-way'
  | 'gc cr block 2-way'
  | 'gc cr block 3-way'
  | 'gc buffer busy acquire'
  | 'gc buffer busy release'
  | 'db file sequential read'
export type Workload = 'idle' | 'own' | 'hot'
export type IndexType = 'normal' | 'reverse' | 'hash'

export interface RacNode {
  id: NodeId
  /** Host name (node1) and instance name (orcl1). */
  name: string
  instance: string
  state: NodeState
  /** Power on (false = plug pulled / crashed). */
  powered: boolean
  /** Private interconnect NIC working. */
  icUp: boolean
  /** Public network NIC working. */
  publicUp: boolean
  /** Node that currently hosts this node's VIP (null = VIP offline). */
  vipHost: NodeId | null
  /** When the current state started (s). */
  since: number
  /** Evictions of this node so far. */
  evictions: number
}

export interface RacBlock {
  id: string
  label: string
  /** GRD master instance of the block's resource. */
  master: NodeId
  /** Instance holding the current (XCUR) version, null = only on disk. */
  current: NodeId | null
  /** Instances holding consistent-read copies. */
  cr: NodeId[]
}

export interface RacService {
  name: string
  preferred: NodeId[]
  available: NodeId[]
  running: NodeId[]
}

export interface RacSession {
  id: number
  user: string
  service: string
  node: NodeId
  /** Connected through SCAN (with the VIPs) or straight to a node host name. */
  via: 'scan' | 'host'
  /** FAN / TAF / Application Continuity configured: reconnects automatically. */
  failover: boolean
  status: 'ACTIVE' | 'FAILED OVER' | 'ERROR' | 'HUNG'
  /** HUNG sessions: when the TCP timeout finally returns an error. */
  hungUntil?: number
  /** Route of the connection, for the Learn panel. */
  route?: string
}

export interface RacRecovery {
  failed: NodeId
  by: NodeId
  thread: number
  undo: string
  phase: 'remaster' | 'roll forward' | 'roll back' | 'done'
  phaseAt: number
  startedAt: number
}

export interface RacEvent {
  t: number
  text: string
  level: 'info' | 'warn' | 'error' | 'ok'
}

export interface PerNodeStats {
  /** Blocks received over the interconnect. */
  icBlocks: number
  diskReads: number
  /** Blocks this instance's LMS shipped to others. */
  crServed: number
  curServed: number
  crReceived: number
  curReceived: number
}

export interface WaitStat {
  count: number
  timeMs: number
}

export interface RacState {
  t: number
  nodes: RacNode[]
  /** CSS misscount (s). */
  misscount: number
  /** When the cluster started missing network heartbeats (null = healthy). */
  missSince: number | null
  /** GRD reconfiguration freeze ("brownout") lasts until this time. */
  freezeUntil: number
  blocks: RacBlock[]
  services: RacService[]
  sessions: RacSession[]
  nextSessionId: number
  /** DNS round-robin position for the SCAN name. */
  dnsNext: number
  scan: { name: string; ip: string; node: NodeId }[]
  workload: Workload
  /** Inserts per second for the whole cluster. */
  txPerSec: number
  sequence: { cache: number; order: boolean }
  indexType: IndexType
  /** Application routed to one node by a service (application partitioning). */
  affinity: boolean
  /** Cumulative counters. */
  stats: { icBlocks: number; diskReads: number; waits: Record<GcEvent, WaitStat>; perNode: Record<number, PerNodeStats> }
  /** Rates over the last tick (per second). */
  rates: { icBlocks: number; diskReads: number; busy: number; inserts: number }
  recovery: RacRecovery | null
  recoveries: RacRecovery[]
  /** Last block transfer (Cache Fusion demo). */
  lastTransfer: { block: string; requester: NodeId; type: string; path: NodeId[]; event: GcEvent } | null
  events: RacEvent[]
}

export type RacAction =
  | { type: 'tick'; seconds: number }
  | { type: 'addNode' }
  | { type: 'removeNode' }
  | { type: 'killNode'; node: NodeId }
  | { type: 'restartNode'; node: NodeId }
  | { type: 'cutInterconnect'; node?: NodeId }
  | { type: 'restoreInterconnect'; node?: NodeId }
  | { type: 'cutPublic'; node: NodeId }
  | { type: 'restorePublic'; node: NodeId }
  | { type: 'addClients'; count: number; service: string; via?: 'scan' | 'host'; host?: NodeId; failover?: boolean; user?: string }
  | { type: 'createService'; name: string; preferred: NodeId[]; available: NodeId[] }
  | { type: 'relocateService'; name: string; from: NodeId; to: NodeId }
  | { type: 'setWorkload'; workload: Workload }
  | { type: 'setTxRate'; perSec: number }
  | { type: 'setSequence'; cache?: number; order?: boolean }
  | { type: 'setIndexType'; index: IndexType }
  | { type: 'setAffinity'; on: boolean }
  | { type: 'requestBlock'; node: NodeId; block: string; mode: 'current' | 'cr' }
  | { type: 'setBlock'; block: string; master?: NodeId; current?: NodeId | null }

export interface RacResult {
  state: RacState
  error: string | null
  message: string | null
}

// ─────────────────────────────── constants (teaching values) ───────────────────────────────

export const DEFAULT_MISSCOUNT = 30
/** GRD reconfiguration freeze after a membership change (s). */
export const REMASTER_SEC = 4
export const ROLL_FORWARD_SEC = 6
export const ROLL_BACK_SEC = 8
/** Evicted node: reboot time before it tries to rejoin (s). */
export const REBOOT_SEC = 45
/** Restarted node: Clusterware + instance startup (s). */
export const STARTUP_SEC = 20
/** Sessions connected to a physical host name wait for the TCP timeout (s). */
export const TCP_TIMEOUT_SEC = 480
/** Simplified average wait times (ms). */
export const WAIT_MS: Record<GcEvent, number> = {
  'gc current block 2-way': 0.4,
  'gc current block 3-way': 0.6,
  'gc cr block 2-way': 0.4,
  'gc cr block 3-way': 0.6,
  'gc buffer busy acquire': 6,
  'gc buffer busy release': 4,
  'db file sequential read': 1.5,
}
export const GC_EVENTS = Object.keys(WAIT_MS) as GcEvent[]

const emptyWaits = (): Record<GcEvent, WaitStat> => Object.fromEntries(GC_EVENTS.map((e) => [e, { count: 0, timeMs: 0 }])) as Record<GcEvent, WaitStat>

const emptyNodeStats = (): PerNodeStats => ({ icBlocks: 0, diskReads: 0, crServed: 0, curServed: 0, crReceived: 0, curReceived: 0 })

function makeNode(id: NodeId, t = 0): RacNode {
  return { id, name: `node${id}`, instance: `orcl${id}`, state: 'UP', powered: true, icUp: true, publicUp: true, vipHost: id, since: t, evictions: 0 }
}

export function createRacState(opts: { nodes?: 2 | 3; workload?: Workload; txPerSec?: number; misscount?: number } = {}): RacState {
  const n = opts.nodes ?? 2
  const nodes = [makeNode(1), makeNode(2), ...(n === 3 ? [makeNode(3)] : [])]
  return {
    t: 0,
    nodes,
    misscount: opts.misscount ?? DEFAULT_MISSCOUNT,
    missSince: null,
    freezeUntil: 0,
    blocks: [
      { id: 'b42', label: 'EMP block 42', master: 1, current: 1, cr: [] },
      { id: 'b17', label: 'DEPT block 17', master: n === 3 ? 3 : 2, current: 1, cr: [] },
      { id: 'b88', label: 'ORDERS block 88', master: 2, current: null, cr: [] },
      { id: 'b90', label: 'ORDERS_PK leaf (right-most)', master: 1, current: 1, cr: [] },
    ],
    services: [
      { name: 'OLTP', preferred: [1], available: [2], running: [1] },
      { name: 'REPORTS', preferred: [2], available: [1], running: [2] },
    ],
    sessions: [],
    nextSessionId: 101,
    dnsNext: 0,
    scan: [
      { name: 'LISTENER_SCAN1', ip: '10.10.0.51', node: 1 },
      { name: 'LISTENER_SCAN2', ip: '10.10.0.52', node: 2 },
      { name: 'LISTENER_SCAN3', ip: '10.10.0.53', node: n === 3 ? 3 : 1 },
    ],
    workload: opts.workload ?? 'idle',
    txPerSec: opts.txPerSec ?? 400,
    sequence: { cache: 20, order: true },
    indexType: 'normal',
    affinity: false,
    stats: { icBlocks: 0, diskReads: 0, waits: emptyWaits(), perNode: { 1: emptyNodeStats(), 2: emptyNodeStats(), 3: emptyNodeStats() } },
    rates: { icBlocks: 0, diskReads: 0, busy: 0, inserts: 0 },
    recovery: null,
    recoveries: [],
    lastTransfer: null,
    events: [],
  }
}

// ─────────────────────────────── derived values ───────────────────────────────

export const nodeById = (s: RacState, id: number) => s.nodes.find((n) => n.id === id)
/** Cluster members whose instance is open. */
export const upNodes = (s: RacState) => s.nodes.filter((n) => n.state === 'UP')
/** Nodes that are alive and can talk to the others (members, powered). */
const aliveMembers = (s: RacState) => s.nodes.filter((n) => n.state === 'UP' && n.powered)
export const isFrozen = (s: RacState) => s.t < s.freezeUntil
export const nodeLoad = (s: RacState, id: NodeId) => s.sessions.filter((x) => x.node === id && (x.status === 'ACTIVE' || x.status === 'FAILED OVER')).length
export const fmt = (n: number) => Math.round(n).toLocaleString('en-US')

/**
 * Network partition of the live cluster members: nodes whose interconnect works can all see
 * each other (one switch); a node whose interconnect NIC is down is alone.
 */
export function subClusters(s: RacState): NodeId[][] {
  const alive = aliveMembers(s)
  const connected = alive.filter((n) => n.icUp).map((n) => n.id)
  const groups: NodeId[][] = connected.length ? [connected] : []
  for (const n of alive) if (!n.icUp) groups.push([n.id])
  return groups.map((g) => [...g].sort((a, b) => a - b))
}

/**
 * Split-brain resolution (voting disks): the largest sub-cluster survives; if the largest
 * sub-clusters are the same size, the one containing the lowest node number survives.
 */
export function decideSurvivors(groups: NodeId[][]): NodeId[] {
  if (groups.length === 0) return []
  return [...groups].sort((a, b) => b.length - a.length || Math.min(...a) - Math.min(...b))[0]
}

/** GRD: a resource is mastered by one of the open instances (hash of the resource name). */
function remasterTarget(s: RacState, block: RacBlock): NodeId {
  const up = upNodes(s).map((n) => n.id)
  if (up.includes(block.master)) return block.master
  const h = [...block.id].reduce((a, c) => a + c.charCodeAt(0), 0)
  return up[h % up.length]
}

/** Share of inserts that make the right-most index leaf block move between instances. */
export function contentionFactor(s: RacState, inserting: number): number {
  if (inserting <= 1) return 0
  if (s.workload === 'own') return 0.02
  if (s.workload !== 'hot') return 0
  if (s.indexType === 'reverse') return 0.06
  if (s.indexType === 'hash') return 0.08
  if (s.sequence.order || s.sequence.cache < 100) return 1
  return s.sequence.cache >= 1000 ? 0.12 : 0.35
}

/** Instances that run the application's inserts (one when the app is routed by a service). */
export function insertingNodes(s: RacState): RacNode[] {
  const up = upNodes(s)
  return s.affinity ? up.slice(0, 1) : up
}

// ─────────────────────────────── helpers ───────────────────────────────

const clone = (s: RacState): RacState => JSON.parse(JSON.stringify({ ...s, events: s.events.slice(-80) })) as RacState
const log = (s: RacState, text: string, level: RacEvent['level'] = 'info') => s.events.push({ t: Math.round(s.t * 10) / 10, text, level })
const ok = (state: RacState, message: string | null = null): RacResult => ({ state, error: null, message })
const fail = (state: RacState, error: string): RacResult => ({ state, error, message: null })
function wait(s: RacState, e: GcEvent, count: number, ms = WAIT_MS[e]) {
  s.stats.waits[e].count += count
  s.stats.waits[e].timeMs += count * ms
}

// ─────────────────────────────── membership changes ───────────────────────────────

/** Remove nodes from the cluster: VIPs and SCAN listeners fail over, services relocate, sessions react, recovery starts. */
function evict(s: RacState, ids: NodeId[], reason: string) {
  const survivors = s.nodes.filter((n) => n.state === 'UP' && !ids.includes(n.id))
  for (const id of ids) {
    const n = nodeById(s, id)!
    n.state = n.powered ? 'REBOOTING' : 'DOWN'
    n.since = s.t
    n.evictions += 1
    log(s, `CSS: node ${n.name} ${n.powered ? 'evicted (' + reason + '); it reboots to protect the database' : 'left the cluster (' + reason + ')'}.`, 'error')
  }
  if (!survivors.length) return
  const target = survivors[0].id
  // VIPs and SCAN listeners of the failed nodes move to a survivor.
  for (const n of s.nodes)
    if (n.vipHost !== null && ids.includes(n.vipHost)) {
      n.vipHost = target
      log(s, `CRS: VIP of ${n.name} failed over to node${target}: clients get an immediate connection error instead of waiting for a TCP timeout.`, 'warn')
    }
  for (const l of s.scan) if (ids.includes(l.node)) l.node = target
  // Services relocate to an available instance.
  for (const svc of s.services) {
    const before = svc.running.join(',')
    svc.running = svc.running.filter((x) => !ids.includes(x))
    if (!svc.running.length) {
      const pick = [...svc.preferred, ...svc.available].find((x) => survivors.some((n) => n.id === x))
      if (pick) svc.running = [pick]
    }
    if (svc.running.join(',') !== before) log(s, `CRS: service ${svc.name} now runs on ${svc.running.map((x) => `orcl${x}`).join(', ') || 'no instance'}.`, 'warn')
  }
  // FAN DOWN event; sessions on the failed instances.
  log(s, `FAN: instance DOWN event published for ${ids.map((x) => `orcl${x}`).join(', ')}.`, 'info')
  for (const x of s.sessions)
    if (ids.includes(x.node) && (x.status === 'ACTIVE' || x.status === 'FAILED OVER' || x.status === 'HUNG')) {
      if (x.via === 'host') {
        if (x.status !== 'HUNG') {
          x.status = 'HUNG'
          x.hungUntil = s.t + TCP_TIMEOUT_SEC
        }
      } else if (x.failover) {
        const runs = s.services.find((v) => v.name === x.service)?.running ?? []
        const to = runs[0] ?? target
        x.node = to
        x.status = 'FAILED OVER'
      } else {
        x.status = 'ERROR'
      }
    }
  // GRD reconfiguration: freeze, remaster the failed instances' resources.
  s.freezeUntil = s.t + REMASTER_SEC
  for (const b of s.blocks) {
    if (b.current !== null && ids.includes(b.current)) b.current = null
    b.cr = b.cr.filter((x) => !ids.includes(x))
    b.master = remasterTarget(s, b)
  }
  log(s, `GRD reconfiguration: brief freeze ("brownout"), resources of ${ids.map((x) => `orcl${x}`).join(', ')} remastered on the surviving instances.`, 'warn')
  // Instance recovery by the first surviving instance's SMON, using the failed redo thread.
  const id = ids[0]
  s.recovery = { failed: id, by: target, thread: id, undo: `UNDOTBS${id}`, phase: 'remaster', phaseAt: s.t, startedAt: s.t }
}

function joinNode(s: RacState, n: RacNode) {
  n.state = 'UP'
  n.since = s.t
  n.vipHost = n.id
  const home = s.scan.find((l, i) => i === n.id - 1 && l.node !== n.id)
  if (home) home.node = n.id
  s.freezeUntil = s.t + 2
  for (const b of s.blocks) if (b.id.endsWith(String(n.id))) b.master = n.id
  log(s, `${n.name} joined the cluster; instance ${n.instance} is open (services do not fail back automatically).`, 'ok')
}

// ─────────────────────────────── time ───────────────────────────────

export function tick(state: RacState, seconds: number): RacState {
  let s = clone(state)
  let left = seconds
  const before = { ic: s.stats.icBlocks, disk: s.stats.diskReads, busy: s.stats.waits['gc buffer busy acquire'].count + s.stats.waits['gc buffer busy release'].count, ins: 0 }
  let inserts = 0
  while (left > 1e-9) {
    const dt = Math.min(0.5, left)
    inserts += step(s, dt)
    left -= dt
  }
  if (seconds > 0) {
    s.rates = {
      icBlocks: (s.stats.icBlocks - before.ic) / seconds,
      diskReads: (s.stats.diskReads - before.disk) / seconds,
      busy: (s.stats.waits['gc buffer busy acquire'].count + s.stats.waits['gc buffer busy release'].count - before.busy) / seconds,
      inserts: inserts / seconds,
    }
  }
  s = { ...s }
  return s
}

function step(s: RacState, dt: number): number {
  s.t += dt

  // ── CSS heartbeats: is every member reachable over the interconnect? ──
  const members = s.nodes.filter((n) => n.state === 'UP')
  const groups = subClusters(s)
  const healthy = groups.length === 1 && members.every((n) => n.powered)
  if (healthy || members.length === 0) {
    if (s.missSince !== null) log(s, 'CSS: network heartbeats are back for all nodes before misscount.', 'ok')
    s.missSince = null
  } else {
    if (s.missSince === null) {
      s.missSince = s.t
      const silent = members.filter((n) => !n.powered).map((n) => n.name)
      log(
        s,
        silent.length
          ? `CSS: no network heartbeat from ${silent.join(', ')} (and no disk heartbeat to the voting disks). Eviction in ${s.misscount} s (misscount).`
          : `CSS: missing network heartbeats between sub-clusters ${groups.map((g) => '{' + g.map((x) => 'node' + x).join(',') + '}').join(' and ')}. Both still write disk heartbeats. Eviction in ${s.misscount} s (misscount).`,
        'warn',
      )
    } else if (s.t - s.missSince >= s.misscount) {
      const survivors = decideSurvivors(groups)
      const losers = members.filter((n) => !survivors.includes(n.id)).map((n) => n.id)
      s.missSince = null
      if (losers.length) {
        if (groups.length > 1)
          log(s, `CSS (voting disks): split brain resolved. Surviving sub-cluster {${survivors.map((x) => 'node' + x).join(',')}} (${groups.length > 1 && groups.every((g) => g.length === survivors.length) ? 'same size: lowest node number wins' : 'largest sub-cluster'}).`, 'warn')
        evict(s, losers as NodeId[], groups.length > 1 && losers.some((id) => nodeById(s, id)!.powered) ? 'missed network heartbeats (misscount reached)' : 'no heartbeats: node down')
      }
    }
  }

  // ── nodes rebooting / starting ──
  for (const n of s.nodes) {
    if (n.state === 'REBOOTING' && s.t - n.since >= REBOOT_SEC) {
      if (n.icUp && upNodes(s).length > 0) {
        n.state = 'STARTING'
        n.since = s.t
        log(s, `${n.name} rebooted; Clusterware is starting and the node tries to join the cluster.`, 'info')
      } else n.since = s.t
    } else if (n.state === 'STARTING' && s.t - n.since >= STARTUP_SEC) {
      if (n.icUp) joinNode(s, n)
      else {
        n.state = 'REBOOTING'
        n.since = s.t
        log(s, `${n.name} cannot join: no network heartbeat over the interconnect. CSS keeps it out.`, 'error')
      }
    }
  }

  // ── instance recovery phases ──
  const r = s.recovery
  if (r && r.phase !== 'done') {
    if (r.phase === 'remaster' && s.t - r.phaseAt >= REMASTER_SEC) {
      r.phase = 'roll forward'
      r.phaseAt = s.t
      log(s, `SMON of orcl${r.by}: instance recovery for orcl${r.failed}: reading redo thread ${r.thread} from +DATA and rolling forward (cache recovery).`, 'info')
    } else if (r.phase === 'roll forward' && s.t - r.phaseAt >= ROLL_FORWARD_SEC) {
      r.phase = 'roll back'
      r.phaseAt = s.t
      log(s, `orcl${r.by}: roll forward complete, the database is fully available. Rolling back orcl${r.failed}'s uncommitted transactions with ${r.undo}.`, 'ok')
    } else if (r.phase === 'roll back' && s.t - r.phaseAt >= ROLL_BACK_SEC) {
      r.phase = 'done'
      r.phaseAt = s.t
      s.recoveries.push({ ...r })
      log(s, `Instance recovery of orcl${r.failed} complete.`, 'ok')
    }
  }

  // ── sessions hung on a dead host name: the TCP timeout finally expires ──
  for (const x of s.sessions)
    if (x.status === 'HUNG' && x.hungUntil !== undefined && s.t >= x.hungUntil) {
      x.status = 'ERROR'
      log(s, `Session ${x.id} (connected to host ${'node' + x.node}) finally got an error after the TCP timeout.`, 'warn')
    }

  // ── workload and Cache Fusion traffic ──
  if (isFrozen(s) || s.workload === 'idle') return 0
  const ins = insertingNodes(s)
  if (!ins.length) return 0
  const total = s.txPerSec * dt
  const f = contentionFactor(s, ins.length)
  const transfers = (total * f * (ins.length - 1)) / ins.length
  const disk = total * 0.01
  s.stats.icBlocks += transfers
  s.stats.diskReads += disk
  for (const n of ins) {
    const p = s.stats.perNode[n.id]
    p.icBlocks += transfers / ins.length
    p.curReceived += transfers / ins.length
    p.curServed += transfers / ins.length
    p.diskReads += disk / ins.length
  }
  if (transfers > 0) {
    wait(s, 'gc current block 2-way', transfers * 0.7)
    wait(s, 'gc current block 3-way', ins.length > 2 ? transfers * 0.3 : 0)
    // A block that is in transit or busy makes the next session wait: grows with contention.
    wait(s, 'gc buffer busy acquire', transfers * 0.45 * f, WAIT_MS['gc buffer busy acquire'] * (0.4 + f))
    wait(s, 'gc buffer busy release', transfers * 0.3 * f, WAIT_MS['gc buffer busy release'] * (0.4 + f))
  }
  wait(s, 'db file sequential read', disk)
  if (s.workload === 'hot') {
    const leaf = s.blocks.find((b) => b.id === 'b90')
    if (leaf && f > 0.5) leaf.current = ins[Math.floor(s.t * 4) % ins.length].id
  }
  return total
}

// ─────────────────────────────── actions ───────────────────────────────

export function applyRacAction(state: RacState, a: RacAction): RacResult {
  if (a.type === 'tick') return ok(tick(state, a.seconds))
  const s = clone(state)
  switch (a.type) {
    case 'addNode': {
      if (s.nodes.length >= 3) return fail(s, 'This simulator supports up to 3 nodes.')
      const n = makeNode(3, s.t)
      n.state = 'STARTING'
      s.nodes.push(n)
      log(s, 'node3 added (addnode.sh): Clusterware starting; instance orcl3 gets redo thread 3 and UNDOTBS3.', 'info')
      return ok(s, 'node3 is starting.')
    }
    case 'removeNode': {
      const n = nodeById(s, 3)
      if (!n) return fail(s, 'There is no node3 to remove (node1 and node2 are kept).')
      evict(s, [3], 'node removed')
      s.nodes = s.nodes.filter((x) => x.id !== 3)
      s.sessions = s.sessions.filter((x) => x.node !== 3 || x.status === 'FAILED OVER')
      for (const l of s.scan) if (l.node === 3) l.node = 1
      for (const b of s.blocks) if (b.master === 3) b.master = remasterTarget(s, b)
      s.recovery = null
      return ok(s, 'node3 removed from the cluster.')
    }
    case 'killNode': {
      const n = nodeById(s, a.node)
      if (!n) return fail(s, `CRS-2613: node${a.node} does not exist.`)
      if (!n.powered) return fail(s, `${n.name} is already powered off.`)
      n.powered = false
      if (n.state !== 'UP') n.state = 'DOWN'
      for (const x of s.sessions) if (x.node === n.id && x.status !== 'ERROR') { x.status = 'HUNG'; x.hungUntil = x.via === 'host' ? s.t + TCP_TIMEOUT_SEC : undefined }
      log(s, `${n.name} lost power: its instance, heartbeats and VIP stop.`, 'error')
      return ok(s)
    }
    case 'restartNode': {
      const n = nodeById(s, a.node)
      if (!n) return fail(s, `CRS-2613: node${a.node} does not exist.`)
      if (n.state === 'UP' && n.powered) return fail(s, `${n.name} is already running.`)
      n.powered = true
      n.state = 'STARTING'
      n.since = s.t
      log(s, `${n.name} powered on: Clusterware starting.`, 'info')
      return ok(s)
    }
    case 'cutInterconnect': {
      const targets = a.node ? s.nodes.filter((n) => n.id === a.node) : s.nodes
      for (const n of targets) n.icUp = false
      log(s, a.node ? `Interconnect NIC of node${a.node} is DOWN.` : 'Private interconnect is DOWN between all nodes (public network still up).', 'error')
      return ok(s)
    }
    case 'restoreInterconnect': {
      const targets = a.node ? s.nodes.filter((n) => n.id === a.node) : s.nodes
      for (const n of targets) n.icUp = true
      log(s, 'Private interconnect restored.', 'ok')
      return ok(s)
    }
    case 'cutPublic': {
      const n = nodeById(s, a.node)
      if (!n) return fail(s, `node${a.node} does not exist.`)
      n.publicUp = false
      const other = upNodes(s).find((x) => x.id !== n.id && x.publicUp)
      if (n.vipHost === n.id) n.vipHost = other?.id ?? null
      for (const l of s.scan) if (l.node === n.id && other) l.node = other.id
      for (const x of s.sessions) if (x.node === n.id && x.status === 'ACTIVE') x.status = x.failover && x.via === 'scan' ? 'FAILED OVER' : 'ERROR'
      for (const x of s.sessions) if (x.status === 'FAILED OVER' && x.node === n.id && other) x.node = other.id
      log(s, `Public network of ${n.name} is DOWN: its VIP and SCAN listeners fail over; clients on it are disconnected. The instance stays in the cluster (interconnect is fine).`, 'warn')
      return ok(s)
    }
    case 'restorePublic': {
      const n = nodeById(s, a.node)
      if (!n) return fail(s, `node${a.node} does not exist.`)
      n.publicUp = true
      if (n.state === 'UP') n.vipHost = n.id
      log(s, `Public network of ${n.name} restored; its VIP is back home.`, 'ok')
      return ok(s)
    }
    case 'addClients': {
      const svc = s.services.find((v) => v.name.toLowerCase() === a.service.toLowerCase())
      if (!svc) return fail(s, `ORA-12514: TNS:listener does not currently know of service requested in connect descriptor (${a.service}).`)
      const routes: string[] = []
      for (let i = 0; i < a.count; i++) {
        let node: NodeId
        let route: string
        if (a.via === 'host') {
          const h = nodeById(s, a.host ?? 1)
          if (!h || h.state !== 'UP' || !h.powered || !h.publicUp) return fail(s, `ORA-12170: TNS:Connect timeout occurred (host node${a.host ?? 1} does not answer).`)
          if (!svc.running.includes(h.id)) return fail(s, `ORA-12514: TNS:listener does not currently know of service requested in connect descriptor (${svc.name} is not running on node${h.id}).`)
          node = h.id
          route = `host name node${h.id} → local listener on node${h.id}`
        } else {
          const l = s.scan[s.dnsNext % s.scan.length]
          s.dnsNext += 1
          const cands = svc.running.filter((x) => {
            const n = nodeById(s, x)
            return n && n.state === 'UP' && n.powered && n.publicUp
          })
          if (!cands.length) return fail(s, `ORA-12514: TNS:listener does not currently know of service requested in connect descriptor (${svc.name} runs on no open instance).`)
          node = [...cands].sort((x, y) => nodeLoad(s, x) - nodeLoad(s, y) || x - y)[0]
          route = `DNS rac-scan → ${l.ip} (${l.name} on node${l.node}) → redirected to the local listener on node${node} (${svc.name}, least loaded)`
        }
        s.sessions.push({ id: s.nextSessionId++, user: a.user ?? 'APP', service: svc.name, node, via: a.via ?? 'scan', failover: a.failover ?? true, status: 'ACTIVE', route })
        routes.push(route)
      }
      log(s, `${a.count} client(s) connected to ${svc.name}: ${routes[routes.length - 1]}.`, 'ok')
      return ok(s, routes[routes.length - 1])
    }
    case 'createService': {
      if (s.services.some((v) => v.name.toLowerCase() === a.name.toLowerCase())) return fail(s, `PRCD-1126: service ${a.name.toUpperCase()} already exists.`)
      const running = a.preferred.filter((x) => nodeById(s, x)?.state === 'UP')
      s.services.push({ name: a.name.toUpperCase(), preferred: a.preferred, available: a.available, running })
      log(s, `Service ${a.name.toUpperCase()} created (preferred ${a.preferred.map((x) => 'orcl' + x).join(',')}${a.available.length ? ', available ' + a.available.map((x) => 'orcl' + x).join(',') : ''}).`, 'ok')
      return ok(s)
    }
    case 'relocateService': {
      const svc = s.services.find((v) => v.name.toLowerCase() === a.name.toLowerCase())
      if (!svc) return fail(s, `PRCR-1001: Resource ora.orcl.${a.name.toLowerCase()}.svc does not exist`)
      if (!svc.running.includes(a.from)) return fail(s, `PRCD-1132: service ${svc.name} is not running on instance orcl${a.from}.`)
      const to = nodeById(s, a.to)
      if (!to || to.state !== 'UP') return fail(s, `PRCR-1095: instance orcl${a.to} is not running.`)
      svc.running = [...svc.running.filter((x) => x !== a.from && x !== a.to), a.to]
      if (!svc.preferred.includes(a.to) && !svc.available.includes(a.to)) svc.available.push(a.to)
      log(s, `Service ${svc.name} relocated from orcl${a.from} to orcl${a.to}. New connections go to orcl${a.to}.`, 'ok')
      return ok(s, `Service ${svc.name} relocated.`)
    }
    case 'setWorkload':
      s.workload = a.workload
      return ok(s)
    case 'setTxRate':
      s.txPerSec = Math.max(0, a.perSec)
      return ok(s)
    case 'setSequence':
      if (a.cache !== undefined) s.sequence.cache = Math.max(0, a.cache)
      if (a.order !== undefined) s.sequence.order = a.order
      log(s, `Sequence ORDERS_SEQ: CACHE ${s.sequence.cache} ${s.sequence.order ? 'ORDER' : 'NOORDER'}.`)
      return ok(s)
    case 'setIndexType':
      s.indexType = a.index
      log(s, `ORDERS_PK is now a ${a.index === 'normal' ? 'normal B-tree' : a.index === 'reverse' ? 'reverse key' : 'hash-partitioned'} index.`)
      return ok(s)
    case 'setAffinity':
      s.affinity = a.on
      log(s, a.on ? 'Application partitioning: the order-entry service runs on one instance only.' : 'Order-entry service runs on all instances.')
      return ok(s)
    case 'setBlock': {
      const b = s.blocks.find((x) => x.id === a.block)
      if (!b) return fail(s, `Unknown block ${a.block}.`)
      if (a.master !== undefined) b.master = a.master
      if (a.current !== undefined) b.current = a.current
      return ok(s)
    }
    case 'requestBlock':
      return requestBlock(s, a.node, a.block, a.mode)
  }
}

/**
 * Cache Fusion for one block request. The requester asks the block's master (GRD). If the
 * master holds it, or the requester is the master, the transfer is 2-way; if a third
 * instance is the master, it forwards the request to the holder: 3-way. Nobody holds it: the
 * requester reads it from disk.
 */
export function requestBlock(s: RacState, node: NodeId, blockId: string, mode: 'current' | 'cr'): RacResult {
  const req = nodeById(s, node)
  if (!req || req.state !== 'UP') return fail(s, `orcl${node} is not open.`)
  const b = s.blocks.find((x) => x.id === blockId)
  if (!b) return fail(s, `Unknown block ${blockId}.`)
  const holder = b.current
  if (holder === node || (mode === 'cr' && b.cr.includes(node))) {
    s.lastTransfer = { block: b.label, requester: node, type: 'local cache hit', path: [node], event: 'db file sequential read' }
    return ok(s, `${b.label} is already in orcl${node}'s buffer cache: no messages at all.`)
  }
  if (holder === null) {
    s.stats.diskReads += 1
    s.stats.perNode[node].diskReads += 1
    wait(s, 'db file sequential read', 1)
    if (mode === 'current') b.current = node
    else b.cr.push(node)
    const path: NodeId[] = b.master === node ? [node] : [node, b.master, node]
    s.lastTransfer = { block: b.label, requester: node, type: 'disk read (granted by the master)', path, event: 'db file sequential read' }
    log(s, `orcl${node} asked master orcl${b.master} for ${b.label}: no instance has it cached, so it is read from disk ('db file sequential read').`)
    return ok(s, 'Read from disk.')
  }
  const threeWay = b.master !== node && b.master !== holder
  const event: GcEvent = mode === 'current' ? (threeWay ? 'gc current block 3-way' : 'gc current block 2-way') : threeWay ? 'gc cr block 3-way' : 'gc cr block 2-way'
  const path: NodeId[] = threeWay ? [node, b.master, holder, node] : b.master === node ? [node, holder, node] : [node, holder, node]
  s.stats.icBlocks += 1
  s.stats.perNode[node].icBlocks += 1
  if (mode === 'current') {
    s.stats.perNode[node].curReceived += 1
    s.stats.perNode[holder].curServed += 1
  } else {
    s.stats.perNode[node].crReceived += 1
    s.stats.perNode[holder].crServed += 1
  }
  wait(s, event, 1)
  if (mode === 'current') {
    b.current = node
    b.cr = b.cr.filter((x) => x !== node)
  } else b.cr.push(node)
  s.lastTransfer = { block: b.label, requester: node, type: `${mode === 'current' ? 'current' : 'consistent read'} ${threeWay ? '3-way' : '2-way'}`, path, event }
  log(
    s,
    mode === 'current'
      ? `orcl${node} needs the current ${b.label}: ${threeWay ? `master orcl${b.master} forwards the request to holder orcl${holder}, which` : `holder orcl${holder}`} ships it over the interconnect (${event}). No disk I/O.`
      : `orcl${node} needs a read-consistent ${b.label}: orcl${holder} builds a CR copy with its undo and ships it (${event}). The current block stays on orcl${holder}.`,
    'ok',
  )
  return ok(s, `${event}`)
}

export type RacFix = 'sequence' | 'reverse' | 'hash' | 'service'
/** The hot-block fixes of RAC6 and the Sandbox, as simulator actions. */
export const RAC_FIX_ACTIONS: Record<RacFix, RacAction[]> = {
  sequence: [{ type: 'setSequence', cache: 1000, order: false }],
  reverse: [{ type: 'setIndexType', index: 'reverse' }],
  hash: [{ type: 'setIndexType', index: 'hash' }],
  service: [{ type: 'setAffinity', on: true }],
}

/** Apply actions one after the other, ignoring errors (used to build Learn steps and cases). */
export function replayRac(state: RacState, actions: RacAction[]): RacState {
  return actions.reduce((st, a) => applyRacAction(st, a).state, state)
}

import type { ColorFamily, ComponentShape, InitParameter, OracleComponent, Vec3 } from '../types'

/**
 * Components of the RAC scene: up to 3 nodes (one instance each) in racks, the shared ASM
 * storage, the private interconnect, the public network with VIPs, SCAN listeners and DNS.
 * Registered in componentById (click → details panel, camera flights, packet paths) but not in
 * the architecture scene's list.
 */

export type RacNodeNo = 1 | 2 | 3
export type RacKind = 'node' | 'sga' | 'bc' | 'sp' | 'rlb' | 'lmon' | 'lmd0' | 'lms' | 'lck0' | 'dbwn' | 'lgwr' | 'smon' | 'pmon' | 'cw' | 'ic' | 'vip' | 'lsnr'

export const RAC_NODE_X: Record<RacNodeNo, number> = { 1: -12, 2: 0, 3: 12 }
export const racId = (n: RacNodeNo, kind: RacKind) => (kind === 'node' ? `rac-n${n}` : `rac-n${n}-${kind}`)
export const RAC_PROCESS_KINDS: RacKind[] = ['lmon', 'lmd0', 'lms', 'lck0', 'dbwn', 'lgwr', 'smon', 'pmon']

const COLOR = { memory: '#4f9dff', process: '#ff9f43', file: '#35d07f', client: '#a78bfa', container: '#94a3b8', network: '#38bdf8', cluster: '#f472b6' }
const P = (name: string, description: string, example?: string): InitParameter => ({ name, description, example })

interface KindDef {
  name: string
  shortName: string
  family: ColorFamily
  shape: ComponentShape
  offset: Vec3
  size: Vec3
  color?: string
  description: string
  details: string[]
  parameters?: InitParameter[]
  related: RacKind[]
  labelOffset?: Vec3
  isContainer?: boolean
}

export const RAC_KINDS: Record<RacKind, KindDef> = {
  node: {
    name: 'Cluster node',
    shortName: 'node',
    family: 'container',
    shape: 'glass',
    offset: [0, 3.2, 0],
    size: [7.6, 6.4, 4.4],
    color: '#a9c4ff',
    description: 'One server of the cluster. It runs Oracle Clusterware (Grid Infrastructure) and ONE instance of the RAC database. All nodes open the same database on shared storage.',
    details: ['Each instance has its own SGA, background processes, redo thread and undo tablespace.', 'The data files and control files are shared by all instances.'],
    related: ['sga', 'cw'],
    labelOffset: [0, -2.75, 2.95],
    isContainer: true,
  },
  sga: {
    name: 'SGA',
    shortName: 'SGA',
    family: 'memory',
    shape: 'platform',
    offset: [0, 4.75, 0],
    size: [7, 0.14, 3.4],
    description: 'This instance\'s own System Global Area. In RAC every instance has its own SGA; the buffer caches of all instances together act as one global cache, kept coherent by Cache Fusion.',
    details: ['Blocks can be cached in several instances at once: one current version, plus consistent-read copies.'],
    related: ['bc', 'sp', 'rlb'],
    labelOffset: [-3.8, 0.35, 1.2],
  },
  bc: {
    name: 'Buffer cache',
    shortName: 'Buffer cache',
    family: 'memory',
    shape: 'box',
    offset: [-1.7, 5.35, 0],
    size: [2.8, 0.9, 2],
    description: 'This instance\'s database buffer cache. When it needs a block another instance holds, the block is shipped over the interconnect by Cache Fusion instead of being written to disk and read again.',
    details: ['Wait events: "gc current block 2-way / 3-way", "gc cr block 2-way / 3-way".', 'Look at it: GV$SYSSTAT (gc current blocks received), GV$CR_BLOCK_SERVER.'],
    parameters: [P('DB_CACHE_SIZE', 'Size of the default buffer cache of each instance (can differ per instance with SID-specific settings).', "ALTER SYSTEM SET db_cache_size=8G SID='orcl1';")],
    related: ['lms', 'dbwn'],
    labelOffset: [0, 0.7, -1.0],
  },
  sp: {
    name: 'Shared pool',
    shortName: 'Shared pool',
    family: 'memory',
    shape: 'box',
    offset: [1.15, 5.35, 0],
    size: [1.6, 0.9, 1.6],
    description: 'Library cache and dictionary cache of this instance. In RAC the dictionary cache and library cache are kept consistent across instances by global enqueues (GES) handled by LCK0 and LMD0.',
    details: ['Part of the Global Resource Directory (GRD) lives in the shared pool of each instance.'],
    related: ['lck0', 'lmd0'],
  },
  rlb: {
    name: 'Redo log buffer',
    shortName: 'Redo buffer',
    family: 'memory',
    shape: 'box',
    offset: [2.75, 5.3, 0],
    size: [0.9, 0.5, 1],
    description: 'This instance\'s redo log buffer. LGWR writes it to this instance\'s OWN redo thread on shared storage.',
    details: ['Instances never share a redo thread: thread 1 belongs to orcl1, thread 2 to orcl2…'],
    related: ['lgwr'],
  },
  lmon: {
    name: 'LMON (Global Enqueue Service Monitor)',
    shortName: 'LMON',
    family: 'process',
    shape: 'sphere',
    offset: [-2.55, 3.35, 0.7],
    size: [0.3, 0, 0],
    description: 'Monitors the cluster membership of the instances and handles the reconfiguration of global enqueues and resources when an instance joins or leaves (GRD reconfiguration / remastering).',
    details: ['After an instance dies, LMON drives the reconfiguration before instance recovery can start.'],
    related: ['lmd0', 'lms'],
  },
  lmd0: {
    name: 'LMD0 (Global Enqueue Service Daemon)',
    shortName: 'LMD0',
    family: 'process',
    shape: 'sphere',
    offset: [-0.85, 3.35, 0.7],
    size: [0.3, 0, 0],
    description: 'Handles remote requests for global enqueues (GES): for example a TX or TM lock requested from another instance. Also detects global deadlocks.',
    details: ['Look at it: GV$GES_ENQUEUE.'],
    related: ['lmon', 'lck0'],
  },
  lms: {
    name: 'LMSn (Global Cache Service process)',
    shortName: 'LMS0',
    family: 'process',
    shape: 'sphere',
    offset: [0.85, 3.35, 0.7],
    size: [0.3, 0, 0],
    description: 'The Global Cache Service (GCS) processes. They ship data blocks between the buffer caches over the private interconnect (Cache Fusion) and build consistent-read copies for other instances.',
    details: ['Usually several per instance (LMS0, LMS1…) running at real-time priority.', 'A slow LMS (CPU starved) makes every gc wait slower on the other instances.'],
    parameters: [P('GCS_SERVER_PROCESSES', 'Number of LMS processes per instance (derived from CPU count by default).')],
    related: ['bc', 'ic'],
  },
  lck0: {
    name: 'LCK0 (Instance Enqueue process)',
    shortName: 'LCK0',
    family: 'process',
    shape: 'sphere',
    offset: [2.55, 3.35, 0.7],
    size: [0.3, 0, 0],
    description: 'Manages non-Cache Fusion resource requests such as library cache and row (dictionary) cache requests across instances.',
    details: [],
    related: ['sp'],
  },
  dbwn: {
    name: 'DBWn (Database Writer)',
    shortName: 'DBW0',
    family: 'process',
    shape: 'sphere',
    offset: [-2.55, 2.05, 0.7],
    size: [0.3, 0, 0],
    description: 'Writes dirty buffers of this instance to the shared data files. Cache Fusion does not need a disk write to move a block to another instance.',
    details: [],
    related: ['bc'],
  },
  lgwr: {
    name: 'LGWR (Log Writer)',
    shortName: 'LGWR',
    family: 'process',
    shape: 'sphere',
    offset: [-0.85, 2.05, 0.7],
    size: [0.3, 0, 0],
    description: 'Writes this instance\'s redo to its own redo thread. Before LMS ships a dirty current block to another instance, the redo for it is flushed (a "gc" transfer can wait on this log flush).',
    details: [],
    related: ['rlb'],
  },
  smon: {
    name: 'SMON (System Monitor)',
    shortName: 'SMON',
    family: 'process',
    shape: 'sphere',
    offset: [0.85, 2.05, 0.7],
    size: [0.3, 0, 0],
    description: 'Performs instance recovery. In RAC, when an instance fails, SMON of a SURVIVING instance reads the failed instance\'s redo thread, rolls forward, opens the database for everyone and then rolls back the failed instance\'s uncommitted transactions.',
    details: [],
    related: ['lmon'],
  },
  pmon: {
    name: 'PMON (Process Monitor)',
    shortName: 'PMON',
    family: 'process',
    shape: 'sphere',
    offset: [2.55, 2.05, 0.7],
    size: [0.3, 0, 0],
    description: 'Cleans up after failed user processes of this instance and releases their resources.',
    details: ['Since 12c the listener registration is done by LREG.'],
    related: [],
  },
  cw: {
    name: 'Oracle Clusterware stack (CRS, CSS, EVM)',
    shortName: 'CRS · CSS · EVM',
    family: 'process',
    shape: 'box',
    offset: [0, 0.6, 1.7],
    size: [6.2, 0.45, 0.5],
    color: COLOR.cluster,
    description: 'Clusterware daemons of this node. CRS (crsd) manages resources (database instances, listeners, VIPs, services). CSS (ocssd) manages membership: network heartbeats over the interconnect and disk heartbeats to the voting disks, and evicts unhealthy nodes. EVM (evmd) publishes cluster events (FAN).',
    details: ['CSS misscount: 30 seconds by default (network heartbeat timeout).', 'Check it: crsctl check cluster -all, crsctl stat res -t.'],
    parameters: [P('CSS misscount', 'Seconds a node may miss network heartbeats before it is evicted.', 'crsctl get css misscount')],
    related: ['ic'],
  },
  ic: {
    name: 'Interconnect NIC',
    shortName: 'NIC',
    family: 'container',
    shape: 'box',
    offset: [0, 1.2, -2.6],
    size: [0.7, 0.3, 0.3],
    color: COLOR.network,
    description: 'This node\'s private network interface. CSS network heartbeats and Cache Fusion block transfers leave the node here.',
    details: [],
    related: ['lms', 'cw'],
  },
  vip: {
    name: 'Node VIP',
    shortName: 'VIP',
    family: 'client',
    shape: 'tower',
    offset: [2.3, 0.65, 3.1],
    size: [0.4, 1.3, 0.4],
    color: COLOR.network,
    description: 'A virtual IP address of this node on the public network. When the node fails, Clusterware moves the VIP to a surviving node, where it answers with an immediate error, so clients do not wait for a TCP timeout.',
    details: ['Check it: srvctl status vip -n node1.'],
    related: ['lsnr'],
  },
  lsnr: {
    name: 'Local listener',
    shortName: 'Listener',
    family: 'client',
    shape: 'tower',
    offset: [-2.3, 0.65, 3.1],
    size: [0.4, 1.3, 0.4],
    color: '#c4b5fd',
    description: 'The node listener (on the node VIP). The SCAN listeners redirect clients to it; it then starts the server process on this instance.',
    details: [],
    parameters: [P('LOCAL_LISTENER', 'Address of the node listener the instance registers with (set automatically by the agent).')],
    related: ['vip'],
  },
}

export function racPos(n: RacNodeNo, kind: RacKind): Vec3 {
  const o = RAC_KINDS[kind].offset
  return [RAC_NODE_X[n] + o[0], o[1], o[2]]
}

const NODES: RacNodeNo[] = [1, 2, 3]
export const RAC_VIEWS = ['GV$INSTANCE', 'GV$SESSION', 'GV$GES_ENQUEUE', 'GV$CR_BLOCK_SERVER']

const nodeComponents: OracleComponent[] = NODES.flatMap((n) =>
  (Object.keys(RAC_KINDS) as RacKind[]).map((kind): OracleComponent => {
    const k = RAC_KINDS[kind]
    const short = kind === 'node' ? `node${n} · orcl${n}` : k.shortName
    return {
      id: racId(n, kind),
      name: kind === 'node' ? `node${n} (instance orcl${n})` : `${k.name} · orcl${n}`,
      shortName: short,
      layer: kind === 'vip' || kind === 'lsnr' ? 'client' : 'instance',
      family: k.family,
      shape: k.shape,
      position: racPos(n, kind),
      size: k.size,
      color: k.color ?? COLOR[k.family as keyof typeof COLOR] ?? '#94a3b8',
      description: k.description,
      details: k.details,
      parameters: k.parameters ?? [],
      relatedIds: k.related.map((r) => racId(n, r)),
      labelOffset: k.labelOffset,
      isContainer: k.isContainer,
      module: ['rac'],
    }
  }),
)

const file = (id: string, name: string, shortName: string, position: Vec3, description: string, details: string[], shape: ComponentShape = 'cylinders', size: Vec3 = [0.36, 0.8, 0]): OracleComponent => ({
  id,
  name,
  shortName,
  layer: 'storage',
  family: 'file',
  shape,
  position,
  size,
  color: COLOR.file,
  description,
  details,
  parameters: [],
  relatedIds: [],
  module: ['rac'],
})

export const RAC_STORAGE_Z = -10
export const RAC_SHARED_Z = -13

const sharedComponents: OracleComponent[] = [
  {
    id: 'rac-asm-data',
    name: 'ASM disk group +DATA (shared storage)',
    shortName: 'ASM +DATA',
    layer: 'storage',
    family: 'container',
    shape: 'platform',
    position: [0, 0.08, -11.5],
    size: [33, 0.12, 6.6],
    color: '#35d07f',
    description: 'Shared storage that every node can read and write. It holds ONE database: the data files and control files are shared, and each instance has its own redo thread and its own undo tablespace on it.',
    details: ['Look at it: GV$INSTANCE (THREAD#), DBA_TABLESPACES (UNDOTBS1, UNDOTBS2…), V$LOG (THREAD#).'],
    parameters: [P('THREAD', 'Redo thread used by an instance.', "orcl1.thread=1, orcl2.thread=2"), P('UNDO_TABLESPACE', 'Undo tablespace used by an instance.', "orcl2.undo_tablespace='UNDOTBS2'")],
    relatedIds: [],
    labelOffset: [-15.2, 0.5, -3.0],
    isContainer: true,
    module: ['rac'],
  },
  file('rac-datafiles', 'Data files (shared)', 'Data files', [-3.5, 0.5, RAC_SHARED_Z], 'The data files of the one database, shared by all instances. Any instance can read any block from them.', ['Cache Fusion moves blocks between buffer caches over the interconnect; it does not write them to disk for another instance to read.'], 'cylinders', [0.42, 0.9, 0]),
  file('rac-controlfile', 'Control files (shared)', 'Control files', [3.5, 0.5, RAC_SHARED_Z], 'The control files are shared by all instances and record, among other things, every redo thread.', [], 'cylinder', [0.34, 0.8, 0]),
  ...NODES.flatMap((n) => [
    file(`rac-redo${n}`, `Redo thread ${n} (online redo logs of orcl${n})`, `Thread ${n}`, [RAC_NODE_X[n] - 2.2, 0.5, RAC_STORAGE_Z], `Online redo log groups of redo thread ${n}, written only by instance orcl${n}'s LGWR. If orcl${n} fails, a surviving instance reads THIS thread to recover it.`, ['Look at it: SELECT thread#, group#, status FROM v$log.']),
    file(`rac-undo${n}`, `UNDOTBS${n} (undo tablespace of orcl${n})`, `UNDOTBS${n}`, [RAC_NODE_X[n] + 2.2, 0.5, RAC_STORAGE_Z], `The undo tablespace used by instance orcl${n}. Other instances can read it (for consistent reads) and, after a failure, a surviving instance uses it to roll back orcl${n}'s uncommitted transactions.`, []),
  ]),
  {
    id: 'rac-asm-crs',
    name: 'ASM disk group +CRS (voting disks and OCR)',
    shortName: 'ASM +CRS',
    layer: 'storage',
    family: 'container',
    shape: 'platform',
    position: [-23.5, 0.08, -11.5],
    size: [7, 0.12, 5],
    color: '#f472b6',
    description: 'A small disk group for the Clusterware files: the voting disks and the Oracle Cluster Registry (OCR).',
    details: [],
    parameters: [],
    relatedIds: ['rac-votedisk', 'rac-ocr'],
    labelOffset: [0, 0.5, 2.7],
    isContainer: true,
    module: ['rac'],
  },
  { ...file('rac-votedisk', 'Voting disks (3)', 'Voting disks', [-25.2, 0.5, -11.5], 'Every node writes a disk heartbeat to the voting disks. When nodes cannot talk over the interconnect (split brain), the voting disks decide which sub-cluster survives: the larger one; on a tie, the one with the lowest node number.', ['Check them: crsctl query css votedisk.']), color: '#f472b6' },
  { ...file('rac-ocr', 'Oracle Cluster Registry (OCR)', 'OCR', [-21.8, 0.5, -11.5], 'The cluster configuration: nodes, databases, instances, services, VIPs, SCAN and their dependencies, read by CRS.', ['Check it: ocrcheck.'], 'cylinder', [0.34, 0.8, 0]), color: '#f472b6' },
  {
    id: 'rac-interconnect',
    name: 'Private interconnect',
    shortName: 'Private interconnect',
    layer: 'instance',
    family: 'container',
    shape: 'box',
    position: [-6, 1.2, -6.2],
    size: [2.4, 0.5, 1],
    color: COLOR.network,
    description: 'A private, dedicated network (a switch) between the nodes. It carries the CSS network heartbeats and the Cache Fusion block and message traffic. It should be fast, low latency and redundant.',
    details: ['Look at it: GV$CLUSTER_INTERCONNECTS, oifcfg getif.', 'If it fails, nodes miss network heartbeats and CSS evicts nodes after misscount.'],
    parameters: [P('CLUSTER_INTERCONNECTS', 'Overrides the interconnect interface the instance uses (normally taken from the OCR).')],
    relatedIds: ['rac-n1-ic', 'rac-n2-ic'],
    labelOffset: [0, 0.8, -0.2],
    module: ['rac'],
  },
  {
    id: 'rac-public',
    name: 'Public network',
    shortName: 'Public network',
    layer: 'client',
    family: 'container',
    shape: 'box',
    position: [-4, 0.35, 7],
    size: [2.4, 0.4, 1],
    color: '#a78bfa',
    description: 'The client network. Each node has a public IP and a VIP on it; the 3 SCAN VIPs with their SCAN listeners are also on it.',
    details: [],
    parameters: [],
    relatedIds: ['rac-n1-vip', 'rac-n2-vip'],
    labelOffset: [0, 0.75, 0.6],
    module: ['rac'],
  },
  ...[1, 2, 3].map(
    (i): OracleComponent => ({
      id: `rac-scan${i}`,
      name: `SCAN listener LISTENER_SCAN${i} (SCAN VIP 10.10.0.5${i})`,
      shortName: `SCAN${i}`,
      layer: 'client',
      family: 'client',
      shape: 'tower',
      position: [-11 + i * 4, 0.8, 10.5],
      size: [0.5, 1.6, 0.5],
      color: '#e879f9',
      description: 'One of the three SCAN listeners, each on its own SCAN VIP and running on some node. It knows which instances offer each service and how loaded they are, and REDIRECTS the client to the local listener of the best node.',
      details: ['The SCAN name resolves (DNS or GNS) to 3 IP addresses in round-robin.', 'Check them: srvctl status scan_listener, srvctl config scan.'],
      parameters: [P('REMOTE_LISTENER', 'The SCAN address every instance registers its services and load with.', "remote_listener='rac-scan.example.com:1521'")],
      relatedIds: ['rac-dns'],
      module: ['rac'],
    }),
  ),
  {
    id: 'rac-dns',
    name: 'DNS: rac-scan.example.com',
    shortName: 'DNS',
    layer: 'client',
    family: 'client',
    shape: 'box',
    position: [-17.5, 1.4, 11],
    size: [2.6, 1.4, 0.25],
    color: '#fbbf24',
    description: 'The DNS server resolves the single SCAN name to 3 IP addresses (round-robin). Clients only ever need the SCAN name, however many nodes the cluster has.',
    details: ['rac-scan.example.com → 10.10.0.51, 10.10.0.52, 10.10.0.53'],
    parameters: [],
    relatedIds: ['rac-scan1', 'rac-scan2', 'rac-scan3'],
    labelOffset: [0, 1.25, 0],
    module: ['rac'],
  },
  {
    id: 'rac-clients',
    name: 'Application clients',
    shortName: 'Clients',
    layer: 'client',
    family: 'client',
    shape: 'laptop',
    position: [-4, 0.8, 15],
    size: [1, 0.6, 0.6],
    color: COLOR.client,
    description: 'Application servers and users. They connect with the SCAN name and a SERVICE name (for example OLTP or REPORTS), never to a node name. With FAN plus TAF or Application Continuity, they reconnect automatically when a node fails.',
    details: ['Connect string: //rac-scan.example.com:1521/OLTP'],
    parameters: [],
    relatedIds: ['rac-dns', 'rac-scan1'],
    module: ['rac'],
  },
]

export const racComponents: OracleComponent[] = [...nodeComponents, ...sharedComponents]

/** Parse 'rac-n2-lms' → node 2 / kind lms; 'rac-redo1' → node 1 file. */
export function parseRacId(id: string): { node: RacNodeNo; kind: RacKind | 'redo' | 'undo' } | null {
  let m = /^rac-n([123])(?:-(\w+))?$/.exec(id)
  if (m) return { node: Number(m[1]) as RacNodeNo, kind: (m[2] ?? 'node') as RacKind }
  m = /^rac-(redo|undo)([123])$/.exec(id)
  if (m) return { node: Number(m[2]) as RacNodeNo, kind: m[1] as 'redo' | 'undo' }
  return null
}

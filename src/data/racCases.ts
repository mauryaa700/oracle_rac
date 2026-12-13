import type { Case, CaseState } from '../engine/caseTypes'
import { createRacState, replayRac, upNodes, type RacState } from '../simulation/racSimulator'
import type { CameraTarget } from '../types'

/**
 * RAC troubleshooting cases (module 'rac'). Each starts from a RAC simulator state built with
 * the same actions the Learn scenarios use; the state keeps running while the student
 * investigates. Log lines are simulated, in the format of the Clusterware alert log.
 */

const RAC_VIEW = { position: [-6, 30, 26], lookAt: [-6, 1, -4] } satisfies CameraTarget
const racOf = (s: CaseState): RacState => s.rac!
const clean = (s: RacState): RacState => ({ ...s, events: [] })
const fmt = (n: number) => Math.round(n).toLocaleString('en-US')

// ═════════════════════════════ RAC-A: hot index block ═════════════════════════════

const racA = clean(
  replayRac(createRacState({ nodes: 2, txPerSec: 400 }), [
    { type: 'addClients', count: 8, service: 'OLTP' },
    { type: 'createService', name: 'ORDERS', preferred: [1, 2], available: [] },
    { type: 'addClients', count: 12, service: 'ORDERS' },
    { type: 'setWorkload', workload: 'hot' },
    { type: 'tick', seconds: 120 },
  ]),
)

const caseRacA: Case = {
  id: 'rac-slower-after-node2',
  title: 'App got slower after adding node 2',
  difficulty: 'Intermediate',
  relatedModule: 'rac',
  symptom: {
    reporter: 'Order-entry product owner',
    time: '10:25 AM',
    message:
      'We moved the order-entry database to a two-node RAC last weekend to get MORE capacity. Since Monday, placing an order takes about three times longer at peak, and the ORDERS service now runs on both nodes. On the old single server it was fine.',
  },
  clockStart: '2026-12-16 10:25:00',
  scene: { hostScenarioId: 'rac-tour', camera: RAC_VIEW },
  initialState: { rac: racA },
  sessions: [
    { key: 'o1', sid: 812, serial: 4410, username: 'ORDERS_APP', program: 'order-api (JDBC) @orcl1', machine: 'appsrv01', component: 'rac-clients', status: 'ACTIVE', event: 'gc buffer busy acquire', waitClass: 'Cluster', secondsInWait: 0, cpuPct: 6, sqlId: '7hq2fm1k0zx4d', sqlText: 'INSERT INTO orders (order_id, customer_id, amount, created) VALUES (orders_seq.NEXTVAL, :1, :2, SYSDATE)' },
    { key: 'o2', sid: 455, serial: 120, username: 'ORDERS_APP', program: 'order-api (JDBC) @orcl2', machine: 'appsrv02', component: 'rac-clients', status: 'ACTIVE', event: 'gc buffer busy release', waitClass: 'Cluster', secondsInWait: 0, cpuPct: 5, sqlId: '7hq2fm1k0zx4d', sqlText: 'INSERT INTO orders (order_id, customer_id, amount, created) VALUES (orders_seq.NEXTVAL, :1, :2, SYSDATE)' },
    { key: 'o3', sid: 470, serial: 77, username: 'ORDERS_APP', program: 'order-api (JDBC) @orcl2', machine: 'appsrv02', component: 'rac-clients', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 1, cpuPct: 0 },
  ],
  data: {
    alertLog: ['2026-12-16T08:00:01.004000+00:00', 'Thread 1 advanced to log sequence 9142 (LGWR switch)', '2026-12-16T09:41:17.551000+00:00', 'Thread 1 advanced to log sequence 9143 (LGWR switch)'],
    sysmetric: [
      { name: 'Host CPU Utilization (%)', value: 34, unit: '% Busy/(Idle+Busy)' },
      { name: 'Average Active Sessions', value: 11.4, unit: 'Active Sessions' },
      { name: 'Global Cache Average CR Get Time', value: 0.3, unit: 'CentiSeconds Per Get' },
      { name: 'Global Cache Average Current Get Time', value: 0.4, unit: 'CentiSeconds Per Get' },
    ],
  },
  inspectables: {
    'rac-n1-bc': (s) => ({
      title: 'Buffer cache · orcl1',
      subtitle: 'Hottest block in the global cache',
      rows: [
        ['Hottest block', 'ORDERS_APP.ORDERS_PK, file 7 block 88231 (right-most leaf)'],
        ['Current owner', 'changes between orcl1 and orcl2 several hundred times per second'],
        ['gc current blocks received/s', fmt(racOf(s).rates.icBlocks / 2)],
      ],
      clues: ['ra-leaf'],
      tone: 'warning',
    }),
    'rac-n2-bc': (s) => ({
      title: 'Buffer cache · orcl2',
      rows: [
        ['Hottest block', 'ORDERS_APP.ORDERS_PK, file 7 block 88231 (right-most leaf)'],
        ['gc current blocks received/s', fmt(racOf(s).rates.icBlocks / 2)],
      ],
      clues: ['ra-leaf'],
      tone: 'warning',
    }),
    'rac-n1-sp': {
      title: 'Shared pool · dictionary (orcl1)',
      subtitle: 'Sequence used by the INSERT',
      rows: [
        ['Sequence', 'ORDERS_APP.ORDERS_SEQ'],
        ['Definition', 'INCREMENT BY 1 CACHE 20 ORDER (copied from the old single-instance database)'],
        ['Used by', 'ORDERS.ORDER_ID, the primary key (index ORDERS_PK, normal B-tree)'],
      ],
      clues: ['ra-seq'],
      tone: 'warning',
    },
    'rac-interconnect': {
      title: 'Private interconnect',
      rows: [
        ['Link', '2 × 25 Gb/s, bonded, dedicated VLAN'],
        ['Errors / drops', '0 / 0 since the weekend'],
        ['Round trip', '≈ 0.1 ms'],
        ['Utilisation at peak', '18 %'],
      ],
      clues: ['ra-ic'],
    },
    'rac-n2-node': { title: 'node2', rows: [['CPU at peak', '33 %'], ['Memory', '512 GB, 61 % used'], ['Same hardware as node1', 'yes']], clues: ['ra-node2'] },
    'rac-n1-lms': { title: 'LMS0 · orcl1', rows: [['CPU', '22 % of one core'], ['Priority', 'real-time'], ['Status', 'healthy']] },
    'rac-n2-lms': { title: 'LMS0 · orcl2', rows: [['CPU', '24 % of one core'], ['Priority', 'real-time'], ['Status', 'healthy']] },
  },
  consoleQueries: {
    'gv$system_event': { clues: ['ra-waits'] },
    'v$system_event': { clues: ['ra-waits'] },
    'gv$session': { rowClues: [{ clue: 'ra-sessions', column: 'EVENT', equals: 'gc buffer busy acquire' }] },
    'v$session': { rowClues: [{ clue: 'ra-sessions', column: 'EVENT', equals: 'gc buffer busy acquire' }] },
    'gv$sysstat': { clues: ['ra-transfers'] },
    'gv$cr_block_server': { clues: ['ra-transfers'] },
    'gv$ges_enqueue': { clues: ['ra-leaf'] },
  },
  clues: [
    { id: 'ra-waits', text: 'GV$SYSTEM_EVENT: "gc buffer busy acquire" and "gc buffer busy release" are the top waits on both instances, with "gc current block 2-way" behind them.', isKey: true, isRedHerring: false },
    { id: 'ra-leaf', text: 'Nearly all the global cache activity is on one block: the right-most leaf block of ORDERS_PK.', isKey: true, isRedHerring: false },
    { id: 'ra-seq', text: 'ORDERS_SEQ is CACHE 20 ORDER, and both instances run the same INSERT with orders_seq.NEXTVAL.', isKey: true, isRedHerring: false },
    { id: 'ra-sessions', text: 'Order-entry sessions on both instances are waiting on gc buffer busy events while inserting.', isKey: false, isRedHerring: false },
    { id: 'ra-transfers', text: 'Hundreds of current blocks per second are shipped between orcl1 and orcl2.', isKey: false, isRedHerring: false },
    { id: 'ra-ic', text: 'The interconnect is healthy: no errors, about 0.1 ms round trip, 18 % used.', isKey: false, isRedHerring: true },
    { id: 'ra-node2', text: 'node2 has the same hardware as node1 and is only 33 % busy.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Both instances insert increasing keys into the same right-most ORDERS_PK leaf block (sequence ORDER, small cache), so the block ping-pongs between them: gc buffer busy waits' },
    { id: 'd2', text: 'The interconnect is too slow for two nodes' },
    { id: 'd3', text: 'node2 is a weaker server than node1' },
    { id: 'd4', text: 'The ORDERS table is missing an index' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Remove the shared hot spot: ALTER SEQUENCE orders_seq CACHE 1000 NOORDER, or rebuild ORDERS_PK as a reverse key or hash-partitioned index, or run the ORDERS service on one instance (service affinity)' },
    { id: 'f2', text: 'Upgrade the interconnect to 100 Gb/s' },
    { id: 'f3', text: 'Shut down node2 and go back to one instance' },
    { id: 'f4', text: 'Double the buffer cache on both instances' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Review the schema for RAC before migrating: sequences with a large CACHE and NOORDER, no single right-growing hot index for multi-instance inserts (or partition the work by service), and load-test with all nodes' },
    { id: 'p2', text: 'Always buy the fastest interconnect available' },
    { id: 'p3', text: 'Never run a service on more than one instance' },
    { id: 'p4', text: 'Set the sequences to NOCACHE' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'In RAC, start with the cluster wait events: which "gc" events are at the top in GV$SYSTEM_EVENT?',
    'gc buffer busy waits usually mean many sessions on several instances want the SAME block. Which block is it? Look at the buffer caches.',
    'What decides where a new ORDER_ID goes in the primary key index? Check how the sequence is defined (click the shared pool).',
  ],
  parSteps: 4,
  replayScenarioId: 'rac-hotblock',
  explanation:
    "Nothing is broken in the cluster: the interconnect is healthy and node2 is not overloaded. The problem is the application design meeting RAC. Every order gets ORDER_ID from ORDERS_SEQ (CACHE 20 ORDER, kept from the single-instance database), so consecutive keys from both instances go into the same right-most leaf block of ORDERS_PK. Each insert needs the current version of that block in exclusive mode, so it bounces between orcl1 and orcl2 hundreds of times per second, and sessions queue behind it with 'gc buffer busy acquire/release'. Give each instance its own key range (CACHE 1000 NOORDER), spread the inserts (reverse key or hash-partitioned index), or keep the insert workload on one instance with a service. A faster interconnect would only make the ping-pong slightly faster.",
  dbaSql: [
    "SELECT inst_id, event, total_waits, average_wait FROM gv$system_event WHERE event LIKE 'gc%' ORDER BY time_waited DESC;",
    "SELECT owner, object_name, statistic_name, value FROM gv$segment_statistics WHERE statistic_name LIKE 'gc buffer busy' ORDER BY value DESC;",
    "SELECT sequence_name, cache_size, order_flag FROM dba_sequences WHERE sequence_owner = 'ORDERS_APP';",
    'ALTER SEQUENCE orders_app.orders_seq CACHE 1000 NOORDER;',
  ],
}

// ═════════════════════════════ RAC-B: nightly evictions ═════════════════════════════

const racB0 = replayRac(createRacState({ nodes: 2, workload: 'own' }), [
  { type: 'addClients', count: 6, service: 'OLTP' },
  { type: 'addClients', count: 4, service: 'REPORTS' },
  { type: 'cutInterconnect', node: 2 },
  { type: 'tick', seconds: 35 },
  { type: 'restoreInterconnect', node: 2 },
  { type: 'tick', seconds: 70 },
  { type: 'relocateService', name: 'REPORTS', from: 1, to: 2 },
  { type: 'tick', seconds: 5 },
])
const racB = clean(racB0)

const caseRacB: Case = {
  id: 'rac-node2-reboots-night',
  title: 'Node 2 keeps rebooting at night',
  difficulty: 'Advanced',
  relatedModule: 'rac',
  symptom: {
    reporter: 'Night operations',
    time: '07:40 AM',
    message:
      'For the third night this week, node2 of the production cluster rebooted by itself between 1 and 3 AM. The batch jobs on it failed and had to be rerun. By morning everything is up again. The server team says the hardware checks are green, but they did notice node2 uses a lot of memory at night.',
  },
  clockStart: '2026-12-17 07:40:00',
  scene: { hostScenarioId: 'rac-tour', camera: RAC_VIEW },
  initialState: { rac: racB },
  sessions: [
    { key: 'b1', sid: 230, serial: 9110, username: 'BATCH', program: 'nightly_settlement (rerun)', machine: 'batch01', component: 'rac-clients', status: 'ACTIVE', event: 'db file sequential read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 31 },
    { key: 'b2', sid: 118, serial: 402, username: 'APP', program: 'order-api (JDBC)', machine: 'appsrv01', component: 'rac-clients', status: 'INACTIVE', event: 'SQL*Net message from client', waitClass: 'Idle', secondsInWait: 3, cpuPct: 0 },
  ],
  data: {
    alertLog: [
      '-- Clusterware alert log on node1 (simulated) --',
      '2026-12-17 01:00:02.117 [CRSD(3311)]CRS-2772: Server node2 has been assigned to pool ora.orcl. (no change)',
      '2026-12-17 01:11:59.204 [OCSSD(4123)]CRS-1612: Network communication with node node2 (2) has been missing for 50% of the timeout interval.  If this persists, removal of this node from cluster will occur in 14.340 seconds',
      '2026-12-17 01:12:06.410 [OCSSD(4123)]CRS-1611: Network communication with node node2 (2) has been missing for 75% of the timeout interval.  If this persists, removal of this node from cluster will occur in 7.130 seconds',
      '2026-12-17 01:12:10.902 [OCSSD(4123)]CRS-1610: Network communication with node node2 (2) has been missing for 90% of the timeout interval.  If this persists, removal of this node from cluster will occur in 2.640 seconds',
      '2026-12-17 01:12:13.551 [OCSSD(4123)]CRS-1607: Node node2 is being evicted in cluster incarnation 612937455; details at (:CSSNM00007:) in /u01/app/grid/diag/crs/node1/crs/trace/ocssd.trc.',
      '2026-12-17 01:12:16.038 [OCSSD(4123)]CRS-1601: CSSD Reconfiguration complete. Active nodes are node1 .',
      '2026-12-17 01:12:17.220 [CRSD(3311)]CRS-2773: Server node2 has been removed from pool ora.orcl.',
      '-- Database alert log, orcl1 --',
      '2026-12-17T01:12:18.441000+00:00',
      'Reconfiguration started (old inc 18, new inc 20)',
      'Instance recovery: looking for dead threads',
      'Thread 2: Recovery starting at checkpoint rba (logseq 4410 block 81920), scn 0x0000000002f1a3c8',
      'Completed instance recovery at',
      '2026-12-17 01:16:52.880 [OCSSD(4123)]CRS-1601: CSSD Reconfiguration complete. Active nodes are node1 node2 .',
    ],
    traceFile: {
      name: 'ocssd.trc (node2, simulated excerpt) + /var/log/messages',
      lines: [
        '2026-12-17 01:11:44.090 :    CSSD:1834:  [     INFO] clssnmvDHBValidateNcopy: node 1, node1, has a disk HB, but no network HB, DHB has rcfg 612937454',
        '2026-12-17 01:11:59.311 :    CSSD:1834:  [  WARNING] clssnmPollingThread: node node1 (1) at 50% heartbeat fatal, removal in 14.3 seconds',
        '2026-12-17 01:12:13.602 :    CSSD:1834:  [    ERROR] clssnmrRemoveNode: node 2, node2, is being evicted (member kill)',
        '--- /var/log/messages (node2) ---',
        'Dec 17 01:00:05 node2 rman-nfs-backup[88121]: starting level 0 copy to backup-nas:/export/rman over eth1',
        'Dec 17 01:11:31 node2 kernel: ixgbe 0000:3b:00.1 eth1: NIC Link is Down',
        'Dec 17 01:11:34 node2 kernel: ixgbe 0000:3b:00.1 eth1: NIC Link is Up 10 Gbps, Flow Control: None',
        'Dec 17 01:11:40 node2 kernel: ixgbe 0000:3b:00.1 eth1: rx_missed_errors: 184233, rx_crc_errors: 9182',
      ],
    },
    sysmetric: [
      { name: 'Host CPU Utilization (%)', value: 22, unit: '% Busy/(Idle+Busy)' },
      { name: 'Average Active Sessions', value: 2.1, unit: 'Active Sessions' },
    ],
  },
  inspectables: {
    'rac-n2-ic': {
      title: 'node2 · eth1 (private interconnect NIC)',
      subtitle: 'ethtool -S eth1 / ip -s link (simulated)',
      rows: [
        ['Speed', '10 Gb/s, single NIC (no bonding / HAIP)'],
        ['rx_missed_errors', '184,233 (all between 01:00 and 03:30)'],
        ['rx_crc_errors', '9,182'],
        ['Link down events', '01:11:31 Mon, 02:46:10 Wed, 01:11:31 today'],
        ['Peak traffic', '9.7 Gb/s from 01:00 to 03:30'],
      ],
      clues: ['rb-nic'],
      tone: 'warning',
    },
    'rac-interconnect': {
      title: 'Interconnect switch / VLAN 30',
      rows: [
        ['Members', 'node1 eth1, node2 eth1, backup-nas (added in October)'],
        ['Traffic 01:00–03:30', 'RMAN backup copies to backup-nas: ~9 Gb/s'],
        ['Port to node2', 'CRC errors increasing'],
      ],
      clues: ['rb-shared'],
      tone: 'warning',
    },
    'rac-n2-cw': {
      title: 'Clusterware · node2 (CRS, CSS, EVM)',
      rows: [
        ['Evictions this week', '3 (Mon 01:12, Wed 02:46, today 01:12)'],
        ['Reason (CSS)', 'missing network heartbeat; disk heartbeat present'],
        ['misscount', '30 s (default)'],
      ],
      clues: ['rb-times'],
    },
    'rac-votedisk': { title: 'Voting disks (+CRS)', rows: [['Status', '3 × ONLINE'], ['Disk heartbeats from node2', 'continuous, also during the evictions'], ['I/O latency', '< 2 ms']], clues: ['rb-diskhb'] },
    'rac-n2-sga': {
      title: 'node2 memory',
      rows: [
        ['Physical memory', '384 GB'],
        ['Used at 02:00', '93 % (mostly Linux page cache from the backup reads)'],
        ['Swap used', '0'],
        ['HugePages for the SGA', 'configured, all in use'],
      ],
      clues: ['rb-mem'],
    },
    'rac-n2-node': (s) => ({ title: 'node2', rows: [['State now', upNodes(racOf(s)).some((n) => n.id === 2) ? 'UP, instance orcl2 open' : 'not in the cluster'], ['Uptime', '6 h 28 min'], ['Hardware diagnostics', 'no faults']] }),
  },
  consoleQueries: {
    alert: { clues: ['rb-crs'] },
    trace: { clues: ['rb-diskhb', 'rb-nic'] },
    cluster: { clues: ['rb-healthy'] },
    'gv$cluster_interconnects': { clues: ['rb-ifname'] },
  },
  clues: [
    { id: 'rb-crs', text: 'Clusterware alert log: CRS-1612/1611/1610 "network communication with node node2 missing", then CRS-1607 "node node2 is being evicted" at 01:12.', isKey: true, isRedHerring: false },
    { id: 'rb-nic', text: 'node2 eth1 (the interconnect NIC) logs link down/up and thousands of rx errors, only between 01:00 and 03:30.', isKey: true, isRedHerring: false },
    { id: 'rb-shared', text: 'The interconnect VLAN also carries the nightly RMAN backup copies to backup-nas (~9 Gb/s on a 10 Gb/s NIC).', isKey: true, isRedHerring: false },
    { id: 'rb-diskhb', text: 'CSS on node2: "has a disk HB, but no network HB": the voting disks were reachable the whole time.', isKey: false, isRedHerring: false },
    { id: 'rb-times', text: 'All three evictions happened during the backup window, each time after a missing network heartbeat.', isKey: false, isRedHerring: false },
    { id: 'rb-healthy', text: 'Right now both nodes are up and every cluster resource is ONLINE.', isKey: false, isRedHerring: false },
    { id: 'rb-ifname', text: 'GV$CLUSTER_INTERCONNECTS: both instances use eth1 as their only interconnect interface.', isKey: false, isRedHerring: false },
    { id: 'rb-mem', text: 'node2 memory is 93 % used at night, but mostly page cache, with no swapping.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'Backup traffic on the shared interconnect NIC causes errors and dropped packets, node2 misses network heartbeats, and CSS evicts it after misscount' },
    { id: 'd2', text: 'node2 runs out of memory at night and the OS reboots it' },
    { id: 'd3', text: 'The voting disks are too slow, so node2 misses disk heartbeats' },
    { id: 'd4', text: 'A database bug crashes instance orcl2 every night' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Move the backup traffic to its own network and NIC, and replace or fix node2\'s faulty interconnect NIC' },
    { id: 'f2', text: 'Raise CSS misscount to 600 seconds so node2 is not evicted' },
    { id: 'f3', text: 'Add memory to node2' },
    { id: 'f4', text: 'Stop taking backups' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'Keep the private interconnect dedicated and redundant (two NICs with HAIP or bonding, separate switches) and monitor its errors and utilisation' },
    { id: 'p2', text: 'Reboot node2 every evening before the backup' },
    { id: 'p3', text: 'Run the cluster with one node at night' },
    { id: 'p4', text: 'Put the voting disks on the NAS' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'An eviction is decided by CSS. Read the Clusterware alert log: which heartbeat was missing, network or disk?',
    'The evictions only happen at night. What else uses the network at that time? Inspect the interconnect and node2\'s NIC.',
    'Memory use looks scary, but does anything in the logs say the OS killed the node for memory? Follow the CSS messages instead.',
  ],
  parSteps: 5,
  replayScenarioId: 'rac-replay-nic',
  explanation:
    "The Clusterware alert log tells the story: CSS on node1 lost NETWORK heartbeats from node2 (CRS-1612, 1611, 1610) while the DISK heartbeats continued, and evicted node2 when misscount (30 s) expired (CRS-1607). With two equal halves, the node with the lowest number survives, so node2 is the one that reboots. The network problem only exists at night because the RMAN backup copies to a NAS that was put on the interconnect VLAN, saturating node2's single 10 Gb/s eth1 and exposing a NIC that already logs CRC errors. Memory use is high only because of page cache from the backup, and nothing was swapped or killed. Move the backup to its own network, fix the NIC, and make the interconnect dedicated and redundant. Raising misscount would only hide the problem and slow down real failure detection.",
  dbaSql: [
    'crsctl stat res -t',
    'olsnodes -n -s',
    'oifcfg getif',
    'SELECT inst_id, name, ip_address, is_public, source FROM gv$cluster_interconnects;',
    'grep -E "CRS-16(07|10|11|12)" $ORACLE_BASE/diag/crs/*/crs/trace/alert.log',
  ],
}

// ═════════════════════════════ RAC-C: connections hang after a node failure ═════════════════════════════

const racC = clean(
  replayRac(createRacState({ nodes: 2, workload: 'own' }), [
    { type: 'addClients', count: 8, service: 'OLTP', via: 'host', host: 1, failover: false, user: 'SHOP_APP' },
    { type: 'addClients', count: 4, service: 'REPORTS', user: 'BI' },
    { type: 'killNode', node: 1 },
    { type: 'tick', seconds: 60 },
  ]),
)

const caseRacC: Case = {
  id: 'rac-connections-lost',
  title: 'Users lose connections for minutes when a node fails',
  difficulty: 'Beginner',
  relatedModule: 'rac',
  symptom: {
    reporter: 'Web shop support',
    time: '2:14 PM',
    message:
      'node1 of the RAC lost power at 2:05 PM (the data centre team is on it). The DBA says the database stayed open on node2, but our web shop has been showing errors and spinning pages for about 9 minutes now. Isn\'t RAC supposed to fail over?',
  },
  clockStart: '2026-12-18 14:14:00',
  scene: { hostScenarioId: 'rac-tour', camera: RAC_VIEW },
  initialState: { rac: racC },
  sessions: [
    { key: 'w2', sid: 301, serial: 18, username: 'BI', program: 'reports (JDBC) via SCAN', machine: 'bisrv01', component: 'rac-clients', status: 'ACTIVE', event: 'db file scattered read', waitClass: 'User I/O', secondsInWait: 0, cpuPct: 14 },
  ],
  data: {
    alertLog: [
      '-- Database alert log, orcl2 --',
      '2026-12-18T14:05:37.112000+00:00',
      'Reconfiguration started (old inc 6, new inc 8)',
      'Global Resource Directory frozen',
      'Communication channels reestablished',
      'Global Resource Directory partially frozen for domain action',
      'Instance recovery: looking for dead threads',
      'Thread 1: Recovery starting at checkpoint rba (logseq 2210 block 40960), scn 0x0000000000b71e2a',
      'Completed instance recovery at',
      '2026-12-18T14:05:49.870000+00:00',
      'Reconfiguration complete (total time 12.6 secs)',
    ],
    traceFile: {
      name: 'webshop application log (websrv01, simulated)',
      lines: [
        '14:05:31 INFO  pool: 40 connections open to jdbc:oracle:thin:@node1:1521/orcl',
        '14:05:36 WARN  request /checkout still waiting for the database (5 s)',
        '14:09:02 WARN  pool: 38 requests waiting for a connection',
        '14:13:22 ERROR java.sql.SQLRecoverableException: IO Error: Socket read timed out',
        '14:13:23 ERROR pool: reconnecting to jdbc:oracle:thin:@node1:1521/orcl … ORA-12170: TNS:Connect timeout occurred',
        '(no ONS / FAN configuration found; TAF not configured)',
      ],
    },
  },
  inspectables: {
    'rac-clients': {
      title: 'Web shop application servers',
      subtitle: 'Connection settings',
      rows: [
        ['Connect string', 'jdbc:oracle:thin:@node1:1521/orcl'],
        ['Address', 'node1 physical host name (not the SCAN name, not a VIP)'],
        ['Service', 'orcl (the default database service, not OLTP)'],
        ['FAN / ONS', 'not configured'],
        ['TAF / Application Continuity', 'not configured'],
      ],
      clues: ['rc-connstr', 'rc-nofan'],
      tone: 'warning',
    },
    'rac-n1-vip': (s) => ({
      title: 'node1-vip',
      rows: [
        ['Running on', `node${racOf(s).nodes[0].vipHost ?? '?'} (failed over at 14:05:50)`],
        ['Behaviour', 'answers connection attempts with an immediate error (RST)'],
        ['Used by the web shop?', 'no: it connects to node1\'s physical address'],
      ],
      clues: ['rc-vip'],
    }),
    'rac-scan1': { title: 'SCAN listener LISTENER_SCAN1', rows: [['Status', 'running'], ['Connections from websrv01 today', '0'], ['Connections from bisrv01 (reports)', '214']], clues: ['rc-noscan'] },
    'rac-n2-node': { title: 'node2 · orcl2', rows: [['Instance', 'OPEN the whole time'], ['Recovered orcl1', '14:05:37 → 14:05:50 (12.6 s)'], ['Services', 'OLTP relocated here at 14:05:50']], clues: ['rc-dbok'] },
    'rac-public': { title: 'Public network switch', rows: [['14:05:31', 'port to node1 down (power loss)'], ['Other ports', 'no errors']], clues: ['rc-port'] },
  },
  consoleQueries: {
    cluster: { clues: ['rc-dbok'] },
    'gv$instance': { clues: ['rc-dbok'] },
    alert: { clues: ['rc-recovered'] },
    trace: { clues: ['rc-timeout'] },
  },
  clues: [
    { id: 'rc-connstr', text: 'The web shop connects to jdbc:oracle:thin:@node1:1521/orcl: node1\'s host name, not the SCAN name or a service.', isKey: true, isRedHerring: false },
    { id: 'rc-nofan', text: 'No FAN (ONS) and no TAF / Application Continuity are configured on the web shop.', isKey: true, isRedHerring: false },
    { id: 'rc-timeout', text: 'Application log: requests hung from 14:05 and failed at 14:13 with "Socket read timed out", then ORA-12170 when reconnecting to node1.', isKey: true, isRedHerring: false },
    { id: 'rc-dbok', text: 'orcl2 has been open throughout; only orcl1 is down.', isKey: false, isRedHerring: false },
    { id: 'rc-recovered', text: 'orcl2 alert log: reconfiguration and instance recovery of thread 1 finished at 14:05:50, 12.6 s after the failure.', isKey: false, isRedHerring: false },
    { id: 'rc-vip', text: 'node1-vip failed over to node2 as designed, but the web shop does not use it.', isKey: false, isRedHerring: false },
    { id: 'rc-noscan', text: 'The SCAN listeners never see the web shop; the reports server, which uses SCAN, kept working.', isKey: false, isRedHerring: false },
    { id: 'rc-port', text: 'The public switch logged node1\'s port going down at 14:05.', isKey: false, isRedHerring: true },
  ],
  diagnosisOptions: [
    { id: 'd1', text: 'The web shop connects to node1\'s host name without SCAN, services, FAN or TAF, so its sockets wait for TCP timeouts and it keeps retrying the dead node' },
    { id: 'd2', text: 'Instance recovery on node2 took 9 minutes' },
    { id: 'd3', text: 'The SCAN listeners were down' },
    { id: 'd4', text: 'The public network switch failed' },
  ],
  correctDiagnosisId: 'd1',
  fixOptions: [
    { id: 'f1', text: 'Connect with the SCAN name and a service (OLTP: preferred orcl1, available orcl2), enable FAN on the client (ONS / UCP) and TAF or Application Continuity' },
    { id: 'f2', text: 'Increase CSS misscount so node1 is evicted later' },
    { id: 'f3', text: 'Restart the SCAN listeners' },
    { id: 'f4', text: 'Point the connect string at node2 instead' },
  ],
  correctFixId: 'f1',
  preventionOptions: [
    { id: 'p1', text: 'A connection standard for every application (SCAN + service + FAN, TAF/AC where possible) and regular failover tests that include the application' },
    { id: 'p2', text: 'Buy redundant power supplies so nodes never fail' },
    { id: 'p3', text: 'Run the web shop against a single-instance database' },
    { id: 'p4', text: 'Lower the TCP timeout on the database servers only' },
  ],
  correctPreventionId: 'p1',
  hints: [
    'The database side recovered quickly. How long did orcl2 take? Check the alert log.',
    'So where did the 9 minutes go? Look at how the web shop connects: click the clients.',
    'What tells a client immediately that a node is gone, and what lets it reconnect elsewhere automatically?',
  ],
  parSteps: 4,
  replayScenarioId: 'rac-replay-host',
  explanation:
    "RAC did its part: CSS evicted node1, orcl2 recovered thread 1 in about 13 seconds, node1's VIP moved to node2 and the OLTP service was relocated. The web shop never benefited because it connects to node1's physical host name with the default service: its open sockets simply waited for TCP timeouts, and its reconnects kept going to the dead host (ORA-12170). It uses neither the VIP, nor SCAN, nor FAN, so nothing told it that node1 was gone. Connecting through the SCAN name to a service with failover settings, with FAN enabled on the client and TAF or Application Continuity, turns the same failure into a few seconds of reconnects, exactly as the reports server experienced.",
  dbaSql: [
    'srvctl status database -d orcl',
    'srvctl status service -d orcl',
    'srvctl config service -d orcl -s OLTP',
    'srvctl modify service -db orcl -service OLTP -failovertype SELECT -failovermethod BASIC -notification TRUE',
  ],
}

export const racCases: Case[] = [caseRacC, caseRacA, caseRacB]

import type { ColorFamily, ComponentShape, InitParameter, OracleComponent, Vec3 } from '../types'

/**
 * Components of the Data Guard scene: two sites (Mumbai and Hyderabad) with the same kinds of parts,
 * plus the WAN link and the observer. They live in componentById (so clicking one opens the normal
 * component details panel and the camera can fly to it) but NOT in the architecture scene's list.
 */

export type DgSite = 'mum' | 'hyd'
export type DgKind = 'session' | 'sga' | 'redoBuffer' | 'lgwr' | 'arcn' | 'transport' | 'rfs' | 'mrp' | 'orl' | 'srl' | 'dataFiles' | 'controlFile' | 'archived'

export const DG_SITE_CENTER: Record<DgSite, Vec3> = { mum: [-15, 0, 0], hyd: [15, 0, 0] }
export const DG_OBSERVER_POS: Vec3 = [0, 0, -12]
/** Spread of the parts inside a site (the offsets below are multiplied by it). */
export const DG_SPREAD = 1.6
export const dgId = (site: DgSite, kind: DgKind) => `dg-${site}-${kind}`

const COLOR = { memory: '#4f9dff', process: '#ff9f43', file: '#35d07f', client: '#a78bfa' }

const P = (name: string, description: string, example?: string): InitParameter => ({ name, description, example })
const LOG_DEST = P('LOG_ARCHIVE_DEST_n', 'Where redo goes: a local archive location, or SERVICE=<standby> with SYNC/ASYNC, AFFIRM/NOAFFIRM, NET_TIMEOUT and DB_UNIQUE_NAME.', "LOG_ARCHIVE_DEST_2='SERVICE=hyd ASYNC VALID_FOR=(ONLINE_LOGFILES,PRIMARY_ROLE) DB_UNIQUE_NAME=hyd'")
const FAL = P('FAL_SERVER', 'Where a standby fetches missing archived logs from (gap resolution).', "FAL_SERVER='mum'")
const UNIQUE = P('DB_UNIQUE_NAME', 'Unique name of each database in the configuration (same DB_NAME on both sites).', "DB_UNIQUE_NAME='hyd'")
const SFM = P('STANDBY_FILE_MANAGEMENT', 'AUTO: data files added on the primary are created on the standby automatically when the redo is applied.', 'STANDBY_FILE_MANAGEMENT=AUTO')
const CONFIG = P('LOG_ARCHIVE_CONFIG', 'Lists the DB_UNIQUE_NAMEs allowed in the configuration.', "LOG_ARCHIVE_CONFIG='DG_CONFIG=(mum,hyd)'")

interface KindDef {
  name: string
  shortName: string
  family: ColorFamily
  shape: ComponentShape
  offset: Vec3
  size: Vec3
  description: string
  details: string[]
  parameters: InitParameter[]
  related: DgKind[]
}

/** Offsets are for Mumbai; Hyderabad mirrors x so the transport side faces the WAN link. */
export const DG_KINDS: Record<DgKind, KindDef> = {
  session: {
    name: 'User sessions',
    shortName: 'Users',
    family: 'client',
    shape: 'laptop',
    offset: [-3.6, 1.2, 2.8],
    size: [1, 0.6, 0.6],
    description: 'Application users of the database at this site. On the primary they run transactions; on an Active Data Guard standby they can run read-only reports.',
    details: ['With SYNC transport, their COMMIT waits until the standby acknowledges the redo.', 'Wait event on the primary for that: "log file sync" (plus SYNC transport waits such as "SYNC Remote Write").'],
    parameters: [],
    related: ['redoBuffer', 'lgwr'],
  },
  sga: {
    name: 'SGA',
    shortName: 'SGA',
    family: 'memory',
    shape: 'box',
    offset: [0, 3.3, 0],
    size: [5.4, 1.4, 2.6],
    description: 'The shared memory of the instance at this site (compact view): buffer cache, shared pool and the redo log buffer.',
    details: ['A physical standby has its own instance and SGA; it is MOUNTED (or open read-only with Active Data Guard) while Redo Apply runs.'],
    parameters: [],
    related: ['redoBuffer'],
  },
  redoBuffer: {
    name: 'Redo log buffer',
    shortName: 'Redo buffer',
    family: 'memory',
    shape: 'box',
    offset: [-1.6, 3.35, 0.9],
    size: [1.4, 0.5, 0.5],
    description: 'Holds the redo of changes until LGWR writes it. In a Data Guard configuration this same redo is what gets shipped to the standby.',
    details: ['Data Guard ships REDO, never data files or blocks.'],
    parameters: [],
    related: ['lgwr', 'transport'],
  },
  lgwr: {
    name: 'LGWR',
    shortName: 'LGWR',
    family: 'process',
    shape: 'sphere',
    offset: [-2.1, 1.45, 0.9],
    size: [0.42, 0, 0],
    description: 'Writes redo from the log buffer to the online redo logs. On a Data Guard primary it also hands the redo to the redo transport processes.',
    details: ['With SYNC transport, LGWR waits for the standby acknowledgement before the commit completes.'],
    parameters: [LOG_DEST],
    related: ['redoBuffer', 'orl', 'transport'],
  },
  arcn: {
    name: 'ARCn',
    shortName: 'ARCn',
    family: 'process',
    shape: 'sphere',
    offset: [-0.6, 1.45, -0.6],
    size: [0.36, 0, 0],
    description: 'Archiver processes. On the primary they archive full online redo logs locally and also ship archived logs to the standby to resolve gaps. On the standby they archive the filled standby redo logs.',
    details: ['Gap resolution: the primary\'s ARCn pings the standby and sends missing logs; the standby can also request them from FAL_SERVER.'],
    parameters: [LOG_DEST, FAL],
    related: ['orl', 'archived', 'srl'],
  },
  transport: {
    name: 'Redo transport (TTnn / NSS / NSA)',
    shortName: 'TTnn / NSS / NSA',
    family: 'process',
    shape: 'sphere',
    offset: [2.4, 1.7, 0.9],
    size: [0.4, 0, 0],
    description: 'Sends redo from the primary to the standby over Oracle Net, as it is generated. Only active on the PRIMARY.',
    details: [
      'Process names differ by version: NSS (SYNC) and NSA (ASYNC) in 11g/12.1; TTnn redo transport slaves from 12.2 on.',
      'SYNC: the commit waits for the standby to acknowledge. ASYNC: the commit returns at once and redo follows.',
    ],
    parameters: [LOG_DEST, CONFIG],
    related: ['lgwr', 'rfs'],
  },
  rfs: {
    name: 'RFS (Remote File Server)',
    shortName: 'RFS',
    family: 'process',
    shape: 'sphere',
    offset: [2.4, 1.7, -0.9],
    size: [0.4, 0, 0],
    description: 'Runs on the STANDBY: receives the redo from the primary and writes it to the standby redo logs (or directly to archived logs).',
    details: ['One RFS process per incoming connection; visible in V$DATAGUARD_PROCESS.'],
    parameters: [UNIQUE],
    related: ['transport', 'srl'],
  },
  mrp: {
    name: 'MRP0 (Redo Apply)',
    shortName: 'MRP0',
    family: 'process',
    shape: 'sphere',
    offset: [-0.3, 1.45, -3.0],
    size: [0.42, 0, 0],
    description: 'Managed Recovery Process on the STANDBY: applies the redo to the standby data files (with parallel recovery slaves PRnn). Real-time apply reads directly from the standby redo logs.',
    details: ['If MRP0 is not running, redo still arrives but is not applied: transport lag stays ~0 while apply lag grows.', 'Start: ALTER DATABASE RECOVER MANAGED STANDBY DATABASE DISCONNECT; or DGMGRL EDIT DATABASE … SET STATE=\'APPLY-ON\'.'],
    parameters: [SFM],
    related: ['srl', 'dataFiles'],
  },
  orl: {
    name: 'Online redo logs',
    shortName: 'Online redo logs',
    family: 'file',
    shape: 'cylinders',
    offset: [-2.4, 0.5, 2.2],
    size: [0.32, 0.7, 0],
    description: 'Where LGWR writes the redo on the primary. Full logs are archived by ARCn (and shipped if the standby missed them).',
    details: [],
    parameters: [],
    related: ['lgwr', 'arcn'],
  },
  srl: {
    name: 'Standby redo logs (SRLs)',
    shortName: 'Standby redo logs',
    family: 'file',
    shape: 'cylinders',
    offset: [3.3, 0.5, -3.0],
    size: [0.32, 0.7, 0],
    description: 'Where RFS writes incoming redo on the standby. Required for SYNC transport and real-time apply. Create them on the primary too, for role changes.',
    details: ['Same size as the online redo logs; one more group than the online groups per thread.'],
    parameters: [],
    related: ['rfs', 'mrp', 'arcn'],
  },
  dataFiles: {
    name: 'Data files',
    shortName: 'Data files',
    family: 'file',
    shape: 'cylinders',
    offset: [0.6, 0.55, 2.3],
    size: [0.38, 0.8, 0],
    description: 'The database blocks. On a physical standby they are a block-for-block copy of the primary, kept up to date by applying redo, never by copying files.',
    details: [],
    parameters: [SFM],
    related: ['mrp'],
  },
  controlFile: {
    name: 'Control file',
    shortName: 'Control file',
    family: 'file',
    shape: 'cylinder',
    offset: [-0.9, 0.5, -2.4],
    size: [0.3, 0.7, 0],
    description: 'Records the database role (PRIMARY or PHYSICAL STANDBY). A standby uses a standby control file.',
    details: ['V$DATABASE.DATABASE_ROLE and OPEN_MODE show the role and open mode.'],
    parameters: [UNIQUE],
    related: [],
  },
  archived: {
    name: 'Archived redo logs',
    shortName: 'Archived logs',
    family: 'file',
    shape: 'cylinders',
    offset: [-2.8, 0.45, -1.4],
    size: [0.26, 0.4, 0],
    description: 'Copies of filled redo logs. During a network outage they pile up on the primary until they can be shipped (gap resolution).',
    details: ['RMAN deletion policy APPLIED ON ALL STANDBY keeps them until every standby has applied them.'],
    parameters: [P('ARCHIVELOG DELETION POLICY (RMAN)', 'CONFIGURE ARCHIVELOG DELETION POLICY TO APPLIED ON ALL STANDBY;')],
    related: ['arcn'],
  },
}

export const DG_VIEWS = ['V$DATABASE', 'V$DATAGUARD_STATS', 'V$DATAGUARD_PROCESS', 'V$ARCHIVE_GAP', 'V$ARCHIVED_LOG']

export function dgPos(site: DgSite, kind: DgKind): Vec3 {
  const c = DG_SITE_CENTER[site]
  const o = DG_KINDS[kind].offset
  const mx = site === 'hyd' ? -1 : 1
  return [c[0] + o[0] * mx * DG_SPREAD, c[1] + o[1], c[2] + o[2] * DG_SPREAD]
}

const SITE_NAME: Record<DgSite, string> = { mum: 'Mumbai', hyd: 'Hyderabad' }

export const dgComponents: OracleComponent[] = [
  ...(['mum', 'hyd'] as DgSite[]).flatMap((site) =>
    (Object.keys(DG_KINDS) as DgKind[]).map((kind): OracleComponent => {
      const k = DG_KINDS[kind]
      return {
        id: dgId(site, kind),
        name: `${k.name} · ${SITE_NAME[site]} (${site})`,
        shortName: k.shortName,
        layer: k.family === 'file' ? 'storage' : k.family === 'client' ? 'client' : 'instance',
        family: k.family,
        shape: k.shape,
        position: dgPos(site, kind),
        size: k.size,
        color: COLOR[k.family as keyof typeof COLOR] ?? '#94a3b8',
        description: k.description,
        details: [...k.details, `Look at it: ${DG_VIEWS.slice(0, 4).join(', ')}.`],
        parameters: k.parameters,
        relatedIds: k.related.map((r) => dgId(site, r)),
        module: ['dataguard'],
      }
    }),
  ),
  {
    id: 'dg-wan',
    name: 'WAN link (Oracle Net)',
    shortName: 'WAN link',
    layer: 'instance',
    family: 'container',
    shape: 'box',
    position: [0, 1.7, 0],
    size: [16, 0.4, 0.4],
    color: '#38bdf8',
    description: 'The network between the sites. Redo travels over it from the primary\'s transport process to the standby\'s RFS. Its latency decides how much SYNC transport slows every commit.',
    details: ['Round-trip time matters for SYNC: commit time ≈ local write + round trip + standby write (simplified).', 'If it fails, redo queues on the primary and a gap builds on the standby.'],
    parameters: [P('NET_TIMEOUT (LOG_ARCHIVE_DEST_n)', 'Seconds a SYNC destination may stay silent before the primary gives up on it (default 30).'), LOG_DEST],
    relatedIds: [dgId('mum', 'transport'), dgId('hyd', 'rfs')],
    module: ['dataguard'],
  },
  {
    id: 'dg-observer',
    name: 'Observer · Bangalore',
    shortName: 'Observer',
    layer: 'client',
    family: 'client',
    shape: 'tower',
    position: [DG_OBSERVER_POS[0], 1, DG_OBSERVER_POS[2]],
    size: [0.8, 2, 0.8],
    color: '#a78bfa',
    description: 'A DGMGRL client at a third site that watches the primary and the standby. With Fast-Start Failover enabled it fails over automatically when the primary is lost for longer than FastStartFailoverThreshold.',
    details: ['Default threshold: 30 seconds.', 'Requires Flashback Database on the primary and target so the old primary can be reinstated automatically.'],
    parameters: [P('FastStartFailoverThreshold', 'Seconds without contact with the primary before the observer starts the failover.', 'EDIT CONFIGURATION SET PROPERTY FastStartFailoverThreshold=30;')],
    relatedIds: [],
    module: ['dataguard'],
  },
]

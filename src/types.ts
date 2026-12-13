import type { LockAction } from './simulation/lockSimulator'
import type { PlanSettings } from './simulation/planSimulator'
import type { DgAction, ProtectionMode } from './simulation/dataGuardSimulator'
import type { RacAction, Workload } from './simulation/racSimulator'
/** Shared types for the Oracle Architecture Explorer. */

export type Vec3 = [number, number, number]

/** The three vertical layers of the scene, top to bottom. */
export type Layer = 'client' | 'instance' | 'storage'

/** Colour families: memory = blue, processes = orange, files = green, client = purple. */
export type ColorFamily = 'memory' | 'process' | 'file' | 'client' | 'container'

/** Which 3D primitive is used to draw a component. */
export type ComponentShape =
  | 'laptop' // user process
  | 'tower' // listener
  | 'capsule' // server process
  | 'sphere' // background process
  | 'box' // memory area
  | 'ring' // redo log buffer (circular buffer)
  | 'grid' // database buffer cache (instanced blocks)
  | 'platform' // SGA / shared pool container plate
  | 'glass' // the Oracle instance glass box
  | 'cylinder' // a single disk file
  | 'cylinders' // a group of disk files
  | 'ghost' // consistent-read (CR) clone of a block: semi-transparent copy
  | 'avatars' // a row of small "other session" avatars
  | 'shelf' // zoomed-in data block showing rows (locks module)
  | 'rowTile' // one row inside the shelf, with its lock byte

export interface InitParameter {
  name: string
  description: string
  example?: string
}

export interface InterviewQuestion {
  question: string
  answer: string
}

export interface OracleComponent {
  id: string
  name: string
  /** Short name used for the floating 3D label (defaults to name). */
  shortName?: string
  layer: Layer
  family: ColorFamily
  shape: ComponentShape
  /** World position of the component's centre. */
  position: Vec3
  /** Size of the shape (meaning depends on the shape). */
  size: Vec3
  /** Hex colour of the component. */
  color: string
  /** One-paragraph explanation of the component's purpose. */
  description: string
  /** What the component contains / key facts. */
  details: string[]
  /** Related initialization parameters. */
  parameters: InitParameter[]
  /** Components this one interacts with. */
  relatedIds: string[]
  interviewQuestion?: InterviewQuestion
  /** Offset of the floating label from the component position. */
  labelOffset?: Vec3
  /** Only shown when this simulation option is on (and the scenario uses it). */
  visibleWhen?: keyof SimulationOptions
  /** For online redo log groups: the group number (shows a CURRENT badge). */
  redoGroup?: number
  /** Containers can't be clicked through their mesh (only their label / plate). */
  isContainer?: boolean
  /** Only shown while a scenario of one of these modules is selected (e.g. Session A / B). */
  module?: ScenarioModule[]
  /** Hidden while a scenario of one of these modules is selected (e.g. the generic user process). */
  hiddenInModule?: ScenarioModule[]
}

/** Scenario modules that change the cast of the scene. */
export type ScenarioModule = 'undo' | 'locks' | 'plans' | 'dataguard' | 'rac'

export interface Connection {
  id: string
  from: string
  to: string
  /** How high the curve bows between the two points. */
  arc?: number
  /** Only drawn while a packet travels along it (keeps the idle view clean). */
  hiddenUntilUsed?: boolean
}

export interface CameraTarget {
  position: Vec3
  lookAt: Vec3
}

/** Simulation switches that decide which branch of a scenario is played. */
export interface SimulationOptions {
  cacheHit: boolean
  softParse: boolean
  archivelog: boolean
  sharedServer: boolean
  /** Locks module, "Blocking & waiting": how Session A releases its lock. */
  lockRelease: 'commit' | 'rollback' | 'kill'
  /** Data Guard module, "Protection modes": the mode the scenario plays. */
  dgMode: ProtectionMode
}

export type StepCondition =
  | 'cacheHit'
  | 'cacheMiss'
  | 'softParse'
  | 'hardParse'
  | 'archivelog'
  | 'noarchivelog'
  | 'sharedServer'
  | 'dedicatedServer'
  /** Undo Lab simulation outcome: B's before image survived / was overwritten. */
  | 'undoSurvives'
  | 'undoOverwritten'
  /** Locks module: how Session A ends its transaction. */
  | 'releaseCommit'
  | 'releaseRollback'
  | 'releaseKill'
  /** Data Guard: protection mode chosen for the scenario. */
  | 'dgMaxPerformance'
  | 'dgMaxAvailability'
  | 'dgMaxProtection'

/**
 * State of the scenario's target block in the buffer cache:
 * absent (not cached), present (clean, cached), loaded / hit (just read: green),
 * dirty (modified, not yet written: red), written (written by DBWn: clean again).
 */
export type BlockState = 'absent' | 'present' | 'loaded' | 'hit' | 'dirty' | 'written'

/** World state a step changes. Effects accumulate as the scenario plays. */
export interface StepEffects {
  block?: BlockState
  /** System Change Number shown in the HUD. */
  scn?: number
  /** Which online redo log group (1, 2 or 3) is CURRENT. */
  currentRedoGroup?: number
  /** Log sequence number of the current group (HUD). */
  logSequence?: number
  /** Instance status shown in the HUD (e.g. SHUTDOWN, NOMOUNT, MOUNTED, OPEN, CRASHED). */
  instanceStatus?: string
  /** Components that vanish (e.g. SGA lost in a crash) / come back. */
  hide?: string[]
  show?: string[]
  /** Files that are closed (dimmed) / opened by the instance. */
  close?: string[]
  open?: string[]
  /** Components that flash red / stop flashing. */
  alert?: string[]
  clearAlert?: string[]
  /** Read consistency & undo module state changes. */
  undo?: Partial<UndoWorldState>
}

/** Where the undo ring is in the simulation (the ring is drawn from the simulator's frames). */
export type UndoRingPhase = 'start' | 'bUpdate' | 'bCommit' | 'churn' | 'final'

/** Live state of the read consistency demo (row EMP 7839, ITL, CR clone, sessions). */
export interface UndoWorldState {
  /** SAL of EMP 7839 in the current version of the data block. */
  dataSal: number
  /** SCN in the data block header (last change). */
  blockScn: number
  /** The ITL entry's pointer to undo: none, active txn, committed txn, being followed, or broken (undo gone). */
  itl: 'none' | 'active' | 'committed' | 'following' | 'broken'
  /** Consistent-read clone of the block: none, copied (still the new value), or undo applied. */
  clone: 'none' | 'copied' | 'applied'
  /** Session A noticed that the block is newer than its snapshot. */
  warning: boolean
  /** Session A's query (snapshot) SCN, null before it starts. */
  snapshotScn: number | null
  /** How far Session A's query has got (0..1). */
  aProgress: number
  /** What Session A sees for EMP 7839 ('?' = not read yet). */
  aSees: string
  /** What Session B sees for EMP 7839. */
  bSees: string
  /** Session B's transaction. */
  bTxn: 'none' | 'active' | 'committed'
  ringPhase: UndoRingPhase
  /** Error toast text (ORA-01555). */
  error: string | null
}

/** Live state derived from a scenario's initial state + the effects of played steps. */
export interface ScenarioWorldState {
  block: BlockState
  scn?: number
  currentRedoGroup?: number
  logSequence?: number
  instanceStatus?: string
  /** Ids of components that are currently gone. */
  absent: string[]
  /** Ids of files that are currently closed. */
  closed: string[]
  /** Ids of components flashing red. */
  alert: string[]
  /** Read consistency module state (only for module 'undo' scenarios). */
  undo?: UndoWorldState
}

export interface ResultTable {
  columns: string[]
  rows: string[][]
}

export interface ScenarioStep {
  id: string
  title: string
  explanation: string
  /** Extra bullet points shown under the explanation. */
  notes?: string[]
  /** Components that pulse during this step (everything else dims to 30%). */
  highlight: string[]
  /** Ordered list of component ids the data packet travels through. */
  packetPath: string[]
  packetLabel: string
  /** 'sphere' for messages, 'cube' for a data block. */
  packetShape?: 'sphere' | 'cube'
  /** Packet colour (defaults to white-cyan). */
  packetColor?: string
  cameraTarget: CameraTarget
  /** Only play this step when the condition matches the simulation options. */
  condition?: StepCondition
  /** Label shown on the timeline when the step is a branch. */
  branchLabel?: string
  /** Changes to the world state (block colour, SCN, current redo group). */
  effects?: StepEffects
  /** Make the packet start/end on the scenario's target block instead of the cache centre. */
  targetBlock?: boolean
  /** "Why this matters" note shown under the explanation. */
  whyItMatters?: string
  /** Show the query result table in the side panel. */
  showResult?: boolean
  /** V$ views and parameters to look at for this step. */
  views?: string[]
  /** Marker on the SCN timeline (read consistency module). */
  scnMarker?: string
  /** Summary card shown in the side panel. */
  summary?: 'read-consistency' | 'ora-01555' | 'blocking-chain' | 'deadlock-avoid' | 'nowait'
  /** Locks module: simulator actions this step performs (replayed to get the lock state). */
  lockActions?: LockAction[]
  /** Wait event to look for in V$SESSION during this step. */
  waitEvent?: string
  /** Override how long the packet travels (seconds at 1x), e.g. for the undo churn animation. */
  travelSeconds?: number
  /** Show the Undo Lab simulation log in the step card. */
  showSimLog?: boolean
  /** Execution plans module: what the split view shows in this step. */
  plan?: PlanStepSpec
  /** Data Guard module: simulator actions of this step and what the scene shows. */
  dg?: DgStepSpec
  /** RAC module: simulator actions of this step and what the scene shows. */
  rac?: RacStepSpec
}

export interface RacStepSpec {
  /** RAC simulator actions replayed for this step (ticks advance simulated time). */
  actions?: RacAction[]
  /** Apply the hot-block fix chosen with the fix toggles (RAC6). */
  applyFix?: boolean
  /** Turn the GRD overlay on for this step. */
  grd?: boolean
  /** Show this command (srvctl / crsctl / olsnodes / GV$ query) and its simulated output in the step card. */
  cmd?: string
  /** Show an "Add clients" button that connects more clients to this service. */
  clientsButton?: string
  /** Summary or extra card in the step card. */
  card?: 'transfers' | 'recovery' | 'splitbrain' | 'hotfix' | 'scan' | 'tour'
}

export interface DgStepSpec {
  /** Data Guard simulator actions replayed for this step (ticks advance simulated time). */
  actions?: DgAction[]
  /** Show the hourglass on the primary's users while the packet travels (SYNC commit waits). */
  waitAck?: boolean
  /** The packet crosses the WAN: its travel time grows with the latency slider. */
  wan?: boolean
  /** Summary card in the step card. */
  summary?: 'modes' | 'failover' | 'switchover' | 'adg'
  /** Show this DGMGRL command and its (simulated) output in the step card. */
  dgmgrl?: string
}

/** Left viewport (full table scan): nothing yet, scanning, or finished. */
export type PlanLeftPhase = 'idle' | 'scan' | 'done'
/** Right viewport (index access): idle, walking root → branch → leaf, following ROWIDs to the table, both in one step, finished, or index ignored. */
export type PlanRightPhase = 'idle' | 'walk' | 'rowid' | 'walk-rowid' | 'done' | 'ignored'

export interface PlanStepSpec {
  /** Overrides of the scenario's plan settings for this step (column, operator, FBI...). */
  settings?: Partial<PlanSettings>
  left?: PlanLeftPhase
  right?: PlanRightPhase
  /** Show the final "full scan vs index" comparison card. */
  compare?: boolean
  /** Show both plans side by side in the step card. */
  plans?: boolean
  /** Show the cost bars in the step card. */
  costBars?: boolean
  /** Red "Index ignored" stamp with the simulator's reason. */
  stamp?: boolean
  /** 'tree': the viewport shows the plan of scenario 4 as a tree next to the DBMS_XPLAN table. */
  layout?: 'split' | 'tree'
  /** Which plan the tree shows. */
  tree?: 'join' | 'stale-before' | 'stale-after'
  /** Tree: animate the execution order (deepest children first). */
  animateExec?: boolean
  /** SQL shown instead of the scenario's example. */
  sql?: string
  /** Show EXPLAIN PLAN (estimated) or DISPLAY_CURSOR (actual rows) columns. */
  xplan?: 'explain' | 'cursor'
}

export interface Scenario {
  id: string
  title: string
  summary: string
  sqlExample: string
  result?: ResultTable
  /** World state before step 1 (e.g. the block is already dirty for COMMIT). */
  initialState?: Partial<ScenarioWorldState>
  /** Module that changes the scene's cast (e.g. 'undo' shows Session A / B and the undo ring). */
  module?: ScenarioModule
  /** Uses the Undo Lab sliders (simulation decides the branch). */
  usesUndoLab?: boolean
  /** Free sandbox: the lock state comes from the Lock Lab consoles, not from steps. */
  lockSandbox?: boolean
  /** Execution plans module: base settings; interactive = the selectivity slider and clustering toggle drive it. */
  plan?: { base?: Partial<PlanSettings>; interactive?: boolean }
  /** Index Lab sandbox: everything comes from the lab controls. */
  planSandbox?: boolean
  /** Data Guard: starting configuration of the simulator. */
  dg?: { init?: { mode?: ProtectionMode; latencyMs?: number; txPerSec?: number; flashback?: boolean; observer?: boolean } }
  /** Data Guard Sandbox: the scene shows the live sandbox simulator. */
  dgSandbox?: boolean
  /** RAC: starting configuration of the simulator. */
  rac?: { init?: { nodes?: 2 | 3; workload?: Workload; txPerSec?: number; clients?: { service: string; count: number }[] } }
  /** RAC Sandbox: the scene shows the live sandbox simulator. */
  racSandbox?: boolean
  /** Not listed in Learn (used as a troubleshooting replay). */
  hidden?: boolean
  /** Extra components to show / components to hide for this scenario. */
  show?: string[]
  hide?: string[]
  steps: ScenarioStep[]
}

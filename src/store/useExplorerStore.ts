import { create } from 'zustand'
import { packetState } from '../animation/packetState'
import { useProgressStore } from './useProgressStore'
import { detectRenderMode, saveRenderMode, type RenderMode } from '../lib/renderMode'
import { componentById } from '../data/components'
import { optionsUsedBy, resolveSteps, scenarioById, scenarios } from '../data/scenarios'
import type { CameraTarget, ScenarioStep, ScenarioWorldState, SimulationOptions } from '../types'
import { DEFAULT_UNDO_LAB, READ_CONSISTENCY_SETTINGS, type UndoLabSettings } from '../simulation/undoSimulator'
import { DEFAULT_PLAN, type PlanSettings } from '../simulation/planSimulator'
import { applyDgAction, createDgState, replayDg, type DgAction, type DgResult, type DgState } from '../simulation/dataGuardSimulator'
import { runDgmgrl } from '../simulation/dgmgrl'
import { applyRacAction, createRacState, RAC_FIX_ACTIONS, replayRac, type RacAction, type RacFix, type RacResult, type RacState } from '../simulation/racSimulator'
export type { RacFix }
import { runRacCommand } from '../simulation/racConsole'
import { racAvailability } from '../data/racVisual'
import type { ConsoleResult } from '../engine/caseTypes'
import { dgAvailability } from '../data/dgVisual'
import { dgTiming } from '../animation/scenarioEngine'
import { applyLockAction, createLockState, type LockAction, type LockLogEntry, type LockSimState } from '../simulation/lockSimulator'

/** A request for the camera rig to fly somewhere. `nonce` makes repeated requests fire. */
export interface CameraRequest {
  kind: 'component' | 'target' | 'reset'
  componentId?: string
  target?: CameraTarget
  nonce: number
}

interface ExplorerState {
  // selection
  selectedId: string | null
  hoveredId: string | null

  // scenario playback
  scenarioId: string
  /** -1 = scenario not started (overview). */
  stepIndex: number
  isPlaying: boolean
  speed: number
  options: SimulationOptions
  autoFollow: boolean
  /** Ids that are "active" in the current step; null when no step is running. */
  activeIds: string[] | null

  // ui
  panelOpen: boolean
  cameraRequest: CameraRequest | null
  /** Which page is shown. */
  view: View
  /** SQL typed in the playground (shown instead of the scenario's example). */
  customSql: string | null
  /** Quiz panel open for the current scenario. */
  quizOpen: boolean
  /** Component glowing as a quiz hint. */
  hintId: string | null
  /** 3D scene or 2D SVG diagram. */
  renderMode: RenderMode
  /** Why 2D was chosen automatically (shown once to the learner). */
  renderModeReason: string | null
  /** Show captions over the diagram. */
  captions: boolean
  /** Undo Lab sliders (ORA-01555 scenario). */
  undoLab: UndoLabSettings
  /** Side panel shows Session A's and Session B's view side by side. */
  splitView: boolean
  /** Lock Lab sandbox state (driven by the A / B / C consoles). */
  lockLab: LockSimState
  /** Wait-for graph overlay in the locks module. */
  showWaitGraph: boolean
  /** Soft sounds when a lock is taken / a session starts waiting. */
  sound: boolean
  /** Which tab drives the shared scene: guided Learn, free-play Lab or scored Troubleshoot. */
  sceneMode: SceneMode
  /** Lab sub-selector. */
  labKind: LabKind
  /** Troubleshoot: extra components to show / hide for the current case. */
  caseScene: { show?: string[]; hide?: string[] } | null
  /** Last scenario picked in Learn (restored when coming back to the Learn tab). */
  learnScenarioId: string
  /** A troubleshooting replay ("What really happened") is loaded in Learn style. */
  replay: boolean
  /** Execution plans module: Index Lab settings (also the cache toggle, selectivity slider and clustering toggle of the scenarios). */
  planLab: PlanSettings
  /** Bumped to (re)start the "race" animation of both viewports. */
  planRaceNonce: number
  /** Bumped to reset the split view cameras. */
  planCamNonce: number
  /** Both viewports orbit together. */
  planSync: boolean
  /** Data Guard: last scenario picked in the Data Guard Learn sub-tab. */
  dgScenarioId: string
  /** Data Guard: WAN latency (ms, one way) for Learn and the Sandbox. */
  dgLatencyMs: number
  /** Data Guard Sandbox: live simulator state. */
  dgSandbox: DgState
  /** Data Guard Sandbox: DGMGRL console transcript. */
  dgConsole: { input: string; lines: string[]; error: boolean }[]
  dgPaused: boolean
  /** Editable site labels. */
  dgSiteNames: { mum: string; hyd: string; observer: string }
  /** Troubleshoot: the Data Guard state of the open case (null when the case has none). */
  dgCase: DgState | null
  /** RAC: last scenario picked in the RAC Learn sub-tab. */
  racScenarioId: string
  /** RAC Sandbox: live simulator state. */
  racSandbox: RacState
  /** RAC Sandbox: console transcript. */
  racConsole: { input: string; result: ConsoleResult }[]
  racPaused: boolean
  /** GRD overlay: tag blocks with their master instance. */
  racGrd: boolean
  /** RAC6: which hot-block fix the "apply the fix" step uses. */
  racFix: RacFix
  /** RAC2: clients added with the "Add clients" button. */
  racExtraClients: number
  /** Troubleshoot: the RAC state of the open case (null when the case has none). */
  racCase: RacState | null

  // actions
  select: (id: string | null) => void
  setHovered: (id: string | null) => void
  setScenario: (id: string) => void
  goToStep: (index: number) => void
  next: () => void
  prev: () => void
  play: () => void
  pause: () => void
  reset: () => void
  setSpeed: (speed: number) => void
  setOption: <K extends keyof SimulationOptions>(key: K, value: SimulationOptions[K]) => void
  setAutoFollow: (value: boolean) => void
  togglePanel: () => void
  resetCamera: () => void
  setView: (view: View) => void
  /** Go to the explorer and open a scenario, optionally with switches set, custom SQL and autoplay. */
  openScenario: (id: string, opts?: { options?: Partial<SimulationOptions>; sql?: string | null; play?: boolean }) => void
  setQuizOpen: (open: boolean) => void
  showHint: (id: string | null) => void
  setRenderMode: (mode: RenderMode, reason?: string | null, remember?: boolean) => void
  setCaptions: (on: boolean) => void
  setUndoLab: (patch: Partial<UndoLabSettings>) => void
  setSplitView: (on: boolean) => void
  lockLabAct: (action: LockAction) => void
  lockLabReset: () => void
  setShowWaitGraph: (on: boolean) => void
  setSound: (on: boolean) => void
  /** Switch the scene to a tab's mode. Resets scene state so nothing leaks between tabs. */
  enterMode: (mode: SceneMode, opts?: { labKind?: LabKind; scenarioId?: string; caseScene?: ExplorerState['caseScene'] }) => void
  /** Fly the camera to a viewpoint. */
  flyTo: (target: CameraTarget) => void
  /** Play a scenario Learn-style as the replay of a troubleshooting case. */
  startReplay: (scenarioId: string, options?: Partial<SimulationOptions>, undoLab?: UndoLabSettings) => void
  setPlanLab: (patch: Partial<PlanSettings>) => void
  planRace: () => void
  setPlanSync: (on: boolean) => void
  setDgLatency: (ms: number) => void
  dgAct: (action: DgAction) => DgResult
  dgCommand: (input: string) => void
  dgReset: () => void
  setDgPaused: (on: boolean) => void
  setDgSiteName: (key: 'mum' | 'hyd' | 'observer', name: string) => void
  racAct: (action: RacAction) => RacResult
  racCommand: (input: string) => void
  racReset: () => void
  setRacPaused: (on: boolean) => void
  setRacGrd: (on: boolean) => void
  setRacFix: (fix: RacFix) => void
  addRacClients: (n: number) => void
}

export type SceneMode = 'learn' | 'lab' | 'troubleshoot' | 'dataguard' | 'rac'
export type LabKind = 'undo' | 'lock' | 'index'
export const LAB_SCENARIO: Record<LabKind, string> = { undo: 'snapshot-too-old', lock: 'lock-lab', index: 'index-lab' }
/** Index Lab starting point: a SAL range on EMP_BIG. */
export const LAB_PLAN: PlanSettings = { ...DEFAULT_PLAN, column: 'sal', operator: 'between', selectivity: 0.02 }
const DEFAULT_OPTIONS: SimulationOptions = { cacheHit: false, softParse: false, archivelog: true, sharedServer: false, lockRelease: 'commit', dgMode: 'MaxPerformance' }
export const DG_FIRST_SCENARIO = 'dg-tour'
const newSandbox = () => createDgState({ mode: 'MaxAvailability', latencyMs: 10 })
export const RAC_FIRST_SCENARIO = 'rac-tour'
const newRacSandbox = () => replayRac(createRacState({ nodes: 2, workload: 'own' }), [{ type: 'addClients', count: 6, service: 'OLTP' }, { type: 'addClients', count: 4, service: 'REPORTS' }])

type StepsState = Pick<ExplorerState, 'scenarioId' | 'options' | 'undoLab'>

export type View = 'home' | 'explorer' | 'lab' | 'troubleshoot' | 'dataguard' | 'rac' | 'learning-path' | 'compare' | 'glossary'

let nonce = 0
const nextNonce = () => ++nonce

/** The steps of the current scenario after branch resolution. */
export function getActiveSteps(state: StepsState): ScenarioStep[] {
  return resolveSteps(scenarioById[state.scenarioId], state.options, state.undoLab)
}

/** Undo simulation settings for the current scenario (fixed for scenario 1, the sliders for the lab). */
export function undoSettingsFor(state: Pick<ExplorerState, 'scenarioId' | 'undoLab'>): UndoLabSettings {
  return scenarioById[state.scenarioId].usesUndoLab ? state.undoLab : READ_CONSISTENCY_SETTINGS
}

export function getCurrentStep(state: StepsState & Pick<ExplorerState, 'stepIndex'>): ScenarioStep | null {
  if (state.stepIndex < 0) return null
  return getActiveSteps(state)[state.stepIndex] ?? null
}

/**
 * World state (block colour, SCN, current redo group...) = the scenario's
 * initial state + the effects of every step played so far, including the current one.
 */
export function getWorldState(state: StepsState & Pick<ExplorerState, 'stepIndex'>): ScenarioWorldState {
  const key = `${state.scenarioId}|${state.stepIndex}|${JSON.stringify(state.options)}|${JSON.stringify(state.undoLab)}`
  if (key === worldCache.key && worldCache.value) return worldCache.value
  const scenario = scenarioById[state.scenarioId]
  const init = scenario.initialState ?? {}
  const world: ScenarioWorldState = {
    block: state.options.cacheHit ? 'present' : 'absent',
    ...init,
    absent: [...(init.absent ?? [])],
    closed: [...(init.closed ?? [])],
    alert: [...(init.alert ?? [])],
    undo: init.undo ? { ...init.undo } : undefined,
  }
  if (state.stepIndex >= 0) {
    for (const step of getActiveSteps(state).slice(0, state.stepIndex + 1)) {
      const e = step.effects
      if (!e) continue
      if (e.block !== undefined) world.block = e.block
      if (e.scn !== undefined) world.scn = e.scn
      if (e.currentRedoGroup !== undefined) world.currentRedoGroup = e.currentRedoGroup
      if (e.logSequence !== undefined) world.logSequence = e.logSequence
      if (e.instanceStatus !== undefined) world.instanceStatus = e.instanceStatus
      world.absent = applyList(world.absent, e.hide, e.show)
      world.closed = applyList(world.closed, e.close, e.open)
      world.alert = applyList(world.alert, e.alert, e.clearAlert)
      if (e.undo && world.undo) world.undo = { ...world.undo, ...e.undo }
    }
  }
  worldCache.key = key
  worldCache.value = world
  return world
}

const worldCache: { key: string; value: ScenarioWorldState | null } = { key: '', value: null }

function applyList(list: string[], add?: string[], remove?: string[]): string[] {
  if (!add && !remove) return list
  const set = new Set(list)
  add?.forEach((id) => set.add(id))
  remove?.forEach((id) => set.delete(id))
  return [...set]
}

/**
 * Lock state for the locks module: in the Lock Lab it is the live sandbox, otherwise
 * the simulator replays the lockActions of every step played so far.
 */
export function getLockState(state: StepsState & Pick<ExplorerState, 'stepIndex' | 'lockLab'>): LockSimState {
  if (scenarioById[state.scenarioId].lockSandbox) return state.lockLab
  return replayUpTo(state, state.stepIndex)
}

/** Log entries produced by the current step (or the latest Lab action), used for error toasts. */
export function getLockStepEvents(state: StepsState & Pick<ExplorerState, 'stepIndex' | 'lockLab'>): LockLogEntry[] {
  const now = getLockState(state)
  // Memoised on the state object so selectors get a stable array.
  const cached = eventsCache.get(now)
  if (cached) return cached
  const events = scenarioById[state.scenarioId].lockSandbox ? now.log.slice(-3) : now.log.slice(replayUpTo(state, state.stepIndex - 1).log.length)
  eventsCache.set(now, events)
  return events
}
const eventsCache = new WeakMap<LockSimState, LockLogEntry[]>()

const lockCache = new Map<string, LockSimState>()
function replayUpTo(state: StepsState, index: number): LockSimState {
  const key = `${state.scenarioId}|${index}|${JSON.stringify(state.options)}`
  let value = lockCache.get(key)
  if (!value) {
    value = createLockState()
    if (index >= 0) for (const step of getActiveSteps(state).slice(0, index + 1)) for (const a of step.lockActions ?? []) value = applyLockAction(value, a)
    if (lockCache.size > 200) lockCache.clear()
    lockCache.set(key, value)
  }
  return value
}

/**
 * Plan settings in effect: the Index Lab controls in the sandbox, otherwise the scenario's base
 * settings + the current step's overrides (+ the selectivity slider / clustering toggle when the
 * scenario is interactive, and the "blocks already in buffer cache" toggle).
 */
export function getPlanSettings(state: StepsState & Pick<ExplorerState, 'stepIndex' | 'planLab'>): PlanSettings {
  const scenario = scenarioById[state.scenarioId]
  if (scenario.planSandbox) return state.planLab
  const step = getCurrentStep(state) ?? (state.stepIndex < 0 ? getActiveSteps(state)[0] : null)
  const key = `${state.scenarioId}|${state.stepIndex}|${state.planLab.cache}|${state.planLab.selectivity}|${state.planLab.clustering}`
  if (planCache.key === key && planCache.value) return planCache.value
  const value: PlanSettings = { ...DEFAULT_PLAN, ...scenario.plan?.base, ...step?.plan?.settings, cache: state.planLab.cache }
  if (scenario.plan?.interactive) {
    value.selectivity = state.planLab.selectivity
    value.clustering = state.planLab.clustering
  }
  planCache.key = key
  planCache.value = value
  return value
}
const planCache: { key: string; value: PlanSettings | null } = { key: '', value: null }

/**
 * Data Guard world for a Learn step: the scenario's starting configuration (with the chosen
 * protection mode and latency) + the simulator actions of every step played so far.
 */
export function getDgWorld(state: StepsState & Pick<ExplorerState, 'stepIndex' | 'dgLatencyMs' | 'dgSandbox' | 'dgSiteNames'>): DgState {
  const scenario = scenarioById[state.scenarioId]
  if (scenario.dgSandbox) return state.dgSandbox
  const key = `${state.scenarioId}|${state.stepIndex}|${state.options.dgMode}|${state.dgLatencyMs}`
  if (dgCache.key === key && dgCache.value) return dgCache.value
  const init = scenario.dg?.init ?? {}
  const mode = init.mode ?? state.options.dgMode
  let world = createDgState({ mode, latencyMs: init.latencyMs ?? state.dgLatencyMs, txPerSec: init.txPerSec, flashback: init.flashback })
  if (init.observer) world = replayDg(world, [{ type: 'setObserver', on: true }, { type: 'setFsfo', on: true }])
  world = { ...world, events: [] }
  if (state.stepIndex >= 0) for (const step of getActiveSteps(state).slice(0, state.stepIndex + 1)) if (step.dg?.actions) world = replayDg(world, step.dg.actions)
  dgCache.key = key
  dgCache.value = world
  return world
}
const dgCache: { key: string; value: DgState | null } = { key: '', value: null }

/**
 * RAC world for a Learn step: the scenario's starting cluster + the simulator actions of every
 * step played so far (the chosen hot-block fix is applied by steps marked applyFix).
 */
export function getRacWorld(state: StepsState & Pick<ExplorerState, 'stepIndex' | 'racSandbox' | 'racFix' | 'racExtraClients'>): RacState {
  const scenario = scenarioById[state.scenarioId]
  if (scenario.racSandbox) return state.racSandbox
  const key = `${state.scenarioId}|${state.stepIndex}|${state.racFix}|${state.racExtraClients}`
  if (racCache.key === key && racCache.value) return racCache.value
  const init = scenario.rac?.init ?? {}
  let world = createRacState({ nodes: init.nodes, workload: init.workload, txPerSec: init.txPerSec })
  for (const c of init.clients ?? []) world = applyRacAction(world, { type: 'addClients', count: c.count, service: c.service }).state
  world = { ...world, events: [] }
  if (state.stepIndex >= 0)
    for (const step of getActiveSteps(state).slice(0, state.stepIndex + 1)) {
      if (step.rac?.applyFix) world = replayRac(world, RAC_FIX_ACTIONS[state.racFix])
      if (step.rac?.actions) world = replayRac(world, step.rac.actions)
      if (step.rac?.clientsButton && state.racExtraClients > 0) world = replayRac(world, [{ type: 'addClients', count: state.racExtraClients, service: step.rac.clientsButton }])
    }
  racCache.key = key
  racCache.value = world
  return world
}
const racCache: { key: string; value: RacState | null } = { key: '', value: null }

/** The RAC state the scene shows: the open case's, the Sandbox, or the Learn step's. */
export function getActiveRac(state: ExplorerState): RacState | null {
  if (state.sceneMode === 'troubleshoot') return state.racCase
  if (scenarioById[state.scenarioId]?.module !== 'rac') return null
  return getRacWorld(state)
}

/** The Data Guard state the scene shows: the open case's, the Sandbox, or the Learn step's. */
export function getActiveDg(state: ExplorerState): DgState | null {
  if (state.sceneMode === 'troubleshoot') return state.dgCase
  if (scenarioById[state.scenarioId]?.module !== 'dataguard') return null
  return getDgWorld(state)
}

/** Whether a component is part of the scene right now (Shared Server parts only in that mode). */
export function isComponentVisible(state: Pick<ExplorerState, 'scenarioId' | 'options' | 'sceneMode' | 'caseScene'>, id: string): boolean {
  const c = componentById[id]
  if (!c) return true
  const scenario = scenarioById[state.scenarioId]
  // Per-scenario and per-case cast changes (e.g. a case about ORDERS hides the EMP rows).
  const caseScene = state.sceneMode === 'troubleshoot' ? state.caseScene : null
  if (scenario.hide?.includes(id) || caseScene?.hide?.includes(id)) return false
  if (scenario.show?.includes(id) || caseScene?.show?.includes(id)) return true
  const module = scenario.module
  if (c.module && !(module && c.module.includes(module))) return false
  if (c.hiddenInModule && module && c.hiddenInModule.includes(module)) return false
  if (!c.visibleWhen) return true
  return state.options[c.visibleWhen] && optionsUsedBy(scenarioById[state.scenarioId]).includes(c.visibleWhen)
}

/** normal | closed (dimmed file) | absent (vanished) for one component. */
export type Availability = 'normal' | 'closed' | 'absent'
export function getAvailability(state: ExplorerState, id: string): Availability {
  if (id.startsWith('rac-')) {
    const rac = getActiveRac(state)
    return rac ? racAvailability(rac, id) : 'normal'
  }
  if (id.startsWith('dg-')) {
    const dg = getActiveDg(state)
    return dg ? dgAvailability(dg, id, state.sceneMode === 'troubleshoot') : 'normal'
  }
  const w = getWorldState(state)
  if (w.absent.includes(id)) return 'absent'
  if (w.closed.includes(id)) return 'closed'
  return 'normal'
}

function idsForStep(step: ScenarioStep): string[] {
  return Array.from(new Set([...step.highlight, ...step.packetPath]))
}

export const useExplorerStore = create<ExplorerState>((set, get) => ({
  selectedId: null,
  hoveredId: null,
  scenarioId: scenarios[0].id,
  stepIndex: -1,
  isPlaying: false,
  speed: 1,
  options: { ...DEFAULT_OPTIONS },
  autoFollow: true,
  activeIds: null,
  panelOpen: true,
  cameraRequest: null,
  view: 'home',
  customSql: null,
  quizOpen: false,
  hintId: null,
  ...(() => {
    const d = detectRenderMode()
    return { renderMode: d.mode, renderModeReason: d.reason }
  })(),
  captions: true,
  undoLab: { ...DEFAULT_UNDO_LAB },
  splitView: true,
  lockLab: createLockState(),
  showWaitGraph: true,
  sound: false,
  sceneMode: 'learn',
  labKind: 'undo',
  caseScene: null,
  learnScenarioId: scenarios[0].id,
  replay: false,
  planLab: { ...DEFAULT_PLAN },
  planRaceNonce: 0,
  planCamNonce: 0,
  planSync: false,
  dgScenarioId: DG_FIRST_SCENARIO,
  dgLatencyMs: 10,
  dgSandbox: newSandbox(),
  dgConsole: [],
  dgPaused: false,
  dgSiteNames: { mum: 'Primary - Mumbai', hyd: 'Standby - Hyderabad', observer: 'Observer - Bangalore' },
  dgCase: null,
  racScenarioId: RAC_FIRST_SCENARIO,
  racSandbox: newRacSandbox(),
  racConsole: [],
  racPaused: false,
  racGrd: false,
  racFix: 'sequence',
  racExtraClients: 0,
  racCase: null,

  select: (id) =>
    get().sceneMode === 'troubleshoot'
      ? set({ selectedId: id })
      : set({
      selectedId: id,
      panelOpen: id ? true : get().panelOpen,
      cameraRequest: id ? { kind: 'component', componentId: id, nonce: nextNonce() } : get().cameraRequest,
    }),

  setHovered: (id) => set({ hoveredId: id }),

  setScenario: (id) => {
    set({
      scenarioId: id,
      customSql: null,
      quizOpen: false,
      hintId: null,
      ...(get().sceneMode === 'learn' && !get().replay ? { learnScenarioId: id } : {}),
      ...(get().sceneMode === 'dataguard' && !scenarioById[id]?.dgSandbox ? { dgScenarioId: id } : {}),
      ...(get().sceneMode === 'rac' && !scenarioById[id]?.racSandbox ? { racScenarioId: id } : {}),
      racExtraClients: 0,
    })
    get().reset()
  },

  goToStep: (index) => {
    const steps = getActiveSteps(get())
    if (index < 0 || steps.length === 0) {
      set({ stepIndex: -1, activeIds: null, isPlaying: false })
      return
    }
    const clamped = Math.min(index, steps.length - 1)
    packetState.progress = 0
    const step = steps[clamped]
    if (clamped === steps.length - 1) useProgressStore.getState().markCompleted(get().scenarioId)
    set({
      stepIndex: clamped,
      activeIds: idsForStep(step),
      cameraRequest: get().autoFollow ? { kind: 'target', target: step.cameraTarget, nonce: nextNonce() } : get().cameraRequest,
    })
  },

  next: () => {
    const { stepIndex } = get()
    const steps = getActiveSteps(get())
    if (stepIndex >= steps.length - 1) {
      // Played to the end: offer the quiz.
      set({ isPlaying: false, quizOpen: get().isPlaying ? true : get().quizOpen, panelOpen: true })
      return
    }
    get().goToStep(stepIndex + 1)
  },

  prev: () => {
    const { stepIndex } = get()
    if (stepIndex <= 0) return
    get().goToStep(stepIndex - 1)
  },

  play: () => {
    const { stepIndex } = get()
    const steps = getActiveSteps(get())
    // Restart from the beginning if we're at the end, start if not started.
    if (stepIndex < 0 || stepIndex >= steps.length - 1) {
      set({ isPlaying: true })
      get().goToStep(stepIndex < 0 ? 0 : stepIndex >= steps.length - 1 ? 0 : stepIndex)
      return
    }
    set({ isPlaying: true })
  },

  pause: () => set({ isPlaying: false }),

  reset: () => {
    set({ stepIndex: -1, activeIds: null, isPlaying: false })
    if (get().autoFollow) get().resetCamera()
  },

  setSpeed: (speed) => set({ speed }),

  setOption: (key, value) => {
    // Changing a branch changes the list of steps, so restart the scenario.
    set({ options: { ...get().options, [key]: value } })
    set({ stepIndex: -1, activeIds: null, isPlaying: false })
  },

  setAutoFollow: (value) => set({ autoFollow: value }),

  togglePanel: () => set({ panelOpen: !get().panelOpen }),

  resetCamera: () => set({ cameraRequest: { kind: 'reset', nonce: nextNonce() }, planCamNonce: get().planCamNonce + 1 }),

  setView: (view) => set({ view, isPlaying: false }),

  openScenario: (id, opts) => {
    if (get().sceneMode !== 'learn' || get().replay) get().enterMode('learn')
    set({
      view: 'explorer',
      learnScenarioId: id,
      scenarioId: id,
      options: { ...get().options, ...opts?.options },
      customSql: opts?.sql ?? null,
      quizOpen: false,
      hintId: null,
      panelOpen: true,
    })
    get().reset()
    if (opts?.play) get().play()
  },

  setQuizOpen: (open) => set({ quizOpen: open, hintId: null, panelOpen: true }),

  setRenderMode: (mode, reason = null, remember = true) => {
    if (remember) saveRenderMode(mode)
    set({ renderMode: mode, renderModeReason: reason })
  },

  setCaptions: (on) => set({ captions: on }),

  setUndoLab: (patch) => {
    // New settings = a new simulation, so restart the scenario like a branch switch does.
    set({ undoLab: { ...get().undoLab, ...patch }, stepIndex: -1, activeIds: null, isPlaying: false, quizOpen: false })
  },

  setSplitView: (on) => set({ splitView: on }),

  lockLabAct: (action) => set({ lockLab: applyLockAction(get().lockLab, action) }),
  lockLabReset: () => set({ lockLab: createLockState() }),
  setShowWaitGraph: (on) => set({ showWaitGraph: on }),
  setSound: (on) => set({ sound: on }),

  enterMode: (mode, opts) => {
    const cur = get()
    const labKind = opts?.labKind ?? cur.labKind
    const scenarioId =
      mode === 'learn'
        ? cur.learnScenarioId
        : mode === 'lab'
          ? LAB_SCENARIO[labKind]
          : mode === 'dataguard'
            ? (opts?.scenarioId ?? cur.dgScenarioId)
            : mode === 'rac'
              ? (opts?.scenarioId ?? cur.racScenarioId)
              : (opts?.scenarioId ?? cur.scenarioId)
    // Same tab, nothing to reset (e.g. Learn re-mounting after openScenario already set it up).
    if (mode === cur.sceneMode && mode === 'learn' && !cur.replay) return
    if (mode === 'lab' && cur.sceneMode === 'lab' && cur.scenarioId === scenarioId) return
    if (mode === 'dataguard' && cur.sceneMode === 'dataguard' && cur.scenarioId === scenarioId && !cur.replay) return
    if (mode === 'rac' && cur.sceneMode === 'rac' && cur.scenarioId === scenarioId && !cur.replay) return
    packetState.progress = 0
    set({
      sceneMode: mode,
      labKind,
      scenarioId,
      caseScene: mode === 'troubleshoot' ? (opts?.caseScene ?? null) : null,
      replay: false,
      stepIndex: -1,
      activeIds: null,
      isPlaying: false,
      selectedId: null,
      hoveredId: null,
      hintId: null,
      quizOpen: false,
      customSql: null,
      options: { ...DEFAULT_OPTIONS },
      undoLab: { ...DEFAULT_UNDO_LAB },
      lockLab: createLockState(),
      planLab: mode === 'lab' && labKind === 'index' ? { ...LAB_PLAN } : { ...DEFAULT_PLAN },
      planRaceNonce: 0,
      ...(mode === 'dataguard' && !scenarioById[scenarioId]?.dgSandbox ? { dgScenarioId: scenarioId } : {}),
      ...(mode === 'rac' && !scenarioById[scenarioId]?.racSandbox ? { racScenarioId: scenarioId } : {}),
      autoFollow: mode === 'troubleshoot' ? false : cur.autoFollow || cur.sceneMode === 'troubleshoot',
      cameraRequest: { kind: 'reset', nonce: nextNonce() },
    })
  },

  flyTo: (target) => set({ cameraRequest: { kind: 'target', target, nonce: nextNonce() } }),

  startReplay: (scenarioId, options, undoLab) => {
    packetState.progress = 0
    set({
      sceneMode: 'learn',
      replay: true,
      scenarioId,
      caseScene: null,
      options: { ...DEFAULT_OPTIONS, ...options },
      undoLab: { ...DEFAULT_UNDO_LAB, ...undoLab },
      lockLab: createLockState(),
      planLab: { ...DEFAULT_PLAN },
      stepIndex: -1,
      activeIds: null,
      selectedId: null,
      quizOpen: false,
      autoFollow: true,
      isPlaying: false,
    })
    get().play()
  },

  setPlanLab: (patch) => set({ planLab: { ...get().planLab, ...patch } }),
  planRace: () => set({ planRaceNonce: get().planRaceNonce + 1 }),
  setPlanSync: (on) => set({ planSync: on }),

  setDgLatency: (ms) => {
    dgTiming.latencyMs = ms
    set({ dgLatencyMs: ms, dgSandbox: applyDgAction(get().dgSandbox, { type: 'setLatency', ms }).state })
  },
  dgAct: (action) => {
    const r = applyDgAction(get().dgSandbox, action)
    set({ dgSandbox: r.state })
    return r
  },
  dgCommand: (input) => {
    const r = runDgmgrl(get().dgSandbox, input)
    set({ dgSandbox: r.state, dgConsole: [...get().dgConsole.slice(-30), { input, lines: r.lines, error: r.error }] })
  },
  dgReset: () => set({ dgSandbox: applyDgAction(newSandbox(), { type: 'setLatency', ms: get().dgLatencyMs }).state, dgConsole: [] }),
  setDgPaused: (on) => set({ dgPaused: on }),
  setDgSiteName: (key, name) => set({ dgSiteNames: { ...get().dgSiteNames, [key]: name } }),
  racAct: (action) => {
    const r = applyRacAction(get().racSandbox, action)
    set({ racSandbox: r.state })
    return r
  },
  racCommand: (input) => {
    const r = runRacCommand(get().racSandbox, input)
    set({ racSandbox: r.state, racConsole: [...get().racConsole.slice(-30), { input, result: r.result }] })
  },
  racReset: () => set({ racSandbox: newRacSandbox(), racConsole: [] }),
  setRacPaused: (on) => set({ racPaused: on }),
  setRacGrd: (on) => set({ racGrd: on }),
  setRacFix: (fix) => set({ racFix: fix }),
  addRacClients: (n) => set({ racExtraClients: Math.min(60, get().racExtraClients + n) }),

  showHint: (id) =>
    set({
      hintId: id,
      cameraRequest: id ? { kind: 'component', componentId: id, nonce: nextNonce() } : get().cameraRequest,
    }),
}))

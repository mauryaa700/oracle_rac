# Oracle Architecture Explorer

An interactive 3D website that teaches how the Oracle Database works. Learners can
rotate the architecture, click any component to learn what it does, and watch
animated scenarios where a glowing packet travels between the components step by step.

### Scenarios

| Scenario | What it shows | Switches |
| --- | --- | --- |
| How a SELECT query works | Parse (syntax, semantic, library cache), buffer cache lookup, disk read, fetch | Soft parse, Cache hit |
| How an INSERT works | Parse, find a block with free space, small undo (delete ROWID), redo, new row makes the block dirty | Soft parse, Cache hit |
| How a DELETE works | Parse, read the block, full-row undo, redo, row marked deleted (dirty block) | Soft parse, Cache hit |
| How an UPDATE works | Same parse steps, then undo (before image in the undo tablespace), redo change vectors, block turns **red (dirty)** | Soft parse, Cache hit |
| How COMMIT works | SCN assigned (HUD counter), commit record, LGWR flush to the CURRENT group, "Commit complete", **DBWn does NOT write at commit** | |
| How a CHECKPOINT works | CKPT signals DBWn, dirty block written (back to blue), CKPT updates control file + data file headers | |
| How a LOG SWITCH works | Group fills, LGWR switches (CURRENT badge moves), ARCn archives the filled group | ARCHIVELOG mode |
| Connecting to Oracle | Listener on 1521, service check, dedicated server process spawned, PGA allocated, authentication | Shared Server mode (dispatcher + shared servers, UGA in Large Pool) |
| Instance startup | SYSDBA connect, SPFILE read, NOMOUNT (SGA + processes appear), MOUNT (control files open), OPEN (data files + redo open), LREG registration | |
| Instance crash & recovery | Instance flashes red and the SGA vanishes, STARTUP, SMON roll forward (redo), OPEN, SMON roll back (undo), PMON cleanup of a dead session | |
| Read consistency in action | Session A queries at SCN 1000 while Session B updates 7839 (5000 → 9000) and commits at SCN 1005; A follows the ITL to undo and builds a CR clone that still says 5000 | |
| ORA-01555: snapshot too old | Same start, then other sessions fill the undo ring; the **Undo Lab** simulation decides whether B's before image survives or A fails with ORA-01555 | Undo Lab sliders |
| Row locks basics | A and B update different rows of EMP: TX lock + ITL slot + lock byte per row, TM lock in row-exclusive (SX) mode, C reads everything without waiting | |
| Blocking & waiting | B and C queue behind A on row 7839 ("enq: TX - row lock contention"), FIFO handoff on release | A commits / A rolls back / DBA kills session A |
| Deadlock (ORA-00060) | A and B each hold one row and want the other's; after ~3 s Oracle detects the cycle, rolls back the **statement** of one session (ORA-00060, trace file, alert log), which then must COMMIT or ROLLBACK | |
| NOWAIT & WAIT n | `FOR UPDATE NOWAIT` fails at once with ORA-00054, `FOR UPDATE WAIT 5` gives up with ORA-30006 | |
| Lock Lab (sandbox) | Three consoles (A/B/C) and a DBA kill button; every outcome comes from the lock simulator | |

Components that only exist in Shared Server mode use `visibleWhen: 'sharedServer'`; connections can be
`hiddenUntilUsed` so startup/recovery paths only appear while a packet travels on them.

Every step has an explanation, extra notes and a **"Why this matters"** box. A HUD in the top-left of the
3D view shows the live SCN, the CURRENT redo group / log sequence, the EMP block state and the log mode.

Built with React + Vite + TypeScript, React Three Fiber + drei, GSAP, Zustand and
Tailwind CSS. There is no backend: all content lives in typed data files.

---

## Quick start

Requires **Node.js 20.19+ or 22.12+** (Vite 8).

```bash
npm install        # install dependencies
npm run dev        # start the dev server → http://localhost:5173
npm run build      # type-check + production build into dist/
npm run preview    # serve the production build locally
npm test           # Vitest: lock simulator, case engine and scoring tests
```

The production build uses relative paths, so `dist/` can be hosted on any static
host (GitHub Pages, Netlify, Vercel, S3, an Nginx folder...).

### Controls

| Action | How |
| --- | --- |
| Rotate / zoom / pan | Left-drag / scroll / right-drag |
| Inspect a component | Click it, or click its label |
| Play / pause scenario | **Play** button or <kbd>Space</kbd> |
| Previous / next step | **Prev** / **Next** or <kbd>←</kbd> / <kbd>→</kbd> |
| Jump to a step | Click it in the bottom timeline |
| Clear selection | <kbd>Esc</kbd> |
| Branches | "Simulate: statement already parsed (soft parse)" and "Simulate: block already in cache (cache hit)" switches |

### Learning features

- **SQL Playground** (top of the side panel): type a statement, `src/lib/sqlParser.ts` detects SELECT / INSERT /
  UPDATE / DELETE / COMMIT (plus STARTUP, SHUTDOWN ABORT, ALTER SYSTEM CHECKPOINT / SWITCH LOGFILE, CONNECT) and
  plays the matching scenario with your SQL shown. Unsupported SQL (DDL, MERGE, ROLLBACK, PL/SQL, SELECT without
  FROM...) gets a friendly explanation.
- **Quiz mode**: 5 questions per scenario in `src/data/quizzes.ts`. It opens automatically when a scenario finishes
  playing (or via "Take the quiz"). A wrong answer makes the relevant 3D component glow and flies the camera to it.
- **Learning path** page (`#/learning-path`): Beginner → Intermediate → Advanced (`src/data/learningPath.ts`).
  Progress (scenarios played to the end + best quiz score) is saved in `localStorage`; a scenario is mastered
  at 4/5 or better.
- **Compare** page (`#/compare`): soft vs hard parse, dedicated vs Shared Server, side by side, with buttons that
  play each side in 3D.
- **Glossary** page (`#/glossary`): 64 searchable terms by category (`src/data/glossary.ts`) with "Show in 3D".

---

## Folder structure

```
src/
├── App.tsx                 Layout: top bar, 3D canvas (70%), side panel (30%), timeline
├── main.tsx                React entry point
├── index.css               Tailwind + small global styles
├── types.ts                All shared types (components, scenarios, steps...)
│
├── lib/sqlParser.ts        SQL Playground statement classifier
├── components/pages/       Learning path, Compare and Glossary pages
├── data/                   ← CONTENT. Edit these to change what is taught.
│   ├── quizzes.ts          5 questions per scenario (with a hint component)
│   ├── glossary.ts         Glossary terms
│   ├── learningPath.ts     Levels and their scenarios
│   ├── components.ts       Every 3D component: position, colour, description,
│   │                       details, init parameters, related ids, interview question.
│   │                       Also the list of connections (curved tubes).
│   ├── scenarios.ts        Scenarios as pure data + branch resolution (resolveSteps)
│   └── layout.ts           Layer heights, colour families, buffer cache grid maths
│
├── store/
│   └── useExplorerStore.ts Zustand store: selection, hover, current step,
│                           play/pause, speed, simulation switches, camera requests
│
├── animation/              ← GENERIC ENGINE (no scenario-specific code)
│   ├── scenarioEngine.ts   Builds a GSAP timeline for any step (travel + reading hold)
│   ├── paths.ts            Curves between components; packet path for a step
│   └── packetState.ts      Per-frame mutable state shared by GSAP and the scene
│
├── hooks/
│   ├── useScenarioPlayer.ts   Plays the current step, auto-advances while playing
│   ├── useNodeVisual.ts       Hover / select / active / dimmed state + glow animation
│   └── useKeyboardShortcuts.ts
│
├── components/
│   ├── 3d/                 Everything inside the <Canvas>
│   │   ├── ArchitectureScene.tsx Canvas (mode prop: learn | lab | troubleshoot), lights, grid floor, OrbitControls (lazy-loaded)
│   │   ├── ComponentNode.tsx    Picks the right primitive for a component's shape
│   │   ├── MemoryBlock.tsx      Memory areas, redo ring buffer, SGA plate, instance glass box
│   │   ├── BufferCacheGrid.tsx  Buffer cache as ONE instanced mesh of blocks
│   │   ├── ProcessNode.tsx      Background processes, server process, laptop, listener
│   │   ├── DiskFile.tsx         Disk-style cylinders for data/control/redo files
│   │   ├── ConnectionLine.tsx   Curved tubes that light up when used
│   │   ├── DataPacket.tsx       The glowing packet (sphere = message, cube = data block)
│   │   ├── NodeLabel.tsx        Floating, camera-facing HTML labels (drei <Html>)
│   │   ├── CameraRig.tsx        Smooth GSAP camera flights
│   │   ├── LayerLabels.tsx      Captions for the three layers
│   │   └── BoxEdges.tsx         Outline helper
│   └── ui/                 Regular React UI around the canvas
│       ├── TopBar.tsx          Scenario selector, Play/Pause/Prev/Next/Reset, speed, camera
│       ├── SidePanel.tsx       Step explanation, result table, component details
│       ├── Timeline.tsx        Step progress + simulation switches
│       ├── ResultTable.tsx, Legend.tsx, Toggle.tsx, icons.tsx
└── utils/vec.ts
```

---

## How it works

### The 3D scene (three layers, top to bottom)

1. **Client layer** (purple): User Process (laptop), Listener (tower), Server Process (capsule) + its PGA.
2. **Instance layer** (glass box): the SGA plate with the Shared Pool (Library Cache + Data Dictionary
   Cache), the Database Buffer Cache (grid of block cubes), the Redo Log Buffer (ring buffer), Large / Java /
   Streams pools; and the background processes as glowing spheres: ARCn, LGWR, CKPT, SMON, PMON, DBWn, MMON, RECO.
3. **Storage layer** (green): Data Files, Control Files, Online Redo Log Groups 1-3, Archived Redo Logs,
   SPFILE and Password File.

Colour families: memory = blue, processes = orange, files = green, client = purple.

### The generic scenario engine

A scenario is just data (`src/data/scenarios.ts`):

```ts
{
  id, title, summary, sqlExample, result?,
  steps: [{
    id, title, explanation, notes?,
    highlight: ['serverProcess', 'bufferCache'],   // these pulse; everything else dims to 30%
    packetPath: ['dataFiles', 'bufferCache'],      // the packet travels along this path
    packetLabel: 'data block', packetShape: 'cube', packetColor: '#56f0a0',
    cameraTarget: { position: [x, y, z], lookAt: [x, y, z] },
    whyItMatters?: 'Why a DBA should care...',
    condition?: 'cacheHit' | 'cacheMiss' | 'softParse' | 'hardParse' | 'archivelog' | 'noarchivelog',
    effects?: {                                    // world state changes, accumulated step by step
      block?: 'loaded' | 'hit' | 'dirty' | 'written',  // colour of the EMP block in the buffer cache
      scn?: 2201457, currentRedoGroup?: 2, logSequence?: 42,  // HUD + CURRENT badge
      instanceStatus?: 'MOUNTED',                  // HUD
      hide?: [...], show?: [...],                  // components vanish / appear (crash, NOMOUNT, server spawn)
      close?: [...], open?: [...],                 // files dimmed until the instance opens them
      alert?: [...], clearAlert?: [...],           // components flashing red
    },
    targetBlock?: true,                            // packet goes to the EMP block, not the cache centre
    showResult?: true,                             // show the result table
  }]
}
```

`useScenarioPlayer` reads the current step and asks `createStepTimeline` (GSAP) to move the packet
along the step's path, then hold for reading time. When the timeline finishes and the player is
playing, it advances. Connections light up automatically when the packet uses them, the camera flies
to `cameraTarget` when *Auto camera* is on, and branch steps are filtered by `resolveSteps`.

**Nothing in the engine knows about SELECT.** That is what makes new scenarios cheap.

A scenario can also set `initialState` (for example COMMIT starts with the block already dirty and
SCN 2201456). Shared steps are plain functions: `makeParseAndReadSteps()` gives the parse + block read
steps used by both SELECT and UPDATE. The simulation switches shown under the timeline are picked
automatically from the conditions a scenario uses.

### Adding a new scenario (example: instance startup)

1. Append an object to `scenarios` in `src/data/scenarios.ts`, for example steps:
   SPFILE → instance ("NOMOUNT: SGA allocated, processes started"), instance → control files ("MOUNT"),
   control files → data files and redo groups ("OPEN").
2. If a hop doesn't have a connection yet, add one to `connections` in `src/data/components.ts`
   (e.g. `{ id: 'c-x-y', from: 'x', to: 'y' }`). The packet still travels without it, but the tube
   won't light up.
3. Done. It appears in the scenario dropdown automatically.

### Adding a new component

Add an entry to `components` in `src/data/components.ts` with a `shape`
(`box`, `ring`, `sphere`, `capsule`, `cylinder`, `cylinders`, ...), a `position` and its teaching content.
The scene, labels, side panel and scenario engine pick it up automatically.

---

## Read Consistency & Undo module

Two scenarios tagged `module: 'undo'` in `scenarios.ts`. They play through the same engine as every other
scenario. The module tag swaps the generic user/server process for **Session A** (blue) and **Session B** (red), each
with a server process and PGA, and adds the module-only components (`module: 'undo'` in `components.ts`): other
sessions, a cached undo block and the CR clone.

| Piece | File |
| --- | --- |
| Ring-buffer simulation (free → expired → AUTOEXTEND → GUARANTEE → steal oldest unexpired) | `src/simulation/undoSimulator.ts` |
| Undo tablespace drawn as a ring of undo blocks (orange active, yellow unexpired, gray expired) | `src/components/3d/UndoRing.tsx` |
| Ghost copy of the data block rolled back to SCN 1000 | `src/components/3d/CRCloneBlock.tsx` |
| Dashed ITL → undo pointer (glows when followed, breaks red when the undo is gone) | `src/components/3d/ITLPointer.tsx` |
| Data block card (row value + ITL entry) and session badges | `src/components/3d/UndoModuleLayer.tsx` |
| Sliders and presets, simulation log | `src/components/ui/UndoLabPanel.tsx` |
| SCN timeline with markers | `src/components/ui/ScnTimeline.tsx` |
| Session A vs Session B split view, summary cards | `src/components/ui/SessionCompareView.tsx` |
| 2D fallback of all of the above | `src/components/2d/Undo2D.tsx` |

How the ORA-01555 ending is chosen: steps can have `condition: 'undoSurvives'` or `'undoOverwritten'`.
`resolveSteps` asks `getUndoSimulation(undoLab)` for the outcome, so the branch comes from the simulation of the
current slider values, not from a hard-coded switch. Steps change the demo state through `effects.undo`
(row value, ITL state, clone, Session A progress, ring phase, error toast), and carry `views` (V$ views and
parameters) and `scnMarker` (SCN timeline) fields.

## Locks & Deadlocks module

Four scenarios and the Lock Lab, tagged `module: 'locks'`. They reuse Session A/B, server processes, the
buffer cache block, the ITL and the SCN HUD, and add Session C, an EMP "shelf" (the block with ITL slots and
a TM band) and four row tiles (7369, 7499, 7839, 7902) with lock bytes and session-colored padlocks.

| What | Where |
| --- | --- |
| Lock simulator: TX/TM locks, ITL slots, FIFO queues, wait-for graph + DFS cycle detection, deadlock statement rollback, NOWAIT / WAIT n, DBA kill | `src/simulation/lockSimulator.ts` |
| Unit tests (cycle detection, queue order, deadlock statement rollback, NOWAIT, WAIT n, kill) | `src/simulation/lockSimulator.test.ts` |
| Shelf, row tiles, padlocks, TM band, wait queue, reach arrows, session badges | `src/components/3d/locks/` |
| Lock monitor (V$SESSION / V$LOCK), wait-for graph, error toasts, Lock Lab consoles, summaries | `src/components/ui/LockMonitor.tsx`, `WaitForGraph.tsx`, `LockToast.tsx`, `LockLabPanel.tsx`, `LockSummaries.tsx` |
| Optional sounds (off by default) | `src/hooks/useLockSounds.ts` |
| 2D fallback | `src/components/2d/Locks2D.tsx` |

How it works: steps carry `lockActions` (for example `{ type: 'update', session: 'A', row: '7839' }` or
`{ type: 'tick', seconds: 2 }`). The store replays the actions of every step up to the current one through
`applyLockAction`, so who waits, who is blocked, which session gets ORA-00060 and when are all computed by the
simulator, never hard-coded. The Lock Lab feeds the same function from the consoles with a real-time clock.

Run the simulator tests with `npm test` (Vitest).

## Learn, Lab and Troubleshoot tabs

The top bar has three tabs that share one 3D scene (`src/components/3d/ArchitectureScene.tsx`, `mode` prop):

| Tab | Route | Scene mode | What it is |
| --- | --- | --- | --- |
| Learn | `#/learn` | `learn` | The guided scenarios (unchanged) |
| Lab | `#/lab/undo`, `#/lab/lock` | `lab` | Free play: the Undo Lab sliders or the Lock Lab consoles |
| Troubleshoot | `#/troubleshoot`, `#/troubleshoot/:caseId` | `troubleshoot` | Scored troubleshooting cases |

Routing uses React Router's `HashRouter` (`src/app/routes.tsx`), so it works on any static host and in the
preview frame without rewrite rules. Old links (`#explorer`, `#glossary`…) are redirected. Every tab switch calls
`enterMode()` in the store, which resets the scene state (step, selection, lock and undo simulators, options), so a
case never inherits highlights or state from Learn.

### Troubleshoot mode: how it reuses the scene and the simulators

- **Same scene, no spoilers.** A case loads an existing scenario as its "host" (for example `lock-lab` for lock
  cases, `snapshot-too-old` for the undo case, `log-switch` for archiving) to get the right cast of components, plus
  per-case `show` / `hide` lists. In `troubleshoot` mode the scene does not mount packets or the module overlays
  (padlocks, wait queues, wait-for graph), auto-rotate and auto camera are off, and there is no step panel.
  Everything looks normal until you investigate.
- **Same simulators.** A case's `initialState.lockSim` is built with `replayLockActions` from
  `lockSimulator.ts`, and the case engine keeps ticking it, so waits grow, timeline events add waiters, and in
  Case 3 a new deadlock is really detected by the simulator and written to the alert log. The undo case feeds its
  settings to `undoSimulator.ts`. Redo groups fill and switch, and a stuck ARCn retries and logs ORA-19809.
- **Inspect.** Clicking a component (3D or 2D) calls the case's `inspectables[componentId]`, a function of the
  live case state, and adds its clues to the Evidence Notebook. Each inspect and each console query = 1 step.
- **DBA Console.** `src/data/consoleQueries.ts` generates V$SESSION, V$LOCK, V$UNDOSTAT, V$LOG, V$SYSTEM_EVENT,
  V$SYSMETRIC, V$RECOVERY_FILE_DEST, V$PARAMETER, DBA_CONSTRAINTS, DBA_CONS_COLUMNS, DBA_IND_COLUMNS and
  DBA_DATA_FILES from the case state, and a small parser runs `SELECT cols FROM view [WHERE … AND …] [ORDER BY …]`
  over them (`=`, `<>`, `>`, `<`, `LIKE`, `IN`, `IS [NOT] NULL`), plus `show alert log` and `show trace file`.
  Anything else gets "This simulated console supports diagnostic queries only."
- **Replay.** The results page plays the case's `replayScenarioId` through the normal scenario engine
  (highlights, packets and explanations on). New replay scenarios (`unindexed-fk`, `commit-per-row`,
  `archiver-stuck`) are marked `hidden` so they don't appear in Learn.

### Files

| What | Where |
| --- | --- |
| Routes, URL ↔ store sync | `src/app/routes.tsx` |
| Pages | `src/pages/LearnPage.tsx`, `LabPage.tsx`, `TroubleshootLibrary.tsx`, `TroubleshootCase.tsx` |
| Shared scene with `mode` prop | `src/components/3d/ArchitectureScene.tsx`, `src/components/ui/SceneViewport.tsx` |
| Case type | `src/engine/caseTypes.ts` |
| Case engine (load, tick, timeline, inspect, query, hints, pause) + store | `src/engine/caseEngine.ts`, `src/engine/caseViews.ts` |
| Scoring + tests | `src/engine/scoring.ts`, `src/engine/scoring.test.ts`, `src/engine/caseEngine.test.ts` |
| The 6 cases | `src/data/cases.ts` |
| Console views, parser, query library | `src/data/consoleQueries.ts` |
| UI | `src/components/ui/SymptomCard.tsx`, `EvidenceNotebook.tsx`, `DbaConsole.tsx`, `InspectPopup.tsx`, `DiagnosisForm.tsx`, `ResultsPage.tsx`, `RankBadge.tsx` |
| Learn module completion, case scores (localStorage) | `src/store/progressStore.ts` |

### The Case type (abridged)

```ts
type Case = {
  id, title, difficulty: 'Beginner' | 'Intermediate' | 'Advanced', relatedModule: 'locks' | 'undo' | 'commit' | 'archiving',
  symptom: { reporter, message, time, errorText? },
  clockStart: 'YYYY-MM-DD HH:MM:SS',
  scene: { hostScenarioId, show?, hide?, camera? },
  initialState: { lockSim?: LockSimState, undoSim?: UndoSimState, redo?: RedoState, archive?: ArchiveState },
  sessions: CaseSession[],            // V$SESSION rows; `lock: 'A'` binds a row to the lock simulator
  data: CaseData,                     // parameters, wait events, metrics, constraints, indexes, alert log, trace file
  timeline?: { at, lockActions?, join?, message?, alert? }[],
  inspectables: { [componentId]: InspectInfo | (state) => InspectInfo },
  consoleQueries: { [viewId]: { clues?, rowClues?: { clue, column, equals }[] } },
  clues: { id, text, isKey, isRedHerring }[],
  diagnosisOptions, correctDiagnosisId, fixOptions, correctFixId, preventionOptions, correctPreventionId,
  hints: [string, string, string], parSteps,
  replayScenarioId, replayOptions?, replayUndoLab?, explanation, dbaSql: string[],
}
```

To add a case, append an object to `cases` in `src/data/cases.ts`. Nothing else needs to change.

### Scoring (`src/engine/scoring.ts`)

| Part | Points |
| --- | --- |
| Root cause | 40 |
| Key evidence | 20, shared over the case's key clues, -5 per red herring selected |
| Immediate fix | 20 |
| Long-term prevention | 10 |
| Efficiency bonus | up to 10: full at or under the case's par, -1 per extra step, only with the right root cause backed by at least one key clue |
| Hints | -5 each (max 3, each more specific) |
| Pause time | -2 per use |

Badges: Junior DBA (<50), DBA (50-79), Senior DBA (80-94), Oracle Ace (95+). Best score, attempts and badge per case
are saved in `localStorage`; the library shows a DBA rank from the average best score of solved cases. A case
unlocks when every scenario of its Learn module has been played to the end; "Practice mode" on the library page
opens all cases.

### The cases

| # | Case | Level | Module | Root cause |
| --- | --- | --- | --- | --- |
| 1 | The order screen is hanging | Beginner | Locks | Idle session with an uncommitted UPDATE blocks the order sessions (enq: TX - row lock contention); red herring: a CPU-heavy report |
| 2 | Nightly report fails with ORA-01555 | Beginner | Undo | 2-hour report vs a fixed 2 GB undo tablespace under a heavy batch (MAXQUERYLEN ≫ TUNED_UNDORETENTION, SSOLDERRCNT = 1) |
| 3 | Random ORA-00060 in the app | Intermediate | Locks | Two batch jobs lock the same rows in opposite order (alert log → trace file → deadlock graph) |
| 4 | Deleting a customer freezes the order system | Advanced | Locks | Unindexed foreign key ORDERS.CUSTOMER_ID: the DELETE requests a share TM lock on ORDERS (enq: TM - contention) |
| 5 | Every save takes 2-3 seconds | Intermediate | Commit / redo | Commit per row + slow redo storage (log file sync, log file parallel write); red herring: buffer cache hit ratio |
| 6 | The whole database stopped accepting changes | Advanced | Redo / archiving | FRA 100% full, ARCn fails (ORA-19809), log file switch (archiving needed) |
| 7 | The customer lookup became slow after the data migration | Intermediate | Plans | Migration did not recreate the function-based index on UPPER(email): TABLE ACCESS FULL CUSTOMERS (db file scattered read); red herring: CPU busy from a batch job |

## Execution Plans & B-tree Indexes module

Four Learn scenarios, a third Lab (**Lab → Index Lab**, `#/lab/index`) and Troubleshoot Case 7.

| Scenario | What it shows |
| --- | --- |
| Plans 1: One row, full scan vs index unique scan | `empno = 7839` on EMP_BIG (100,000 rows, 1,250 blocks): full scan up to the HWM in multiblock reads vs root → branch → leaf → ROWID (4 blocks) |
| Plans 2: Range scan and the selectivity crossover | `sal BETWEEN :lo AND :hi` with a selectivity slider (0.1%–50%), clustering factor GOOD/BAD, live cost bars and the crossover |
| Plans 3: Why isn't my index used? | `UPPER(ename)`, `LIKE '%ING'`, implicit `TO_NUMBER(emp_code)`, low-selectivity `deptno = 10`; then the fixes (FBI, string literal) |
| Plans 4: Reading an execution plan | DBMS_XPLAN table + the same plan as a tree, execution order 3 → 2 → 5 → 4 → 1 → 0, EXPLAIN PLAN vs DISPLAY_CURSOR, stale statistics fixed with DBMS_STATS |

### How it plugs in

* `Scenario.module = 'plans'`. `SceneViewport` sees the module and renders the split view instead of the architecture scene
  (`components/3d/plan/SplitPlanView.tsx`, or `components/2d/Plan2D.tsx` in 2D mode). Nothing in the architecture scene changed.
* Steps keep the normal shape (title, explanation, whyItMatters, views...) and add `step.plan` (`PlanStepSpec` in `types.ts`):
  the phase of each viewport (`left: idle | scan | done`, `right: idle | walk | rowid | walk-rowid | done | ignored`),
  per-step settings overrides (column, operator, FBI...), and flags for the comparison card, both plans, cost bars, the
  "Index ignored" stamp and the plan-tree layout. The normal player (Play / Next / timeline) drives them; `travelSeconds`
  sets the animation length.
* `getPlanSettings()` in the store merges the scenario's base settings, the step overrides and the live controls
  (cache toggle; slider and clustering toggle when `scenario.plan.interactive`). The Index Lab is a `planSandbox` scenario
  whose settings are `store.planLab`.
* `animation/planAnim.ts` turns the current step (or the Race / Animate button) into progress values for both sides, read
  every frame by the 3D scene and the 2D canvas, and computes the HUD counters.

### Files

| File | Role |
| --- | --- |
| `simulation/planSimulator.ts` (+ `.test.ts`, 17 tests) | Index height from table size, leaf blocks, selectivity, clustering factor, simplified costs, plan choice, index-usability rules (function, leading wildcard, implicit conversion, IS NULL, no index), block counters, join and stale-stats plans |
| `components/3d/plan/SplitPlanView.tsx` | One `<Canvas>`, two drei `<View>`s; full scan scene, index scene, plan tree scene |
| `components/3d/plan/TableBlockGrid.tsx`, `HwmLine.tsx` | EMP_BIG as an InstancedMesh, lit in MBRC chunks; empty blocks above the stepped HWM line |
| `components/3d/plan/BTree.tsx`, `RowidArrow.tsx` | Root / branch / leaf blocks (leaves instanced, doubly linked), hover key ranges, ROWID arrows to the table blocks |
| `components/3d/plan/PlanTree.tsx`, `planTreeLayout.ts` | Plan as a tree, execution order (post-order), rows flowing up |
| `components/3d/plan/ViewRig.tsx`, `Label3D.tsx`, `planLayout.ts` | Camera + OrbitControls per viewport with "Sync cameras"; sprite labels; shared geometry |
| `components/2d/Plan2D.tsx` | Canvas fallback with the same layout |
| `components/ui/BlockCounterHud.tsx` | Consistent gets, physical reads, I/O calls, simulated time per side (aria-live), speed, Race, cache toggle, comparison card |
| `components/ui/CostBars.tsx`, `PlanTable.tsx`, `PlanOverlays.tsx`, `PlanStepExtras.tsx`, `IndexLabPanel.tsx` | Cost bars + crossover chart, DBMS_XPLAN-style table and SVG tree, viewport titles / wait events / stamp, scenario 2 controls, Index Lab |
| `data/planScenarios.ts` | The four scenarios and the Index Lab sandbox |
| `data/quizzes.ts`, `glossary.ts`, `learningPath.ts` | 6 shared questions, 9 terms (HWM, B-tree, ROWID, clustering factor...), path entries |
| `data/cases.ts`, `data/consoleQueries.ts` | Case 7; new console views DBA_INDEXES, DBA_IND_EXPRESSIONS, V$SQL and `SELECT * FROM TABLE(DBMS_XPLAN.DISPLAY_CURSOR('<sql_id>'))` |

### Accuracy notes

* The cost model is a **simplified teaching model** and is labelled as such everywhere costs appear:
  full scan = blocks below HWM ÷ MBRC (8); index = BLEVEL + leaf blocks read + selectivity × clustering factor.
  It reproduces the shape of the trade-off (crossover ≈ 9% with a good clustering factor, ≈ 0.15% with a bad one), not Oracle's numbers.
* Teaching capacities: 200 entries per leaf block and 100 children per branch block, so EMP_BIG_PK has height 3.
  Real 8 KB blocks hold more entries; a real 100,000-row index often has BLEVEL 1.
* Full scans read up to the HWM with "db file scattered read" (large serial scans may use "direct path read");
  index and ROWID access use "db file sequential read". B-tree indexes store no entry when all indexed columns are NULL.

## Data Guard tab

A top-level **Data Guard** tab (`#/dataguard`) with three sub-tabs:

- **Learn** (`#/dataguard`): eight guided scenarios on a two-site scene (Primary - Mumbai, Standby - Hyderabad, optional Observer - Bangalore):
  DG1 architecture tour, DG2 a COMMIT travels to the standby, DG3 protection modes (pick Max Performance / Max Availability / Max Protection under the scene,
  then cut the network), DG4 network outage and gap resolution, DG5 switchover, DG6 failover with RPO/RTO and reinstate, DG7 Fast-Start Failover, DG8
  Active Data Guard and snapshot standby. A WAN latency slider changes how long redo takes to cross and how long a SYNC commit waits.
- **Sandbox** (`#/dataguard/sandbox`): a live configuration driven by buttons or a DGMGRL console (`SHOW CONFIGURATION`, `SHOW DATABASE`,
  `VALIDATE DATABASE`, `SWITCHOVER TO`, `FAILOVER TO`, `REINSTATE DATABASE`, `ENABLE/DISABLE FAST_START FAILOVER`,
  `EDIT CONFIGURATION SET PROTECTION MODE AS`, `EDIT DATABASE … SET STATE`, `CONVERT DATABASE`). The site labels are editable.
- **Cases** (`#/dataguard/cases`): three incidents (standby reports show old data, slow commits after enabling SYNC, a gap that never closes).
  They are also listed in the Troubleshoot tab under the **Data Guard** filter. The console adds V$DATABASE, V$DATAGUARD_STATS,
  V$DATAGUARD_PROCESS, V$ARCHIVE_GAP, V$ARCHIVED_LOG and DGMGRL SHOW / VALIDATE.

Everything comes from `src/simulation/dataGuardSimulator.ts` (redo generation, transport, gap resolution, Redo Apply, protection-mode rules,
role changes, observer) and `src/simulation/dgmgrl.ts` (the broker console). Both are covered by unit tests. Rules it enforces:
Data Guard ships redo, never data files; Maximum Protection never runs unprotected (the primary shuts down instead); Maximum Availability
stalls for NET_TIMEOUT and then runs unprotected until it resynchronizes; reinstating a failed primary needs Flashback Database.
All timings are simplified for teaching. Files: `src/data/dgComponents.ts`, `src/data/dgScenarios.ts`, `src/data/dgCases.ts`,
`src/components/3d/dg/DataGuardScene.tsx`, `src/components/2d/DataGuard2D.tsx`, `src/components/ui/DgHud.tsx`,
`src/components/ui/DgSandboxPanel.tsx`, `src/components/ui/DgStepExtras.tsx`, `src/pages/DataGuardPage.tsx`.

## RAC tab

A top-level **RAC** tab (`#/rac`) with three sub-tabs:

- **Learn** (`#/rac`): six guided scenarios on a cluster scene (2 node racks, a 3rd in RAC3; each with a compact instance: SGA with
  buffer cache, shared pool and redo log buffer, LMON, LMD0, LMSn, LCK0, DBWn, LGWR, SMON, PMON and a CRS · CSS · EVM badge;
  ASM +DATA with shared data/control files plus one redo thread and undo tablespace per instance; voting disks and OCR in +CRS;
  the private interconnect; the public network with node VIPs, 3 SCAN listeners and a DNS sign):
  RAC1 architecture tour (GV$ views, srvctl, crsctl, olsnodes), RAC2 SCAN and services (with an "Add clients" button),
  RAC3 Cache Fusion (2-way, 3-way via the master, CR copy, disk read, transfer counters), RAC4 node crash and instance recovery
  (heartbeats stop, misscount, eviction, VIP failover, FAN/TAF, GRD brownout and remastering, roll forward with redo thread 1,
  roll back with UNDOTBS1), RAC5 split brain (voting disks: larger sub-cluster, then lowest node number), RAC6 hot block ping-pong
  (gc buffer busy acquire/release, with fix toggles: sequence CACHE + NOORDER, reverse key index, hash-partitioned index, service
  partitioning). A **GRD overlay** toggle tags each block with its master; the HUD shows per-node load, interconnect vs disk reads,
  gc wait counters and the cluster status.
- **Sandbox** (`#/rac/sandbox`): add/remove node3, kill/restart nodes, cut/restore interconnect and public NICs, add clients
  (through SCAN with FAN/TAF, or to a host name), create and relocate services, choose the workload (own data or shared hot
  blocks), the sequence CACHE/ORDER and the index type, and request blocks by hand. Console: `srvctl status database -d orcl`,
  `srvctl status service`, `srvctl relocate service`, `srvctl add service`, `srvctl status scan_listener`, `srvctl status vip`,
  `crsctl stat res -t`, `crsctl check cluster -all`, `crsctl query css votedisk`, `crsctl get css misscount`, `olsnodes -n -s`,
  `ocrcheck` and SELECTs on GV$INSTANCE, GV$SESSION, GV$SYSTEM_EVENT, GV$SYSSTAT, GV$CR_BLOCK_SERVER, GV$GES_ENQUEUE,
  GV$ACTIVE_SERVICES and GV$CLUSTER_INTERCONNECTS.
- **Cases** (`#/rac/cases`): RAC-A "App got slower after adding node 2", RAC-B "Node 2 keeps rebooting at night",
  RAC-C "Users lose connections for minutes when a node fails". They are also listed in the Troubleshoot tab under the **RAC** filter.

Everything comes from `src/simulation/racSimulator.ts` (membership and heartbeats, misscount and eviction, split-brain resolution,
GRD masters and holders, 2-way / 3-way / CR / disk selection, SCAN and service routing, VIP and service failover, FAN, instance
recovery by a surviving instance from the failed instance's redo thread, the hot-block workload and its fixes) and
`src/simulation/racConsole.ts` (the commands and GV$ views). Both are covered by unit tests. All timings are simplified for
teaching (the 30 s misscount is compressed in the animations). Files: `src/data/racComponents.ts`, `src/data/racScenarios.ts`,
`src/data/racCases.ts`, `src/data/racVisual.ts`, `src/components/3d/rac/RacScene.tsx`, `src/components/2d/Rac2D.tsx`,
`src/components/ui/RacHud.tsx`, `src/components/ui/RacSandboxPanel.tsx`, `src/components/ui/RacStepExtras.tsx`,
`src/pages/RacPage.tsx`, `src/data/sqlSelect.ts` (the shared SELECT parser).

## Landing page, mobile and accessibility

- **Landing page** (no `#` in the URL): the full 3D architecture rotates slowly behind the headline.
  "Start Learning" opens the explorer (`#/learn`). The logo in the top bar goes back home.
- **2D fallback** (`src/components/2d/Diagram2D.tsx`): an SVG drawing of the same diagram, built from the
  same `components.ts` / `scenarios.ts` data, with the same packet animation, highlights and click-to-inspect.
  `src/lib/renderMode.ts` picks it automatically when the screen is narrower than 768 px, WebGL is missing,
  or the GPU is a software renderer (SwiftShader / llvmpipe). The **2D view / 3D view** button overrides
  the choice and remembers it in `localStorage`. If the WebGL context is lost or the scene throws,
  an error boundary switches to 2D instead of showing a blank page.
- **Keyboard**: <kbd>Space</kbd> play/pause, <kbd>←</kbd>/<kbd>→</kbd> previous/next step, <kbd>Esc</kbd> close details.
  On the step timeline, <kbd>←</kbd>/<kbd>→</kbd>/<kbd>Home</kbd>/<kbd>End</kbd> move between steps.
  In the 2D diagram every component is focusable with <kbd>Tab</kbd> and opens with <kbd>Enter</kbd>.
  A "Skip to step details" link appears on the first <kbd>Tab</kbd>.
- **Captions**: every animation step gets a visible caption (toggle "Captions") and is announced to screen
  readers through an `aria-live` region. `prefers-reduced-motion` stops the hero rotation and camera flights.

## Deploy to Vercel

The app is a static Vite build, so no server code is needed. Routing uses `#hash` URLs, so no rewrites are
needed either. `vercel.json` sets the build settings and long-lived caching for the hashed files in `/assets`.

**Option A: from the Vercel dashboard (easiest)**

1. Push the project to a GitHub (or GitLab / Bitbucket) repository:
   ```bash
   git init && git add . && git commit -m "Oracle Architecture Explorer"
   git branch -M main
   git remote add origin https://github.com/<you>/oracle-architecture-explorer.git
   git push -u origin main
   ```
2. Go to <https://vercel.com/new>, sign in with GitHub and **Import** the repository.
3. Vercel detects **Vite**. Check: Build command `npm run build`, Output directory `dist`, Install command `npm install`.
4. Click **Deploy**. After about a minute you get a URL like `https://oracle-architecture-explorer.vercel.app`.
5. Every later `git push` to `main` redeploys automatically; pushes to other branches get preview URLs.

**Option B: from your terminal with the Vercel CLI**

```bash
npm i -g vercel        # once
vercel login           # once
vercel                 # first run links the folder and creates a preview deployment
vercel --prod          # deploy to production
```

**Custom domain**: Project → Settings → Domains → add your domain and follow the DNS instructions.

**Node version**: the build needs Node 20.19+ (set in `package.json` → `engines`); Vercel's default Node is fine.

## Performance notes

- Lighthouse-minded: the static loading screen is inline in `index.html`, so first paint does not wait
  for JavaScript. Pages, the 3D scene and the 2D diagram are separate lazy-loaded chunks.
- Device pixel ratio is capped at 1.75 and `AdaptiveDpr` lowers it while the camera moves.
- The 3D scene stops rendering (`frameloop="never"`) while another page or the 2D view is shown.
- The buffer cache (100 blocks) is drawn with a single **instanced mesh** (one draw call).
- The whole 3D bundle (three.js, R3F, drei) is **lazy-loaded** so the UI shell paints first.
- Per-frame animation (packet position, glow, pulses) runs in `useFrame` with mutable refs.
  React only re-renders when the step, hover or selection changes.
- Materials are shared per component and animated in place; no per-frame allocations.

## Known limitations / next ideas

- Natural next scenarios: ROLLBACK, flashback query, RMAN backup.
- TEMP is described in text but not yet modelled as a separate 3D object.
- Phones get the 2D diagram; the 3D view is designed for desktop (≥ 1280 px wide).
- Workaround in `ArchitectureScene.tsx`: the first drei `<Html>` in this Canvas never reaches the DOM,
  so an empty one is mounted first.

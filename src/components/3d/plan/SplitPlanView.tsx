import { View } from '@react-three/drei'
import { Canvas, useFrame } from '@react-three/fiber'
import { useMemo, useRef, useState, type RefObject } from 'react'
import * as THREE from 'three'
import { planAnim } from '../../../animation/planAnim'
import { rowidFor, type PlanSettings } from '../../../simulation/planSimulator'
import { getCurrentStep, getPlanSettings, useExplorerStore } from '../../../store/useExplorerStore'
import type { Vec3 } from '../../../types'
import { PlanOverlays, planLinesForStep, TreeSidePanel } from '../../ui/PlanOverlays'
import { BTree, treeGeometry, type TreeGeometry } from './BTree'
import { HwmLine } from './HwmLine'
import { Label3D } from './Label3D'
import { PlanTree } from './PlanTree'
import { planTreePositions } from './planTreeLayout'
import { cubePos, GRID_W, indexLayout, tableLayout, type IndexLayout, type TableLayout } from './planLayout'
import { RowidArrow, rowidPoint } from './RowidArrow'
import { TableBlockGrid } from './TableBlockGrid'
import { ViewRig, type Fit } from './ViewRig'

/**
 * Execution plans split view: ONE <Canvas> with two drei <View>s (scissored viewports),
 * each with its own camera and OrbitControls. Left: full table scan of EMP_BIG up to the HWM.
 * Right: the B-tree walk and the ROWID lookups. Scenario 4 swaps in the plan tree.
 */
export default function SplitPlanView() {
  const container = useRef<HTMLDivElement>(null)
  const leftRef = useRef<HTMLDivElement>(null)
  const rightRef = useRef<HTMLDivElement>(null)
  const settings = useExplorerStore((s) => getPlanSettings(s))
  const spec = useExplorerStore((s) => getCurrentStep(s)?.plan)
  const tree = spec?.layout === 'tree'

  return (
    <div ref={container} className="absolute inset-0 bg-[#050817]">
      <div ref={leftRef} data-plan-left className={`absolute inset-y-0 left-0 ${tree ? 'w-full md:w-[56%]' : 'w-1/2 border-r border-white/10'}`} />
      {!tree && <div ref={rightRef} className="absolute inset-y-0 right-0 w-1/2" />}
      <Canvas
        eventSource={container as RefObject<HTMLElement>}
        className="!pointer-events-none !absolute inset-0"
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        dpr={[1, 1.75]}
        onCreated={({ gl }) => gl.setClearColor('#050817')}
      >
        {tree ? (
          <View track={leftRef as RefObject<HTMLElement>}>
            <TreeScene track={leftRef} />
          </View>
        ) : (
          <>
            <View track={leftRef as RefObject<HTMLElement>}>
              <FullScanScene settings={settings} track={leftRef} />
            </View>
            <View track={rightRef as RefObject<HTMLElement>}>
              <IndexScene settings={settings} track={rightRef} />
            </View>
          </>
        )}
      </Canvas>
      {tree ? <TreeSidePanel /> : <PlanOverlays settings={settings} />}
    </div>
  )
}

function Lights() {
  return (
    <>
      <ambientLight intensity={0.75} />
      <directionalLight position={[4, 8, 10]} intensity={1.6} />
      <directionalLight position={[-6, -3, 6]} intensity={0.4} color="#93c5fd" />
    </>
  )
}

// ─────────────────────────────── left: full table scan ───────────────────────────────

function FullScanScene({ settings, track }: { settings: PlanSettings; track: RefObject<HTMLDivElement | null> }) {
  const layout = useMemo(() => tableLayout(settings), [settings])
  const sp = GRID_W / layout.cols
  const totalRows = Math.ceil((layout.cubes + layout.emptyCubes) / layout.cols)
  const y0 = -((totalRows - 1) * sp) / 2
  const fit: Fit = useMemo(() => ({ w: GRID_W + 1.2, h: totalRows * sp + 1.6, cx: 0, cy: 0.3 }), [totalRows, sp])
  return (
    <>
      <ViewRig track={track} fit={fit} side="left" />
      <Lights />
      <TableBlockGrid layout={layout} spacing={sp} y0={y0} mode="scan" progress={() => planAnim.left} hoverSide="left" />
      <HwmLine layout={layout} spacing={sp} y0={y0} />
      <Label3D
        text={`EMP_BIG · ${layout.blocks.toLocaleString('en-US')} blocks below the HWM${layout.blocksPerCube > 1 ? ` (1 cube = ${layout.blocksPerCube} blocks)` : ''}`}
        position={[0, y0 - sp - 0.25, 0.2]}
        size={0.3}
        color="#bae6fd"
      />
    </>
  )
}

// ─────────────────────────────── right: index access ───────────────────────────────

const MINI_TOP = -0.55
const MINI_BOTTOM = -3.8

function miniGrid(t: TableLayout) {
  const sp = GRID_W / t.cols
  const rows = Math.ceil(t.cubes / t.cols)
  const ySp = Math.min(sp, (MINI_TOP - MINI_BOTTOM) / Math.max(1, rows))
  return { sp, ySp, y0: MINI_BOTTOM + ySp / 2 }
}

function IndexScene({ settings, track }: { settings: PlanSettings; track: RefObject<HTMLDivElement | null> }) {
  const spec = useExplorerStore((s) => getCurrentStep(s)?.plan)
  const lab = useExplorerStore((s) => s.scenarioId === 'index-lab')
  const layout = useMemo(() => indexLayout(settings), [settings])
  const tl = useMemo(() => tableLayout(settings), [settings])
  const geo = useMemo(() => treeGeometry(layout), [layout])
  const mini = miniGrid(tl)
  const dim = !layout.usable || spec?.right === 'ignored'
  const targetPos = useMemo(
    () => layout.tableTargets.map((b) => cubePos(Math.min(tl.cubes - 1, Math.floor(b / tl.blocksPerCube)), tl.cols, mini.sp, mini.y0, mini.ySp)),
    [layout, tl, mini.sp, mini.y0, mini.ySp],
  )
  const fit: Fit = useMemo(() => ({ w: GRID_W + 1.6, h: 9.4, cx: 0, cy: 0.45 }), [])
  const showPath = !dim && (lab || (spec?.right ?? 'idle') !== 'idle')

  return (
    <>
      <ViewRig track={track} fit={fit} side="right" />
      <Lights />
      <BTree
        settings={settings}
        layout={layout}
        geo={geo}
        dim={dim}
        walk={() => (showPath ? Math.min(1, planAnim.right) : 0)}
        range={() => (showPath && !layout.unique ? Math.max(0, Math.min(1, planAnim.right - 1)) : 0)}
      />
      <Label3D text={`${layout.indexName} · height ${layout.height} (BLEVEL ${layout.height - 1})`} position={[0, 5.15, 0.2]} size={0.3} color="#ddd6fe" />
      <TableBlockGrid
        layout={tl}
        spacing={mini.sp}
        ySpacing={mini.ySp}
        y0={mini.y0}
        depth={0.08}
        mode="targets"
        hoverSide="right"
        targets={layout.tableTargets}
        progress={() => {
          if (!showPath) return 0
          const q = Math.max(0, Math.min(1, planAnim.right - 1))
          return layout.unique ? (q >= 0.98 ? 1 : 0) : q * layout.tableTargets.length
        }}
      />
      <Label3D text="EMP_BIG (table blocks)" position={[-GRID_W / 2 + 1.4, MINI_TOP + 0.3, 0.2]} size={0.24} color="#bae6fd" bg={null} />
      {showPath && <IndexMotion settings={settings} layout={layout} geo={geo} targets={targetPos} />}
    </>
  )
}

/** Packet walking the tree, the leaf entry popup and the ROWID arrows. */
function IndexMotion({ settings, layout, geo, targets }: { settings: PlanSettings; layout: IndexLayout; geo: TreeGeometry; targets: Vec3[] }) {
  const packet = useRef<THREE.Mesh>(null)
  const [arrows, setArrows] = useState(0)
  const [entry, setEntry] = useState(false)
  const [a, b] = layout.leafRange
  const leafFor = (i: number, n: number): Vec3 => {
    const x = geo.leafXs[Math.round(a + ((b - a) * i) / Math.max(1, n - 1))]
    return [x, geo.path[geo.path.length - 1][1] - 0.18, 0.1]
  }

  useFrame(() => {
    const r = planAnim.right
    const pk = packet.current
    const n = layout.unique ? 1 : targets.length
    const q = Math.max(0, Math.min(1, r - 1))
    const wantArrows = r <= 1 ? 0 : layout.unique ? 1 : Math.min(n, Math.ceil(q * n - 1e-6))
    if (wantArrows !== arrows) setArrows(wantArrows)
    const wantEntry = r >= 0.999
    if (wantEntry !== entry) setEntry(wantEntry)
    if (!pk) return
    pk.visible = r > 0 && r < 1.999
    if (!pk.visible) return
    let p: Vec3
    if (r <= 1) {
      const path = geo.path
      if (path.length === 1) p = path[0]
      else {
        const f = r * (path.length - 1)
        const i = Math.min(path.length - 2, Math.floor(f))
        const t = f - i
        p = [path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t, 0.35]
      }
    } else if (layout.unique && targets[0]) p = rowidPoint(leafFor(0, 1), targets[0], q)
    else p = [geo.leafXs[a] + (geo.leafXs[b] - geo.leafXs[a]) * q, geo.path[geo.path.length - 1][1] + 0.3, 0.35]
    pk.position.set(p[0], p[1], p[2])
  })

  const leaf = geo.path[geo.path.length - 1]
  const firstBlock = layout.tableTargets[0] ?? 0
  const keyText =
    settings.operator === 'upper-eq' ? "KEY 'KING'" : layout.unique ? `KEY ${layout.keyLabel}` : settings.column === 'sal' ? 'KEY 3000' : `KEY ${layout.keyLabel}`
  return (
    <group>
      <mesh ref={packet} visible={false} raycast={() => null}>
        <sphereGeometry args={[0.17, 20, 20]} />
        <meshBasicMaterial color="#fde68a" toneMapped={false} />
      </mesh>
      {entry && (
        <Label3D
          text={`${keyText} | ROWID ${rowidFor(firstBlock, 12).slice(0, 6)}...${layout.unique ? '' : `  (+${(layout.matchRows - 1).toLocaleString('en-US')} more entries)`}`}
          position={[Math.max(-3.2, Math.min(3.2, leaf[0])), leaf[1] + 0.62, 0.5]}
          size={0.3}
          color="#fef3c7"
          border="#fbbf24"
        />
      )}
      {Array.from({ length: Math.min(arrows, targets.length) }, (_, i) => (
        <RowidArrow key={i} from={leafFor(i, layout.unique ? 1 : targets.length)} to={targets[i]} opacity={layout.unique ? 1 : 0.75} />
      ))}
    </group>
  )
}

// ─────────────────────────────── scenario 4: plan tree ───────────────────────────────

function TreeScene({ track }: { track: RefObject<HTMLDivElement | null> }) {
  const spec = useExplorerStore((s) => getCurrentStep(s)?.plan)
  const lines = planLinesForStep(spec)
  const pos = useMemo(() => planTreePositions(lines), [lines])
  const ys = Object.values(pos).map((p) => p[1])
  const xs = Object.values(pos).map((p) => p[0])
  const fit: Fit = useMemo(
    () => ({ w: Math.max(10, Math.max(...xs) - Math.min(...xs) + 4.6), h: Math.max(...ys) - Math.min(...ys) + 3.6, cx: 0, cy: (Math.max(...ys) + Math.min(...ys)) / 2 - 0.4 }),
    [xs, ys], // eslint-disable-line react-hooks/exhaustive-deps
  )
  return (
    <>
      <ViewRig track={track} fit={fit} side="left" />
      <Lights />
      <PlanTree lines={lines} progress={() => planAnim.left} showActual={spec?.xplan === 'cursor'} />
      <Label3D text="Children run first; rows flow up to the parent" position={[0, Math.min(...ys) - 1.1, 0.2]} size={0.26} color="#cbd5e1" bg={null} />
    </>
  )
}

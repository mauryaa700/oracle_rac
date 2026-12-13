import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame } from '@react-three/fiber'
import { AdaptiveDpr, Grid, Html, Line, OrbitControls } from '@react-three/drei'
import { componentById } from '../../../data/components'
import { DG_OBSERVER_POS, DG_SITE_CENTER, DG_SPREAD, dgComponents, dgId, type DgSite } from '../../../data/dgComponents'
import { roleLabel } from '../../../data/dgVisual'
import { makeCurve } from '../../../animation/paths'
import { packetState } from '../../../animation/packetState'
import { archiveGap, dbByName, fmtSec, linkOk, primaryDb, primaryOpen, transportLagSec, type DgState } from '../../../simulation/dataGuardSimulator'
import { getActiveDg, getCurrentStep, useExplorerStore, type SceneMode } from '../../../store/useExplorerStore'
import { prefersReducedMotion } from '../../../lib/renderMode'
import type { Vec3 } from '../../../types'
import { CameraRig } from '../CameraRig'
import { ComponentNode } from '../ComponentNode'
import { DataPacket } from '../DataPacket'

export const DG_HOME = { position: [0, 25, 34] as Vec3, lookAt: [0, 2.5, 0] as Vec3 }
const SITES: DgSite[] = ['mum', 'hyd']
const PAD_W = 9.4 * DG_SPREAD
const PAD_D = 7.4 * DG_SPREAD
const SITE_COMPONENTS = dgComponents.filter((c) => c.id !== 'dg-wan')

/**
 * Data Guard: two sites on a map floor, joined by a long WAN tube, with an optional observer.
 * Every site component is a normal component (click → details / inspect). What is running
 * follows the Data Guard simulator: roles, the crown, dimmed processes, the dark site after a
 * disaster, redo packets on the WAN and the SYNC hourglass.
 */
export default function DataGuardScene({ mode }: { mode: SceneMode }) {
  const active = useExplorerStore((s) => s.renderMode === '3d')
  const dg = useExplorerStore((s) => getActiveDg(s))
  const troubleshoot = mode === 'troubleshoot'
  return (
    <Canvas
      frameloop={active ? 'always' : 'never'}
      aria-label="3D view of a Data Guard configuration: primary and standby sites joined by a WAN link"
      role="img"
      camera={{ position: DG_HOME.position, fov: 45, near: 0.1, far: 300 }}
      dpr={[1, 1.75]}
      gl={{ antialias: true, alpha: true }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault()
          const canvas = gl.domElement
          window.setTimeout(() => {
            if (canvas.isConnected) useExplorerStore.getState().setRenderMode('2d', 'the 3D graphics context was lost', false)
          }, 0)
        })
      }}
    >
      <Html>
        <span />
      </Html>
      <ambientLight intensity={0.55} />
      <hemisphereLight args={['#bcd4ff', '#0b1020', 0.6]} />
      <directionalLight position={[10, 20, 12]} intensity={1.3} />
      <MapFloor />
      {dg && (
        <>
          {SITES.map((site) => (
            <SitePad key={site} site={site} dg={dg} />
          ))}
          <WanLink dg={dg} />
          <RedoStream dg={dg} />
          <Crown dg={dg} />
          <Observer dg={dg} />
          <Hourglass dg={dg} />
          <SiteBadges dg={dg} troubleshoot={troubleshoot} />
        </>
      )}
      {SITE_COMPONENTS.map((c) => (
        <ComponentNode key={c.id} component={c} />
      ))}
      <InnerLinks />
      {!troubleshoot && <DataPacket />}
      <OrbitControls makeDefault target={DG_HOME.lookAt} enableDamping dampingFactor={0.08} minDistance={4} maxDistance={70} maxPolarAngle={Math.PI * 0.47} />
      <AdaptiveDpr pixelated />
      <CameraRig home={DG_HOME} />
    </Canvas>
  )
}

/** A stylised map: dark sea, a land mass under both sites and the observer, faint grid. */
function MapFloor() {
  const land = useMemo(() => {
    const s = new THREE.Shape()
    const pts: [number, number][] = [
      [-28, -7], [-22, -14], [-8, -18], [8, -17], [22, -13], [29, -5], [28, 8], [18, 12], [3, 15], [-10, 14], [-23, 10], [-29, 2],
    ]
    s.moveTo(...pts[0])
    for (const p of pts.slice(1)) s.lineTo(...p)
    s.closePath()
    return s
  }, [])
  return (
    <group position={[0, -0.05, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} raycast={() => null}>
        <planeGeometry args={[600, 600]} />
        <meshBasicMaterial color="#060d22" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} raycast={() => null}>
        <shapeGeometry args={[land]} />
        <meshBasicMaterial color="#0d1a36" />
      </mesh>
      <Grid
        position={[0, 0.01, 0]}
        args={[120, 120]}
        cellSize={2}
        cellThickness={0.5}
        cellColor="#1a2a50"
        sectionSize={10}
        sectionThickness={0.8}
        sectionColor="#24396b"
        fadeDistance={80}
        fadeStrength={1.5}
        infiniteGrid
      />
      <Line points={[...land.getPoints(), land.getPoints()[0]].map((v) => [v.x, 0.03, -v.y] as [number, number, number])} color="#2f4f8f" lineWidth={1.5} />
    </group>
  )
}

const ROLE_COLOR = { PRIMARY: '#38bdf8', 'PHYSICAL STANDBY': '#34d399', 'SNAPSHOT STANDBY': '#fbbf24' } as const

/** The platform of one site, tinted by role; dark (with fire and flood) after a disaster. */
function SitePad({ site, dg }: { site: DgSite; dg: DgState }) {
  const db = dbByName(dg, site)
  const down = !db?.siteUp
  const color = down ? '#1f2937' : db?.needsReinstate ? '#7f1d1d' : ROLE_COLOR[db?.role ?? 'PHYSICAL STANDBY']
  const c = DG_SITE_CENTER[site]
  const fire = useRef<THREE.PointLight>(null)
  const water = useRef<THREE.Mesh>(null)
  const reduced = prefersReducedMotion()
  useFrame((state) => {
    const t = state.clock.elapsedTime
    if (fire.current) fire.current.intensity = down ? 30 + (reduced ? 0 : Math.sin(t * 17) * 8 + Math.sin(t * 7.3) * 10) : 0
    if (water.current) water.current.position.y = down ? 0.35 + (reduced ? 0 : Math.sin(t * 1.3) * 0.08) : -1
  })
  return (
    <group position={c}>
      <mesh position={[0, 0.06, 0]} raycast={() => null}>
        <boxGeometry args={[PAD_W, 0.12, PAD_D]} />
        <meshStandardMaterial color={color} transparent opacity={down ? 0.5 : 0.22} emissive={color} emissiveIntensity={down ? 0 : 0.25} />
      </mesh>
      <Line
        points={[[-PAD_W / 2, 0.14, -PAD_D / 2], [PAD_W / 2, 0.14, -PAD_D / 2], [PAD_W / 2, 0.14, PAD_D / 2], [-PAD_W / 2, 0.14, PAD_D / 2], [-PAD_W / 2, 0.14, -PAD_D / 2]]}
        color={color}
        lineWidth={1.5}
      />
      {/* disaster: dark, flickering fire light and a flood plane */}
      <pointLight ref={fire} position={[0, 2.5, 1]} color="#ff6a1a" distance={15} intensity={0} />
      <mesh ref={water} rotation={[-Math.PI / 2, 0, 0]} position={[0, -1, 0]} raycast={() => null} visible={down}>
        <planeGeometry args={[PAD_W + 0.4, PAD_D + 0.4]} />
        <meshStandardMaterial color="#1e40af" transparent opacity={0.45} emissive="#1d4ed8" emissiveIntensity={0.3} />
      </mesh>
      {down && (
        <Html position={[0, 5.4, 0]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-md border border-red-400/60 bg-red-950/85 px-2.5 py-1 text-xs font-bold text-red-200 shadow-lg">
            🔥🌊 Site down (simulated flood / fire)
          </div>
        </Html>
      )}
    </group>
  )
}

/** Editable site names (set in the Sandbox panel) plus each database's role and open mode. */
function SiteBadges({ dg, troubleshoot }: { dg: DgState; troubleshoot: boolean }) {
  const names = useExplorerStore((s) => s.dgSiteNames)
  const gap = archiveGap(dg)
  const p = primaryDb(dg)
  const lag = transportLagSec(dg)
  return (
    <>
      {SITES.map((site) => {
        const db = dbByName(dg, site)
        const c = DG_SITE_CENTER[site]
        const color = !db?.siteUp ? '#f87171' : ROLE_COLOR[db.role]
        // The label says "Primary"/"Standby" by default; after a role change show the current role too.
        return (
          <Html key={site} position={[c[0], 0.2, c[2] + PAD_D / 2 + 0.8]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
            <div className="flex flex-col items-center gap-0.5 whitespace-nowrap">
              <div className="rounded-md bg-[#0a1024]/90 px-2.5 py-0.5 text-sm font-bold text-white shadow">{names[site]}</div>
              <div className="rounded px-1.5 text-[10px] font-semibold" style={{ color, background: '#0a1024cc' }}>
                {site} · {roleLabel(db)}
              </div>
            </div>
          </Html>
        )
      })}
      {gap && !troubleshoot && (
        <Html position={dgPosOf(p?.name === 'hyd' ? 'mum' : 'hyd', 'archived', [0, 1.4, 0])} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded border border-amber-400/60 bg-amber-950/85 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
            Gap: seq {gap.low}–{gap.high}
          </div>
        </Html>
      )}
      {p && primaryOpen(dg) && lag > 1 && !troubleshoot && (
        <Html position={dgPosOf(p.name as DgSite, 'transport', [0, 1.1, 0])} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded border border-amber-400/60 bg-amber-950/85 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
            Redo not shipped: {fmtSec(lag)}
          </div>
        </Html>
      )}
    </>
  )
}

function dgPosOf(site: DgSite, kind: Parameters<typeof dgId>[1], add: Vec3 = [0, 0, 0]): Vec3 {
  const p = componentById[dgId(site, kind)].position
  return [p[0] + add[0], p[1] + add[1], p[2] + add[2]]
}

/** The two halves of the WAN curve, matching the packets' path through 'dg-wan'. */
function wanCurve(from: DgSite): THREE.CurvePath<THREE.Vector3> {
  const to: DgSite = from === 'mum' ? 'hyd' : 'mum'
  const path = new THREE.CurvePath<THREE.Vector3>()
  path.add(makeCurve(dgPosOf(from, 'transport'), componentById['dg-wan'].position))
  path.add(makeCurve(componentById['dg-wan'].position, dgPosOf(to, 'rfs')))
  return path
}

/** The long WAN tube: blue when up, red and broken when cut. */
function WanLink({ dg }: { dg: DgState }) {
  const from: DgSite = primaryDb(dg)?.name === 'hyd' ? 'hyd' : 'mum'
  const curve = useMemo(() => wanCurve(from), [from])
  const geo = useMemo(() => new THREE.TubeGeometry(curve as unknown as THREE.Curve<THREE.Vector3>, 120, 0.14, 12, false), [curve])
  const up = dg.netUp
  const selected = useExplorerStore((s) => s.selectedId === 'dg-wan')
  const highlighted = useExplorerStore((s) => s.activeIds?.includes('dg-wan') ?? false)
  const color = up ? (highlighted || selected ? '#7dd3fc' : '#38bdf8') : '#ef4444'
  const mid = componentById['dg-wan'].position
  return (
    <group>
      <mesh
        geometry={geo}
        onClick={(e) => {
          e.stopPropagation()
          useExplorerStore.getState().select('dg-wan')
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          document.body.style.cursor = 'pointer'
        }}
        onPointerOut={() => (document.body.style.cursor = 'auto')}
      >
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={up ? 0.6 : 0.9} transparent opacity={up ? 0.55 : 0.35} />
      </mesh>
      <Html position={[mid[0], mid[1] + 2.4, mid[2]]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
        <div className={`whitespace-nowrap rounded-md px-2 py-0.5 text-[11px] font-semibold ${up ? 'bg-sky-950/80 text-sky-200' : 'bg-red-950/90 text-red-200'}`}>
          {up ? `WAN · ${dg.latencyMs} ms one way · ${dg.transport}` : '✕ WAN link down'}
        </div>
      </Html>
    </group>
  )
}

/** Continuous redo packets along the WAN while the primary generates redo (speed = latency). */
function RedoStream({ dg }: { dg: DgState }) {
  const p = primaryDb(dg)
  const from: DgSite = p?.name === 'hyd' ? 'hyd' : 'mum'
  const curve = useMemo(() => wanCurve(from), [from])
  const flowing = !!p && primaryOpen(dg) && linkOk(dg) && dg.txPerSec > 0
  const N = 7
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const point = useMemo(() => new THREE.Vector3(), [])
  // A packet crosses in (simplified) 0.8 s + latency × 25: 10 ms → 1 s, 200 ms → 5.8 s.
  const travel = 0.8 + dg.latencyMs / 40
  useFrame((state) => {
    const t = state.clock.elapsedTime
    refs.current.forEach((m, i) => {
      if (!m) return
      m.visible = flowing
      if (!flowing) return
      const u = (t / travel + i / N) % 1
      curve.getPointAt(u, point)
      m.position.copy(point)
    })
  })
  return (
    <>
      {Array.from({ length: N }, (_, i) => (
        <mesh key={i} ref={(m) => void (refs.current[i] = m)} raycast={() => null}>
          <sphereGeometry args={[0.13, 12, 12]} />
          <meshStandardMaterial color="#fde68a" emissive="#fbbf24" emissiveIntensity={2} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}

/** The crown floats above the PRIMARY and glides to the other site on a role change. */
function Crown({ dg }: { dg: DgState }) {
  const g = useRef<THREE.Group>(null)
  const p = primaryDb(dg)
  const target = p ? DG_SITE_CENTER[p.name as DgSite][0] : 0
  const reduced = prefersReducedMotion()
  useFrame((state, delta) => {
    if (!g.current) return
    const x = g.current.position.x
    g.current.position.x = reduced ? target : x + (target - x) * Math.min(1, delta * 2.2)
    g.current.position.y = 6 + Math.sin(state.clock.elapsedTime * 1.6) * 0.15
    g.current.rotation.y += delta * 0.8
  })
  const color = p && primaryOpen(dg) ? '#facc15' : '#64748b'
  return (
    <group ref={g} position={[target, 6.2, 0]}>
      <mesh rotation={[Math.PI, 0, 0]}>
        <cylinderGeometry args={[0.75, 0.55, 0.55, 5, 1, true]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} metalness={0.6} roughness={0.3} side={THREE.DoubleSide} />
      </mesh>
      {[0, 1, 2, 3, 4].map((i) => {
        const a = (i / 5) * Math.PI * 2
        return (
          <mesh key={i} position={[Math.cos(a) * 0.72, 0.45, Math.sin(a) * 0.72]}>
            <coneGeometry args={[0.13, 0.4, 8]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.7} />
          </mesh>
        )
      })}
      <Html position={[0, 0.95, 0]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
        <div className="whitespace-nowrap rounded bg-yellow-400/90 px-1.5 text-[10px] font-bold text-slate-900">{p ? 'PRIMARY' : 'NO PRIMARY'}</div>
      </Html>
    </group>
  )
}

/** Observer (third site) with ping lines to both databases and the FSFO countdown. */
function Observer({ dg }: { dg: DgState }) {
  const name = useExplorerStore((s) => s.dgSiteNames.observer)
  const ring = useRef<THREE.Mesh>(null)
  const on = dg.observer.enabled
  useFrame((state) => {
    if (!ring.current) return
    const u = (state.clock.elapsedTime * 0.7) % 1
    ring.current.scale.setScalar(1 + u * 5)
    ;(ring.current.material as THREE.MeshBasicMaterial).opacity = on ? 0.5 * (1 - u) : 0
  })
  const pos = DG_OBSERVER_POS
  return (
    <group>
      {on &&
        SITES.map((site) => {
          const db = dbByName(dg, site)
          const ok = db?.siteUp && db.openMode !== 'DOWN'
          return (
            <Line
              key={site}
              points={[[pos[0], 1.6, pos[2]], [DG_SITE_CENTER[site][0], 1.2, DG_SITE_CENTER[site][2] - 2.5]]}
              color={ok ? '#a78bfa' : '#ef4444'}
              lineWidth={1.2}
              dashed
              dashSize={0.4}
              gapSize={0.3}
            />
          )
        })}
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} position={[pos[0], 0.1, pos[2]]} raycast={() => null}>
        <ringGeometry args={[0.6, 0.72, 40]} />
        <meshBasicMaterial color="#a78bfa" transparent opacity={0} depthWrite={false} />
      </mesh>
      <Html position={[pos[0], 3.1, pos[2]]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
        <div className="flex flex-col items-center gap-0.5 whitespace-nowrap">
          <div className={`rounded-md px-2 py-0.5 text-xs font-bold ${on ? 'bg-violet-900/85 text-violet-100' : 'bg-slate-800/80 text-slate-400'}`}>{name}</div>
          <div className="rounded bg-[#0a1024cc] px-1.5 text-[10px] text-slate-300">
            {!on ? 'observer not started' : dg.observer.fsfo ? `FSFO enabled · threshold ${dg.observer.threshold}s` : 'observer running · FSFO disabled'}
          </div>
          {on && dg.observer.countdown !== null && (
            <div className="rounded border border-red-400/60 bg-red-950/90 px-2 py-0.5 text-xs font-bold text-red-200">
              Primary lost · failover in {Math.max(0, Math.ceil(dg.observer.countdown))} s
            </div>
          )}
        </div>
      </Html>
    </group>
  )
}

/** SYNC commit waiting for the standby's acknowledgement. */
function Hourglass({ dg }: { dg: DgState }) {
  const step = useExplorerStore((s) => getCurrentStep(s))
  const g = useRef<THREE.Group>(null)
  const label = useRef<HTMLDivElement>(null)
  const p = primaryDb(dg)
  const waitingAck = !!step?.dg?.waitAck && dg.transport === 'SYNC'
  useFrame((state) => {
    if (!g.current) return
    const show = dg.commitsStalled || (waitingAck && packetState.progress < 0.999)
    g.current.visible = show
    if (label.current) label.current.style.display = show ? 'block' : 'none'
    g.current.rotation.z = Math.sin(state.clock.elapsedTime * 2) * 0.25
  })
  if (!p || !p.siteUp) return null
  const pos = dgPosOf(p.name as DgSite, 'session', [0, 1.5, 0])
  return (
    <group position={pos}>
      <group ref={g} visible={false}>
        <mesh position={[0, 0.25, 0]}>
          <coneGeometry args={[0.28, 0.5, 16]} />
          <meshStandardMaterial color="#fbbf24" emissive="#f59e0b" emissiveIntensity={1} transparent opacity={0.85} />
        </mesh>
        <mesh position={[0, -0.25, 0]} rotation={[Math.PI, 0, 0]}>
          <coneGeometry args={[0.28, 0.5, 16]} />
          <meshStandardMaterial color="#fbbf24" emissive="#f59e0b" emissiveIntensity={1} transparent opacity={0.85} />
        </mesh>
      </group>
      <Html position={[0, 0.85, 0]} center zIndexRange={[25, 15]} style={{ pointerEvents: 'none' }}>
        <div ref={label} style={{ display: 'none' }} className="whitespace-nowrap rounded bg-amber-400/95 px-1.5 text-[10px] font-bold text-slate-900">
          ⏳ COMMIT waiting {dg.commitsStalled ? 'for the standby (NET_TIMEOUT)' : `for ACK · ~${dg.lastCommitMs.toFixed(1)} ms`}
        </div>
      </Html>
    </group>
  )
}

/** Thin lines between the parts of each site: the redo path inside an instance. */
function InnerLinks() {
  const pairs: [Parameters<typeof dgId>[1], Parameters<typeof dgId>[1]][] = [
    ['session', 'redoBuffer'],
    ['redoBuffer', 'lgwr'],
    ['lgwr', 'orl'],
    ['lgwr', 'transport'],
    ['orl', 'arcn'],
    ['arcn', 'archived'],
    ['rfs', 'srl'],
    ['srl', 'mrp'],
    ['mrp', 'dataFiles'],
  ]
  return (
    <>
      {SITES.flatMap((site) =>
        pairs.map(([a, b]) => (
          <Line key={`${site}-${a}-${b}`} points={[dgPosOf(site, a), dgPosOf(site, b)]} color="#334a7d" lineWidth={1} transparent opacity={0.7} />
        )),
      )}
    </>
  )
}

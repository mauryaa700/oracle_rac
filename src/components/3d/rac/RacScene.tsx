import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame } from '@react-three/fiber'
import { AdaptiveDpr, Grid, Html, Line, OrbitControls } from '@react-three/drei'
import { componentById } from '../../../data/components'
import { RAC_NODE_X, racComponents, racId, type RacNodeNo } from '../../../data/racComponents'
import { RAC_CAM } from '../../../data/racScenarios'
import { nodeStateLabel } from '../../../data/racVisual'
import { makeCurve } from '../../../animation/paths'
import { isFrozen, nodeById, nodeLoad, type RacState } from '../../../simulation/racSimulator'
import { getActiveRac, getCurrentStep, useExplorerStore, type SceneMode } from '../../../store/useExplorerStore'
import type { Vec3 } from '../../../types'
import { CameraRig } from '../CameraRig'
import { ComponentNode } from '../ComponentNode'
import { DataPacket } from '../DataPacket'

const pos = (id: string, add: Vec3 = [0, 0, 0]): Vec3 => {
  const p = componentById[id].position
  return [p[0] + add[0], p[1] + add[1], p[2] + add[2]]
}
const BLOCK_SLOT: Record<string, number> = { b42: 0, b17: 1, b88: 2, b90: 3 }
const BLOCK_SHORT: Record<string, string> = { b42: 'EMP 42', b17: 'DEPT 17', b88: 'ORD 88', b90: 'PK leaf' }
const BLOCK_COLOR: Record<string, string> = { b42: '#7dd3fc', b17: '#c4b5fd', b88: '#86efac', b90: '#f87171' }

export const racHome = (rac: RacState | null) => (rac && rac.nodes.some((n) => n.id === 3) ? RAC_CAM.overview3 : RAC_CAM.overview2)

/**
 * RAC: up to three node racks over shared ASM storage, joined by the private interconnect and
 * fronted by the public network, VIPs, SCAN listeners and DNS. Every part is a normal component
 * (click → details). Node states, cable cuts, VIP moves, heartbeats, Cache Fusion traffic, the
 * GRD overlay and recovery banners follow the RAC simulator.
 */
export default function RacScene({ mode }: { mode: SceneMode }) {
  const active = useExplorerStore((s) => s.renderMode === '3d')
  const rac = useExplorerStore((s) => getActiveRac(s))
  const troubleshoot = mode === 'troubleshoot'
  const three = !!rac?.nodes.some((n) => n.id === 3)
  const home = three ? RAC_CAM.overview3 : RAC_CAM.overview2
  return (
    <Canvas
      frameloop={active ? 'always' : 'never'}
      aria-label="3D view of an Oracle RAC cluster: node racks, shared storage, private interconnect and the client network"
      role="img"
      camera={{ position: home.position, fov: 45, near: 0.1, far: 300 }}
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
      <Floor />
      {rac && (
        <>
          {rac.nodes.map((n) => (
            <Rack key={n.id} rac={rac} id={n.id} troubleshoot={troubleshoot} />
          ))}
          <Interconnect rac={rac} />
          <IcTraffic rac={rac} />
          <DiskHeartbeats rac={rac} />
          <PublicNet rac={rac} />
          <Blocks rac={rac} />
          <Banners rac={rac} troubleshoot={troubleshoot} />
          <DnsSign />
        </>
      )}
      {racComponents.map((c) => (
        <ComponentNode key={c.id} component={c} />
      ))}
      {!troubleshoot && <DataPacket />}
      <OrbitControls makeDefault target={home.lookAt} enableDamping dampingFactor={0.08} minDistance={4} maxDistance={80} maxPolarAngle={Math.PI * 0.47} />
      <AdaptiveDpr pixelated />
      <CameraRig home={home} />
    </Canvas>
  )
}

function Floor() {
  return (
    <group position={[0, -0.05, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.02, 0]} raycast={() => null}>
        <planeGeometry args={[600, 600]} />
        <meshBasicMaterial color="#070d22" />
      </mesh>
      <Grid
        position={[0, 0.01, 0]}
        args={[120, 120]}
        cellSize={2}
        cellThickness={0.5}
        cellColor="#16244a"
        sectionSize={10}
        sectionThickness={0.8}
        sectionColor="#22366a"
        fadeDistance={85}
        fadeStrength={1.5}
        infiniteGrid
      />
    </group>
  )
}

const STATE_COLOR = { UP: '#34d399', STARTING: '#fbbf24', REBOOTING: '#f87171', EVICTED: '#f87171', DOWN: '#64748b' } as const

/** Rack frame + plinth tinted by node state, with a status badge and session count. */
function Rack({ rac, id, troubleshoot }: { rac: RacState; id: RacNodeNo; troubleshoot: boolean }) {
  const n = nodeById(rac, id)!
  const x = RAC_NODE_X[id]
  const color = n.powered ? STATE_COLOR[n.state] : '#64748b'
  const load = nodeLoad(rac, id)
  const w = 7.8
  const d = 4.6
  return (
    <group position={[x, 0, 0]}>
      <mesh position={[0, 0.06, 0]} raycast={() => null}>
        <boxGeometry args={[w, 0.12, d]} />
        <meshStandardMaterial color={color} transparent opacity={n.powered ? 0.25 : 0.5} emissive={color} emissiveIntensity={n.state === 'UP' ? 0.25 : 0.05} />
      </mesh>
      {/* the rack frame: four posts */}
      {[
        [-w / 2, -d / 2],
        [w / 2, -d / 2],
        [-w / 2, d / 2],
        [w / 2, d / 2],
      ].map(([px, pz], i) => (
        <mesh key={i} position={[px, 3.2, pz]} raycast={() => null}>
          <boxGeometry args={[0.12, 6.4, 0.12]} />
          <meshStandardMaterial color={n.powered ? '#334a7d' : '#1f2937'} />
        </mesh>
      ))}
      <Html position={[0, 0.2, d / 2 + 2.0]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
        <div className="flex flex-col items-center gap-0.5 whitespace-nowrap">
          <div className="rounded px-1.5 text-[10px] font-bold" style={{ color, background: '#0a1024dd' }}>
            {nodeStateLabel(rac, id)}
          </div>
          {!troubleshoot && n.state === 'UP' && <div className="rounded bg-[#0a1024cc] px-1.5 text-[10px] text-slate-300">👤 {load} session{load === 1 ? '' : 's'}</div>}
        </div>
      </Html>
      {!n.powered && (
        <Html position={[0, 7.2, 0]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-md border border-red-400/60 bg-red-950/85 px-2 py-0.5 text-xs font-bold text-red-200">⚡ Power lost</div>
        </Html>
      )}
    </group>
  )
}

/** Cables from each node's NIC to the interconnect switch (same curves as the packets). */
function Interconnect({ rac }: { rac: RacState }) {
  const allCut = rac.nodes.every((n) => !n.icUp)
  const sw = pos('rac-interconnect')
  return (
    <group>
      {rac.nodes.map((n) => (
        <Cable key={n.id} from={pos(racId(n.id, 'ic'))} to={sw} ok={n.icUp && n.powered} id="rac-interconnect" />
      ))}
      {rac.nodes.some((n) => !n.icUp) && (
        <Html position={[sw[0], sw[1] - 0.6, sw[2] + 0.8]} center zIndexRange={[20, 10]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded bg-red-950/90 px-1.5 text-[10px] font-semibold text-red-200">
            {allCut ? '✕ interconnect down' : `✕ NIC down on ${rac.nodes.filter((n) => !n.icUp).map((n) => n.name).join(', ')}`}
          </div>
        </Html>
      )}
    </group>
  )
}

function Cable({ from, to, ok, id, color = '#38bdf8', radius = 0.08 }: { from: Vec3; to: Vec3; ok: boolean; id: string; color?: string; radius?: number }) {
  const geo = useMemo(() => new THREE.TubeGeometry(makeCurve(from, to), 48, radius, 8, false), [from, to, radius])
  const c = ok ? color : '#ef4444'
  return (
    <mesh
      geometry={geo}
      onClick={(e) => {
        e.stopPropagation()
        useExplorerStore.getState().select(id)
      }}
    >
      <meshStandardMaterial color={c} emissive={c} emissiveIntensity={0.6} transparent opacity={ok ? 0.55 : 0.3} />
    </mesh>
  )
}

/** Heartbeat dots between healthy nodes, and blocks bouncing between instances while the hot-block workload runs. */
function IcTraffic({ rac }: { rac: RacState }) {
  const sw = pos('rac-interconnect')
  const healthy = rac.nodes.filter((n) => n.state === 'UP' && n.powered && n.icUp)
  const curves = useMemo(
    () => healthy.map((n) => ({ id: n.id, up: makeCurve(pos(racId(n.id, 'ic')), sw), down: makeCurve(sw, pos(racId(n.id, 'ic'))) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [healthy.map((n) => n.id).join(',')],
  )
  const hot = rac.rates.icBlocks > 5
  const refs = useRef<(THREE.Mesh | null)[]>([])
  const blocks = useRef<(THREE.Mesh | null)[]>([])
  const p = useMemo(() => new THREE.Vector3(), [])
  useFrame((state) => {
    const t = state.clock.elapsedTime
    curves.forEach((c, i) => {
      const m = refs.current[i]
      if (!m) return
      const u = (t * 0.8 + i * 0.37) % 1
      m.visible = curves.length > 1
      ;(u < 0.5 ? c.up : c.down).getPointAt(u < 0.5 ? u * 2 : (u - 0.5) * 2, p)
      m.position.copy(p)
    })
    // hot block: a red cube ping-pongs between the first two healthy nodes
    const speed = Math.min(2.5, 0.6 + rac.rates.icBlocks / 150)
    blocks.current.forEach((m, k) => {
      if (!m) return
      m.visible = hot && curves.length > 1
      if (!m.visible) return
      const u = (t * speed + k * 0.5) % 1
      const [a, b] = k % 2 === 0 ? [curves[0], curves[1]] : [curves[1], curves[0]]
      if (u < 0.5) a.up.getPointAt(u * 2, p)
      else b.down.getPointAt((u - 0.5) * 2, p)
      m.position.copy(p)
      m.rotation.y = t * 3
    })
  })
  return (
    <>
      {curves.map((c, i) => (
        <mesh key={c.id} ref={(m) => void (refs.current[i] = m)} raycast={() => null}>
          <sphereGeometry args={[0.1, 10, 10]} />
          <meshStandardMaterial color="#f9a8d4" emissive="#f472b6" emissiveIntensity={2} toneMapped={false} />
        </mesh>
      ))}
      {[0, 1].map((k) => (
        <mesh key={k} ref={(m) => void (blocks.current[k] = m)} raycast={() => null}>
          <boxGeometry args={[0.32, 0.32, 0.32]} />
          <meshStandardMaterial color="#f87171" emissive="#ef4444" emissiveIntensity={1.6} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}

/** Dashed lines from each node's Clusterware to the voting disks (disk heartbeats). */
function DiskHeartbeats({ rac }: { rac: RacState }) {
  const vd = pos('rac-votedisk', [0, 0.6, 0])
  return (
    <>
      {rac.nodes
        .filter((n) => n.powered && n.state !== 'REBOOTING')
        .map((n) => (
          <Line key={n.id} points={[pos(racId(n.id, 'cw'), [-3, 0, 0]), [vd[0] + 3, 0.6, -6], vd]} color="#f472b6" lineWidth={1} dashed dashSize={0.35} gapSize={0.3} transparent opacity={0.55} />
        ))}
    </>
  )
}

/** Public network: VIP cables (a failed-over VIP is drawn on its new host), SCAN listener homes, clients. */
function PublicNet({ rac }: { rac: RacState }) {
  const sw = pos('rac-public')
  return (
    <group>
      {rac.nodes.map((n) => (
        <Line key={n.id} points={[pos(racId(n.id, 'vip'), [0, -0.5, 0]), sw]} color={n.publicUp && n.powered ? '#a78bfa' : '#ef4444'} lineWidth={1.4} transparent opacity={0.7} />
      ))}
      {rac.nodes
        .filter((n) => n.vipHost !== null && n.vipHost !== n.id)
        .map((n, i) => (
          <Html key={n.id} position={pos(racId(n.vipHost as RacNodeNo, 'vip'), [0.2, 1.35 + i * 0.45, 0])} center zIndexRange={[22, 12]} style={{ pointerEvents: 'none' }}>
            <div className="whitespace-nowrap rounded border border-amber-400/60 bg-amber-950/90 px-1.5 text-[10px] font-semibold text-amber-200">↪ {n.name}-vip failed over here</div>
          </Html>
        ))}
      {rac.scan.map((l, i) => {
        const host = nodeById(rac, l.node)
        const ok = !!host && host.state === 'UP'
        return <Line key={i} points={[pos(`rac-scan${i + 1}`, [0, -0.6, 0]), pos(racId(l.node as RacNodeNo, 'lsnr'), [0, -0.5, 0.2])]} color={ok ? '#e879f9' : '#ef4444'} lineWidth={1} dashed dashSize={0.3} gapSize={0.25} transparent opacity={0.6} />
      })}
      {[1, 2, 3].map((i) => (
        <Line key={`s${i}`} points={[pos(`rac-scan${i}`, [0, -0.7, 0]), sw]} color="#a78bfa" lineWidth={1} transparent opacity={0.4} />
      ))}
      <Line points={[pos('rac-clients', [0, -0.4, 0]), sw]} color="#a78bfa" lineWidth={1.4} transparent opacity={0.6} />
      <Line points={[pos('rac-clients', [0, -0.4, 0]), pos('rac-dns', [0, -0.7, 0])]} color="#fbbf24" lineWidth={1} dashed dashSize={0.3} gapSize={0.25} transparent opacity={0.5} />
      {rac.scan.map((l, i) => (
        <Html key={`h${i}`} position={pos(`rac-scan${i + 1}`, [0, -1.35, 0.4])} center zIndexRange={[18, 8]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded bg-[#0a1024cc] px-1 text-[9px] text-fuchsia-200">…{l.ip.slice(-2)} · node{l.node}</div>
        </Html>
      ))}
    </group>
  )
}

function DnsSign() {
  const p = pos('rac-dns', [0, -1.2, 0.3])
  return (
    <Html position={p} center zIndexRange={[18, 8]} style={{ pointerEvents: 'none' }}>
      <div className="whitespace-nowrap rounded border border-amber-300/40 bg-[#0a1024dd] px-1.5 py-0.5 font-mono text-[9.5px] leading-tight text-amber-100">
        rac-scan.example.com
        <br />→ 10.10.0.51 · .52 · .53
      </div>
    </Html>
  )
}

/** Blocks cached in each buffer cache (current = solid, CR copy = ghost); with the GRD overlay, each tagged with its master. */
function Blocks({ rac }: { rac: RacState }) {
  const grdToggle = useExplorerStore((s) => s.racGrd)
  const step = useExplorerStore((s) => getCurrentStep(s))
  const grd = grdToggle || !!step?.rac?.grd
  const items: { key: string; p: Vec3; color: string; cr: boolean; label: string }[] = []
  for (const b of rac.blocks) {
    const slot = BLOCK_SLOT[b.id] ?? 0
    const at = (n: number, cr: boolean): Vec3 => pos(racId(n as RacNodeNo, 'bc'), [-1.05 + slot * 0.7, 0.75 + (cr ? 0.55 : 0), cr ? -0.5 : 0.3])
    const tag = `${BLOCK_SHORT[b.id]} · master: node${b.master}`
    if (b.current !== null && nodeById(rac, b.current)?.state === 'UP') items.push({ key: `${b.id}-c`, p: at(b.current, false), color: BLOCK_COLOR[b.id], cr: false, label: tag })
    for (const c of b.cr) if (nodeById(rac, c)?.state === 'UP') items.push({ key: `${b.id}-cr${c}`, p: at(c, true), color: BLOCK_COLOR[b.id], cr: true, label: `${BLOCK_SHORT[b.id]} CR copy` })
  }
  const showLabels = grd
  return (
    <>
      {items.map((it, i) => (
        <group key={it.key} position={it.p}>
          <mesh raycast={() => null}>
            <boxGeometry args={[0.38, 0.38, 0.38]} />
            <meshStandardMaterial color={it.color} emissive={it.color} emissiveIntensity={it.cr ? 0.4 : 1} transparent opacity={it.cr ? 0.4 : 0.95} />
          </mesh>
          {showLabels && (
            <Html position={[0, 0.55 + (i % 2) * 0.34, 0]} center zIndexRange={[16, 6]} style={{ pointerEvents: 'none' }}>
              <div className="whitespace-nowrap rounded px-1 text-[9px] font-semibold text-slate-900" style={{ background: it.color, opacity: it.cr ? 0.75 : 0.95 }}>
                {it.label}
              </div>
            </Html>
          )}
        </group>
      ))}
    </>
  )
}

/** Misscount countdown, GRD brownout and instance recovery progress. */
function Banners({ rac, troubleshoot }: { rac: RacState; troubleshoot: boolean }) {
  const sw = pos('rac-interconnect')
  const left = rac.missSince !== null ? Math.max(0, Math.ceil(rac.misscount - (rac.t - rac.missSince))) : null
  const r = rac.recovery
  return (
    <>
      {left !== null && (
        <Html position={[sw[0], sw[1] + 2.4, sw[2]]} center zIndexRange={[24, 14]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-md border border-red-400/60 bg-red-950/90 px-2 py-0.5 text-xs font-bold text-red-200">
            CSS: heartbeats missing · eviction in {left} s <span className="font-normal text-red-300">(misscount {rac.misscount} s, sped up)</span>
          </div>
        </Html>
      )}
      {isFrozen(rac) && (
        <Html position={[sw[0], sw[1] + 3.4, sw[2]]} center zIndexRange={[24, 14]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-md border border-amber-400/60 bg-amber-950/90 px-2 py-0.5 text-xs font-bold text-amber-200">GRD reconfiguration · brownout (global requests frozen)</div>
        </Html>
      )}
      {r && r.phase !== 'done' && !troubleshoot && (
        <Html position={pos(racId(r.by as RacNodeNo, 'smon'), [0, 1.0, 1.2])} center zIndexRange={[26, 16]} style={{ pointerEvents: 'none' }}>
          <div className="whitespace-nowrap rounded-md border border-amber-300/70 bg-amber-400/95 px-2 py-0.5 text-[11px] font-bold text-slate-900">
            SMON orcl{r.by}: recovering orcl{r.failed} · {r.phase === 'remaster' ? 'waiting for GRD reconfiguration' : r.phase === 'roll forward' ? `roll forward (redo thread ${r.thread})` : `roll back (${r.undo})`}
          </div>
        </Html>
      )}
    </>
  )
}

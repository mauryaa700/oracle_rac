import { useRef } from 'react'
import * as THREE from 'three'
import { Html, Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { componentById } from '../../data/components'
import { scenarioById } from '../../data/scenarios'
import { findAnyCycle, SESSIONS, type LockSimState, type SessionId } from '../../simulation/lockSimulator'
import { useExplorerStore } from '../../store/useExplorerStore'
import type { Vec3 } from '../../types'
import { addVec } from '../../utils/vec'
import { WaitQueue } from './WaitQueue'
import { SESSION_COLOR, SESSION_COMPONENT, rowComponent } from './locks/lockUi'
import { useLockState } from './locks/useLockState'

/**
 * Overlays of the locks module, all rendered from the lock simulator state:
 * reaching arrows of waiting sessions, the wait queues, the deadlock orbit,
 * and badges over the sessions (holds / waits / last error / trace file).
 */
export function LockModuleLayer() {
  const isLocks = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'locks')
  const lock = useLockState()
  if (!isLocks) return null
  const cycle = findAnyCycle(lock)
  return (
    <>
      {SESSIONS.map((s) => (
        <SessionBadge key={s} s={s} lock={lock} />
      ))}
      {SESSIONS.filter((s) => lock.sessions[s].status === 'waiting').map((s) => (
        <ReachArrow key={s} s={s} lock={lock} inCycle={!!cycle?.includes(s)} />
      ))}
      <WaitQueue />
      {cycle && <DeadlockOrbit cycle={cycle} lock={lock} />}
    </>
  )
}

/** The session's "hand" reaching for the row it wants: stops at the padlock. */
function ReachArrow({ s, lock, inCycle }: { s: SessionId; lock: LockSimState; inCycle: boolean }) {
  const row = lock.sessions[s].waitingFor!
  const from = addVec(componentById[SESSION_COMPONENT[s]].position, [0, -0.6, 0])
  const rowPos = componentById[rowComponent(row)].position
  const to: Vec3 = [rowPos[0], rowPos[1] + 1.0, rowPos[2] + 0.1]
  const mid: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2 + 0.8, (from[2] + to[2]) / 2 + 0.6]
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(...from), new THREE.Vector3(...mid), new THREE.Vector3(...to))
  const points = curve.getPoints(30)
  const tip = points[points.length - 1]
  const dir = tip.clone().sub(points[points.length - 3]).normalize()
  const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
  const color = inCycle ? '#ef4444' : SESSION_COLOR[s]
  return (
    <>
      <Line points={points} color={color} lineWidth={2.4} transparent opacity={0.9} />
      <mesh position={tip} quaternion={quat}>
        <coneGeometry args={[0.1, 0.24, 12]} />
        <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.8} />
      </mesh>
      <Html position={[tip.x, tip.y + 0.25, tip.z]} center zIndexRange={[23, 0]} style={{ pointerEvents: 'none' }}>
        <div className="oae-label text-[12px]">✋</div>
      </Html>
    </>
  )
}

/** Small avatars of the deadlocked sessions circling the two rows: "waiting on each other". */
function DeadlockOrbit({ cycle, lock }: { cycle: SessionId[]; lock: LockSimState }) {
  const rows = cycle.map((s) => lock.sessions[s].waitingFor).filter(Boolean).map((r) => componentById[rowComponent(r!)].position)
  const center: Vec3 = rows.length
    ? [rows.reduce((a, p) => a + p[0], 0) / rows.length, rows[0][1] + 0.15, rows[0][2] + 0.4]
    : [4, 5, -0.5]
  const radius = rows.length > 1 ? Math.abs(rows[0][0] - rows[1][0]) / 2 + 0.6 : 1
  const refs = useRef<(THREE.Mesh | null)[]>([])
  useFrame((state) => {
    const t = state.clock.elapsedTime * 0.8
    refs.current.forEach((m, i) => {
      if (!m) return
      const a = t + (i / cycle.length) * Math.PI * 2
      m.position.set(center[0] + Math.cos(a) * radius, center[1] + Math.sin(a * 2) * 0.1, center[2] + Math.sin(a) * 0.5)
    })
  })
  return (
    <>
      {cycle.map((s, i) => (
        <mesh key={s} ref={(m) => void (refs.current[i] = m)}>
          <sphereGeometry args={[0.13, 16, 12]} />
          <meshStandardMaterial color={SESSION_COLOR[s]} emissive="#ef4444" emissiveIntensity={0.9} />
        </mesh>
      ))}
      <Html position={[center[0], center[1] + 0.95, center[2]]} center zIndexRange={[24, 0]} style={{ pointerEvents: 'none' }}>
        <div className="oae-label oae-flash whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-[0_0_14px_#ef4444]">
          cycle: {[...cycle, cycle[0]].join(' → ')}
        </div>
      </Html>
    </>
  )
}

function SessionBadge({ s, lock }: { s: SessionId; lock: LockSimState }) {
  const ses = lock.sessions[s]
  const pos = addVec(componentById[SESSION_COMPONENT[s]].position, [0, 2.05, 0])
  const items: { text: string; cls: string }[] = []
  if (ses.status === 'killed') items.push({ text: '☠ KILLED', cls: 'bg-slate-700 text-white' })
  if (ses.held.length) items.push({ text: `🔒 holds ${ses.held.join(', ')}`, cls: 'border border-white/30 text-white' })
  if (ses.status === 'waiting') {
    const left = ses.waitDeadline !== null ? `${Math.max(0, Math.ceil(ses.waitDeadline - lock.t - 1e-6))}s left` : `${Math.floor(lock.t - (ses.waitStart ?? lock.t) + 1e-6)}s`
    items.push({ text: `⏳ waiting for ${ses.waitingFor} · ${left}`, cls: 'bg-red-600 text-white' })
  }
  if (ses.lastError) items.push({ text: `✗ ${ses.lastError.code}`, cls: 'bg-red-700 text-white' })
  if (ses.lastError?.code === 'ORA-00060') items.push({ text: '📄 trace file written · alert log', cls: 'bg-amber-400 text-slate-950' })
  if (ses.lastRead) {
    const crRows = Object.entries(ses.lastRead).filter(([, v]) => v?.cr)
    items.push({ text: `👁 read ${crRows.length ? crRows.map(([r, v]) => `${r}=${v!.value} (CR)`).join(', ') : 'committed data'}`, cls: 'bg-emerald-500/30 text-emerald-100' })
  }
  if (!items.length) return null
  return (
    <Html position={pos} center zIndexRange={[24, 0]} style={{ pointerEvents: 'none' }}>
      <div className="oae-label flex flex-col items-center gap-0.5">
        {items.map((it) => (
          <span key={it.text} className={`whitespace-nowrap rounded-full px-2 py-px text-[10px] font-semibold ${it.cls}`} style={{ background: it.cls.includes('border') ? `${SESSION_COLOR[s]}55` : undefined }}>
            {it.text}
          </span>
        ))}
      </div>
    </Html>
  )
}

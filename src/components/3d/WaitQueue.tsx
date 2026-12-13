import { useRef } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { componentById } from '../../data/components'
import { ROWS, type LockSimState, type SessionId } from '../../simulation/lockSimulator'
import { SESSION_COLOR, rowComponent } from './locks/lockUi'
import { useLockState } from './locks/useLockState'

/** Waiting sessions line up in front of the locked row: red avatars, a pulsing hourglass, the wait event and timer. */
export function WaitQueue() {
  const lock = useLockState()
  return (
    <>
      {ROWS.map((r) =>
        lock.rows[r].queue.map((s, i) => {
          const p = componentById[rowComponent(r)].position
          return <Waiter key={`${r}-${s}`} s={s} index={i} position={[p[0] + 0.15 + i * 0.42, p[1] - 0.85, p[2] + 0.75 + i * 0.12]} lock={lock} />
        }),
      )}
    </>
  )
}

function Waiter({ s, index, position, lock }: { s: SessionId; index: number; position: [number, number, number]; lock: LockSimState }) {
  const ref = useRef<THREE.Group>(null)
  useFrame((state) => {
    if (ref.current) ref.current.position.y = position[1] + Math.sin(state.clock.elapsedTime * 3 + index) * 0.04
  })
  const ses = lock.sessions[s]
  const waited = ses.waitStart !== null ? Math.floor(lock.t - ses.waitStart + 1e-6) : 0
  const left = ses.waitDeadline !== null ? Math.max(0, Math.ceil(ses.waitDeadline - lock.t - 1e-6)) : null
  return (
    <group ref={ref} position={position}>
      <mesh position={[0, 0.2, 0]}>
        <sphereGeometry args={[0.12, 16, 12]} />
        <meshStandardMaterial color="#ef4444" emissive="#ef4444" emissiveIntensity={0.7} />
      </mesh>
      <mesh>
        <capsuleGeometry args={[0.11, 0.14, 4, 10]} />
        <meshStandardMaterial color={SESSION_COLOR[s]} emissive="#ef4444" emissiveIntensity={0.5} />
      </mesh>
      {(
        <Html position={[0, -0.32, 0]} center zIndexRange={[23, 0]} style={{ pointerEvents: 'none' }}>
          <div className="oae-label flex flex-col items-center whitespace-nowrap rounded bg-red-950/85 px-1.5 py-0.5 text-center text-[9px] leading-tight text-red-100 ring-1 ring-red-400/60">
            <span className="font-bold">
              <span className="inline-block animate-pulse">⏳</span> {s} #{index + 1} · {left !== null ? `${left}s left` : `${waited}s`}
            </span>
            {index === 0 && <span className="text-[8px] text-red-200">enq: TX - row lock contention</span>}
          </div>
        </Html>
      )}
    </group>
  )
}

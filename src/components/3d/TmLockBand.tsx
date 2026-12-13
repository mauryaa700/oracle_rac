import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { SESSIONS } from '../../simulation/lockSimulator'
import type { Vec3 } from '../../types'
import { useLockState } from './locks/useLockState'

/** Thin translucent band around the table: the TM lock in row-exclusive (SX) mode. */
export function TmLockBand({ center, size }: { center: Vec3; size: Vec3 }) {
  const lock = useLockState()
  const holders = SESSIONS.filter((s) => lock.sessions[s].tm)
  const on = holders.length > 0
  const material = useMemo(() => new THREE.MeshBasicMaterial({ color: '#facc15', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }), [])
  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(size[0] + 0.3, 0.2, size[2] + 0.3)), [size])
  const edgeMat = useMemo(() => new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 0 }), [])
  const group = useRef<THREE.Group>(null)
  useFrame((state, dt) => {
    const k = 1 - Math.exp(-dt * 5)
    const pulse = 0.5 + 0.5 * Math.sin(state.clock.elapsedTime * 2)
    material.opacity += ((on ? 0.12 + 0.06 * pulse : 0) - material.opacity) * k
    edgeMat.opacity += ((on ? 0.8 : 0) - edgeMat.opacity) * k
    if (group.current) group.current.visible = edgeMat.opacity > 0.01
  })
  const y = center[1] - size[1] / 2 - 0.05
  return (
    <group ref={group} position={[center[0], y, center[2]]}>
      <mesh material={material} raycast={() => null}>
        <boxGeometry args={[size[0] + 0.3, 0.2, size[2] + 0.3]} />
      </mesh>
      <lineSegments geometry={edges} material={edgeMat} raycast={() => null} />
      {on && (
        <Html position={[size[0] / 2 + 0.2, -0.05, 0.3]} zIndexRange={[22, 0]} style={{ pointerEvents: 'none' }}>
          <div className="oae-label whitespace-nowrap rounded border border-yellow-300/70 bg-yellow-400/15 px-1.5 py-px text-[10px] font-semibold text-yellow-100">
            TM: row-exclusive (SX) · {holders.join(', ')}
          </div>
        </Html>
      )}
    </group>
  )
}

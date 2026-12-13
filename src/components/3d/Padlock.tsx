import { useEffect, useMemo, useRef, useState } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import type { SessionId } from '../../simulation/lockSimulator'
import type { Vec3 } from '../../types'
import { SESSION_COLOR } from './locks/lockUi'

/**
 * A padlock in the owning session's colour. It snaps shut when a lock is taken,
 * and swings open and fades out when the lock is released.
 */
export function Padlock({ owner, position, dim }: { owner: SessionId | null; position: Vec3; dim: boolean }) {
  // Keep showing the last owner while the release animation plays.
  const [shown, setShown] = useState<SessionId | null>(owner)
  const changedAt = useRef<number | null>(null)
  const closing = owner !== null
  useEffect(() => {
    changedAt.current = -1
    if (owner) setShown(owner)
  }, [owner])

  const color = SESSION_COLOR[shown ?? 'A']
  const body = useMemo(() => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6, transparent: true, metalness: 0.4, roughness: 0.3 }), [color])
  const shackle = useMemo(() => new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.9, roughness: 0.2, transparent: true }), [])
  const group = useRef<THREE.Group>(null)
  const shackleRef = useRef<THREE.Mesh>(null)

  useFrame((state) => {
    const t = state.clock.elapsedTime
    if (changedAt.current === -1) changedAt.current = t
    const x = changedAt.current === null ? 1 : Math.min(1, (t - changedAt.current) / 0.5)
    // closing: shackle drops from raised (open) to closed with a little bounce; opening: rises and fades.
    const open = closing ? 1 - easeOutBack(x) : x
    if (shackleRef.current) {
      shackleRef.current.position.y = 0.16 + open * 0.14
      shackleRef.current.rotation.y = open * 0.9
    }
    const fade = closing ? 1 : 1 - Math.max(0, (x - 0.4) / 0.6)
    const o = (dim ? 0.35 : 1) * fade
    body.opacity = o
    shackle.opacity = o
    body.emissiveIntensity = closing && x < 1 ? 1.4 : 0.6
    if (group.current) group.current.visible = o > 0.01
    if (!closing && x >= 1 && shown) setShown(null)
  })

  if (!shown) return null
  return (
    <group ref={group} position={position}>
      <mesh material={body}>
        <boxGeometry args={[0.32, 0.26, 0.14]} />
      </mesh>
      <mesh ref={shackleRef} material={shackle} position={[0, 0.16, 0]}>
        <torusGeometry args={[0.1, 0.025, 8, 20, Math.PI]} />
      </mesh>
      <mesh position={[0, -0.02, 0.075]}>
        <circleGeometry args={[0.035, 12]} />
        <meshBasicMaterial color="#0b1020" />
      </mesh>
    </group>
  )
}

function easeOutBack(x: number): number {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

import { useFrame } from '@react-three/fiber'
import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PlanLine } from '../../../simulation/planSimulator'
import type { Vec3 } from '../../../types'
import { Label3D } from './Label3D'
import { execOrder, execState, planParents, planTreePositions } from './planTreeLayout'

const IDLE = new THREE.Color('#334a7a')
const RUNNING = new THREE.Color('#fbbf24')
const DONE = new THREE.Color('#34d399')

/**
 * An execution plan drawn as a tree. When animated, lines run in execution order
 * (deepest / first child first) and a packet of rows flows up to the parent.
 */
export function PlanTree({ lines, progress, showActual }: { lines: PlanLine[]; progress: () => number; showActual: boolean }) {
  const pos = useMemo(() => planTreePositions(lines), [lines])
  const parents = useMemo(() => planParents(lines), [lines])
  const order = useMemo(() => execOrder(lines), [lines])
  const meshes = useRef<Record<number, THREE.Mesh | null>>({})
  const packet = useRef<THREE.Mesh>(null)
  const edges = useMemo(() => {
    const pts: number[] = []
    lines.forEach((l, i) => {
      const p = parents[i]
      if (p === null) return
      pts.push(pos[l.id][0], pos[l.id][1] + 0.32, 0, pos[p][0], pos[p][1] - 0.32, 0)
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [lines, parents, pos])

  useFrame(() => {
    const p = progress()
    const { done, current } = execState(order, p)
    for (const l of lines) {
      const m = meshes.current[l.id]
      if (!m) continue
      const idx = order.indexOf(l.id)
      const c = idx < done ? DONE : l.id === current ? RUNNING : IDLE
      const mat = m.material as THREE.MeshStandardMaterial
      mat.color.copy(c)
      mat.emissive.copy(c).multiplyScalar(0.3)
    }
    // Rows flow up from the line that just finished to its parent.
    const pk = packet.current
    if (!pk) return
    const n = order.length
    const local = p * n - Math.floor(p * n)
    const finished = done > 0 ? order[done - 1] : null
    const parent = finished !== null ? parents[lines.findIndex((l) => l.id === finished)] : null
    if (finished === null || parent === null || p >= 1) {
      pk.visible = false
      return
    }
    pk.visible = true
    const a = pos[finished]
    const b = pos[parent]
    const t = Math.min(1, local * 1.4)
    pk.position.set(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.35)
  })

  return (
    <group>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color="#7c8db5" />
      </lineSegments>
      {lines.map((l) => {
        const [x, y] = pos[l.id]
        const label = `${l.id}  ${l.operation}${l.name ? ` ${l.name}` : ''}`
        const est = showActual && l.aRows !== undefined ? `E-Rows ${fmt(l.rows)} · A-Rows ${fmt(l.aRows)}` : `Rows ${fmt(l.rows)} · Cost ${l.cost}`
        const bad = showActual && l.aRows !== undefined && (l.aRows > l.rows * 10 || l.rows > l.aRows * 10)
        return (
          <group key={l.id} position={[x, y, 0]}>
            <mesh ref={(m) => void (meshes.current[l.id] = m)}>
              <boxGeometry args={[3.2, 0.6, 0.3]} />
              <meshStandardMaterial color={IDLE} roughness={0.5} />
            </mesh>
            <Label3D text={label} position={[0, 0.05, 0.3]} size={0.23} bg={null} color="#f8fafc" bold />
            <Label3D text={est} position={[0, -0.52, 0.3]} size={0.2} bg={null} color={bad ? '#fca5a5' : '#cbd5e1'} />
          </group>
        )
      })}
      <mesh ref={packet} visible={false} raycast={() => null}>
        <sphereGeometry args={[0.16, 16, 16]} />
        <meshBasicMaterial color="#fde68a" toneMapped={false} />
      </mesh>
    </group>
  )
}

const fmt = (n: number) => n.toLocaleString('en-US')
export type { Vec3 }

import { Line } from '@react-three/drei'
import { useMemo } from 'react'
import * as THREE from 'three'
import type { Vec3 } from '../../../types'

/** An arrow from an index leaf entry to the table block its ROWID points to. */
export function RowidArrow({ from, to, color = '#fbbf24', opacity = 1 }: { from: Vec3; to: Vec3; color?: string; opacity?: number }) {
  const { points, conePos, coneRot } = useMemo(() => {
    const a = new THREE.Vector3(...from)
    const b = new THREE.Vector3(...to)
    const mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0, 0.9))
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b)
    const pts = curve.getPoints(20)
    const end = pts[pts.length - 1]
    const before = pts[pts.length - 3]
    const dir = end.clone().sub(before).normalize()
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
    const e = new THREE.Euler().setFromQuaternion(q)
    return { points: pts.map((p) => [p.x, p.y, p.z] as Vec3), conePos: [end.x - dir.x * 0.08, end.y - dir.y * 0.08, end.z - dir.z * 0.08] as Vec3, coneRot: [e.x, e.y, e.z] as Vec3 }
  }, [from, to])
  return (
    <group>
      <Line points={points} color={color} lineWidth={1.6} transparent opacity={opacity} />
      <mesh position={conePos} rotation={coneRot} raycast={() => null}>
        <coneGeometry args={[0.07, 0.18, 10]} />
        <meshBasicMaterial color={color} transparent opacity={opacity} />
      </mesh>
    </group>
  )
}

/** A point along the same curve RowidArrow draws (for the travelling packet). */
export function rowidPoint(from: Vec3, to: Vec3, t: number): Vec3 {
  const a = new THREE.Vector3(...from)
  const b = new THREE.Vector3(...to)
  const mid = a.clone().lerp(b, 0.5).add(new THREE.Vector3(0, 0, 0.9))
  const p = new THREE.QuadraticBezierCurve3(a, mid, b).getPoint(Math.max(0, Math.min(1, t)))
  return [p.x, p.y, p.z]
}

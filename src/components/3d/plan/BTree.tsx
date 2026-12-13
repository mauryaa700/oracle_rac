import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import type { PlanSettings } from '../../../simulation/planSimulator'
import type { Vec3 } from '../../../types'
import { Label3D } from './Label3D'
import { GRID_W, keyRangeText, type IndexLayout } from './planLayout'
import { usePlanHover } from './hover'

export const ROOT_Y = 4.4
export const LEAF_Y = 0.9

const C = {
  root: new THREE.Color('#a78bfa'),
  branch: new THREE.Color('#818cf8'),
  leaf: new THREE.Color('#3b82f6'),
  visited: new THREE.Color('#fbbf24'),
  range: new THREE.Color('#fde68a'),
  dim: new THREE.Color('#334155'),
}

export interface TreeGeometry {
  root: Vec3
  levels: { y: number; xs: number[] }[]
  leafXs: number[]
  leafW: number
  /** Node positions the index walk visits: root, branch per level, leaf. */
  path: Vec3[]
}

function rowXs(n: number, maxSpacing: number): { xs: number[]; spacing: number } {
  const spacing = Math.min(maxSpacing, GRID_W / Math.max(1, n))
  return { xs: Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * spacing), spacing }
}

export function treeGeometry(layout: IndexLayout): TreeGeometry {
  const { xs: leafXs, spacing } = rowXs(layout.dispLeaves, 0.9)
  const k = layout.branchLevels.length
  const levels = layout.branchLevels.map((l, i) => ({ y: ROOT_Y - ((i + 1) * (ROOT_Y - LEAF_Y)) / (k + 1), xs: rowXs(l.disp, 1.25).xs }))
  const root: Vec3 = layout.height === 1 ? [leafXs[0], LEAF_Y, 0] : [0, ROOT_Y, 0]
  const path: Vec3[] = layout.height === 1 ? [root] : [root, ...levels.map((l, i) => [l.xs[layout.pathBranches[i]], l.y, 0] as Vec3), [leafXs[layout.pathLeaf], LEAF_Y, 0]]
  return { root, levels, leafXs, leafW: spacing * 0.72, path }
}

/**
 * The B-tree index: root → branch blocks → a wide row of doubly linked leaf blocks.
 * Blocks on the walked path turn amber as the walk reaches them; a range scan then lights
 * the leaves it reads one after the other.
 */
export function BTree({
  settings,
  layout,
  geo,
  walk,
  range,
  dim,
}: {
  settings: PlanSettings
  layout: IndexLayout
  geo: TreeGeometry
  /** 0..1 progress of the root → leaf walk (read each frame). */
  walk: () => number
  /** 0..1 progress along the leaves of a range scan. */
  range: () => number
  dim: boolean
}) {
  const leaves = useRef<THREE.InstancedMesh>(null)
  const nodeRefs = useRef<(THREE.Mesh | null)[]>([])
  const shown = useRef('')
  const leafGeo = useMemo(() => new THREE.BoxGeometry(geo.leafW, 0.34, 0.3), [geo.leafW])
  const n = geo.path.length
  const single = layout.height === 1

  const edges = useMemo(() => {
    const pts: number[] = []
    const push = (a: Vec3, b: Vec3) => pts.push(a[0], a[1] - 0.2, a[2], b[0], b[1] + 0.2, b[2])
    if (!single) {
      const rows: Vec3[][] = [...geo.levels.map((l) => l.xs.map((x) => [x, l.y, 0] as Vec3)), geo.leafXs.map((x) => [x, LEAF_Y, 0] as Vec3)]
      let parents: Vec3[] = [geo.root]
      for (const row of rows) {
        row.forEach((child, i) => push(parents[Math.min(parents.length - 1, Math.floor((i * parents.length) / row.length))], child))
        parents = row
      }
    }
    // Leaf chain: two parallel lines (next / previous pointers).
    for (let i = 0; i < geo.leafXs.length - 1; i++) {
      const a = geo.leafXs[i] + geo.leafW / 2
      const b = geo.leafXs[i + 1] - geo.leafW / 2
      pts.push(a, LEAF_Y + 0.07, 0, b, LEAF_Y + 0.07, 0, a, LEAF_Y - 0.07, 0, b, LEAF_Y - 0.07, 0)
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    return g
  }, [geo, single])

  useLayoutEffect(() => {
    const m = leaves.current
    if (!m) return
    const o = new THREE.Object3D()
    geo.leafXs.forEach((x, i) => {
      o.position.set(x, LEAF_Y, 0)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      m.setColorAt(i, dim ? C.dim : C.leaf)
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
    shown.current = ''
  }, [geo, dim])

  useFrame(() => {
    const w = walk()
    const r = range()
    const reached = w <= 0 ? -1 : n === 1 ? 0 : Math.min(n - 1, Math.floor(w * (n - 1) + 1e-6))
    const [a, b] = layout.leafRange
    const lastLeaf = r > 0 ? a + Math.floor(r * (b - a) + 1e-6) : -1
    const key = `${reached}|${lastLeaf}|${dim}`
    if (key === shown.current) return
    shown.current = key
    nodeRefs.current.forEach((mesh, i) => {
      if (!mesh) return
      const mat = mesh.material as THREE.MeshStandardMaterial
      const base = dim ? C.dim : mesh.userData.level === 'root' ? C.root : C.branch
      const onPath = mesh.userData.pathIndex as number
      mat.color.copy(onPath >= 0 && onPath <= reached ? C.visited : base)
      mat.emissive.copy(onPath >= 0 && onPath <= reached ? C.visited : base).multiplyScalar(0.35)
      void i
    })
    const m = leaves.current
    if (!m) return
    geo.leafXs.forEach((_, i) => {
      let c = dim ? C.dim : C.leaf
      if (!single && reached >= n - 1 && i === layout.pathLeaf) c = C.visited
      if (single && reached >= 0) c = C.visited
      if (lastLeaf >= 0 && i >= a && i <= lastLeaf) c = C.range
      m.setColorAt(i, c)
    })
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })

  const hover = (text: string) => usePlanHover.setState({ right: text })
  const out = () => usePlanHover.setState({ right: null })
  let nodeIndex = 0
  const node = (pos: Vec3, w: number, level: 'root' | 'branch', pathIndex: number, text: string, key: string) => {
    const i = nodeIndex++
    return (
      <mesh
        key={key}
        position={pos}
        ref={(m) => {
          nodeRefs.current[i] = m
          if (m) m.userData = { level, pathIndex }
        }}
        onPointerMove={(e) => {
          e.stopPropagation()
          hover(text)
        }}
        onPointerOut={out}
      >
        <boxGeometry args={[w, 0.42, 0.34]} />
        <meshStandardMaterial color={level === 'root' ? C.root : C.branch} roughness={0.5} />
      </mesh>
    )
  }

  return (
    <group>
      {!single && node(geo.root, 1.1, 'root', 0, keyRangeText(settings, 'root', 0, 1), 'root')}
      {!single && <Label3D text="root" position={[geo.root[0] + 1.05, geo.root[1], 0.2]} size={0.26} color="#ddd6fe" bg={null} />}
      {geo.levels.map((l, li) =>
        l.xs.map((x, i) =>
          node(
            [x, l.y, 0],
            Math.min(0.95, (GRID_W / l.xs.length) * 0.7),
            'branch',
            i === layout.pathBranches[li] ? li + 1 : -1,
            `${keyRangeText(settings, 'branch', i, l.xs.length)}${layout.branchLevels[li].real > l.xs.length ? ` (1 of ${layout.branchLevels[li].real} shown as ${l.xs.length})` : ''}`,
            `b${li}-${i}`,
          ),
        ),
      )}
      {geo.levels.map((l, li) => (
        <Label3D key={`bl${li}`} text={`branch level ${li + 1}`} position={[l.xs[l.xs.length - 1] + 1.2, l.y, 0.2]} size={0.24} color="#c7d2fe" bg={null} />
      ))}
      <instancedMesh
        ref={leaves}
        args={[leafGeo, undefined, geo.leafXs.length]}
        onPointerMove={(e) => {
          e.stopPropagation()
          const i = e.instanceId ?? 0
          hover(`${keyRangeText(settings, 'leaf', i, geo.leafXs.length)}${layout.leavesPerCube > 1 ? ` · each cube = ${layout.leavesPerCube} leaf blocks` : ''}`)
        }}
        onPointerOut={out}
      >
        <meshStandardMaterial roughness={0.5} emissive="#0b1d38" />
      </instancedMesh>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={dim ? '#334155' : '#7c8db5'} transparent opacity={0.55} />
      </lineSegments>
      <Label3D text={`leaf blocks (${layout.leafBlocks}) ⇄ doubly linked`} position={[0, LEAF_Y - 0.5, 0.2]} size={0.26} color="#bfdbfe" bg={null} />
    </group>
  )
}

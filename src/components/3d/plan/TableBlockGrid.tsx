import { useFrame } from '@react-three/fiber'
import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { MBRC } from '../../../simulation/planSimulator'
import { cubePos, type TableLayout } from './planLayout'
import { usePlanHover } from './hover'

const BASE = new THREE.Color('#1f3a63')
const READ = new THREE.Color('#38bdf8')
const CHUNK = new THREE.Color('#fde68a')
const TARGET = new THREE.Color('#fbbf24')
const DIM = new THREE.Color('#16233f')

/**
 * The segment of EMP_BIG as an InstancedMesh: one cube per block (or per N blocks for big tables),
 * filled bottom-left to top-right in block order, with unformatted blocks above the HWM.
 *
 * mode 'scan': cubes light up in multiblock chunks (MBRC) as progress goes 0 → 1.
 * mode 'targets': only the blocks reached by ROWID light up (index side).
 */
export function TableBlockGrid({
  layout,
  spacing,
  ySpacing = spacing,
  y0,
  depth = 0.16,
  mode,
  progress,
  targets = [],
  hoverSide,
}: {
  layout: TableLayout
  spacing: number
  ySpacing?: number
  y0: number
  depth?: number
  mode: 'scan' | 'targets'
  /** Read every frame. scan: 0..1; targets: how many targets are lit (fractional). */
  progress: () => number
  targets?: number[]
  hoverSide: 'left' | 'right'
}) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const empty = useRef<THREE.InstancedMesh>(null)
  const shown = useRef(-1)
  const { cubes, cols, emptyCubes, blocksPerCube } = layout
  const targetCubes = useMemo(() => targets.map((b) => Math.floor(b / blocksPerCube)), [targets, blocksPerCube])
  const geo = useMemo(() => new THREE.BoxGeometry(spacing * 0.78, ySpacing * 0.78, depth), [spacing, ySpacing, depth])

  useLayoutEffect(() => {
    const m = mesh.current
    if (!m) return
    const o = new THREE.Object3D()
    for (let i = 0; i < cubes; i++) {
      o.position.set(...cubePos(i, cols, spacing, y0, ySpacing))
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      m.setColorAt(i, mode === 'scan' ? BASE : DIM)
    }
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
    const e = empty.current
    if (e) {
      for (let i = 0; i < emptyCubes; i++) {
        o.position.set(...cubePos(cubes + i, cols, spacing, y0, ySpacing))
        o.updateMatrix()
        e.setMatrixAt(i, o.matrix)
      }
      e.instanceMatrix.needsUpdate = true
      e.computeBoundingSphere()
    }
    shown.current = -1
  }, [cubes, cols, emptyCubes, spacing, ySpacing, y0, mode])

  useFrame(() => {
    const m = mesh.current
    if (!m) return
    const p = progress()
    if (mode === 'scan') {
      // Light whole multiblock reads: MBRC blocks per I/O call.
      const blocks = layout.blocks
      const calls = Math.ceil(blocks / MBRC)
      const readBlocks = Math.min(blocks, Math.ceil(p * calls - 1e-9) * MBRC)
      const lit = Math.min(cubes, Math.ceil(readBlocks / blocksPerCube))
      const key = lit * 2 + (p >= 1 ? 1 : 0)
      if (key === shown.current) return
      const chunkCubes = Math.max(1, Math.round(MBRC / blocksPerCube))
      for (let i = 0; i < cubes; i++) m.setColorAt(i, i < lit ? (p < 1 && i >= lit - chunkCubes ? CHUNK : READ) : BASE)
      shown.current = key
    } else {
      const lit = Math.min(targetCubes.length, Math.floor(p + 1e-6))
      if (lit === shown.current) return
      for (let i = 0; i < cubes; i++) m.setColorAt(i, DIM)
      for (let i = 0; i < lit; i++) m.setColorAt(Math.min(cubes - 1, targetCubes[i]), TARGET)
      shown.current = lit
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })

  return (
    <group>
      <instancedMesh
        ref={mesh}
        args={[geo, undefined, cubes]}
        onPointerMove={(e) => {
          e.stopPropagation()
          const i = e.instanceId ?? 0
          const first = i * blocksPerCube
          const label = blocksPerCube > 1 ? `blocks ${first + 1}–${first + blocksPerCube}` : `block ${first + 1}`
          usePlanHover.setState({ [hoverSide]: `EMP_BIG ${label} of ${layout.blocks} · below the HWM: a full scan reads it` })
        }}
        onPointerOut={() => usePlanHover.setState({ [hoverSide]: null })}
      >
        <meshStandardMaterial roughness={0.6} metalness={0.1} emissive="#0b1d38" />
      </instancedMesh>
      {emptyCubes > 0 && (
        <instancedMesh
          ref={empty}
          args={[geo, undefined, emptyCubes]}
          onPointerMove={(e) => {
            e.stopPropagation()
            usePlanHover.setState({ [hoverSide]: 'Above the HWM: allocated to the segment but never used. A full scan stops at the HWM and does not read it.' })
          }}
          onPointerOut={() => usePlanHover.setState({ [hoverSide]: null })}
        >
          <meshBasicMaterial color="#94a3b8" wireframe transparent opacity={0.55} />
        </instancedMesh>
      )}
    </group>
  )
}

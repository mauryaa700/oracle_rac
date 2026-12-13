import { useRef } from 'react'
import * as THREE from 'three'
import { Html, Line } from '@react-three/drei'
import { componentById } from '../../data/components'
import { useAnimatedMaterial, useNodeMaterial, useNodeVisual } from '../../hooks/useNodeVisual'
import type { RowId } from '../../simulation/lockSimulator'
import type { OracleComponent, Vec3 } from '../../types'
import { Padlock } from './Padlock'
import { itlSlotPosition } from './TableShelf'
import { SESSION_COLOR } from './locks/lockUi'
import { useLockState } from './locks/useLockState'

/** One EMP row inside the block: value, lock byte, padlock and the lock byte → ITL pointer. */
export function RowTile({ component }: { component: OracleComponent }) {
  const { id, position, size, color } = component
  const row = id.replace('row', '') as RowId
  const { hovered, selected, status, availability, handlers } = useNodeVisual(id)
  const group = useRef<THREE.Group>(null)
  const material = useNodeMaterial(color, 0.75, 0.25)
  useAnimatedMaterial(material, { baseOpacity: 0.75, baseEmissive: 0.25, status, hovered, selected, availability, group })
  const lock = useLockState()
  const r = lock.rows[row]
  const owner = r.owner
  const itl = owner ? lock.sessions[owner].itl : null
  const dim = status === 'dim'
  const uncommitted = r.value !== r.committed
  const lockByte: Vec3 = [position[0] - size[0] / 2 + 0.12, position[1] + size[1] / 2 - 0.12, position[2] + size[2] / 2 + 0.01]
  const shelf = componentById.tableShelf

  return (
    <>
      <group ref={group} position={position} {...handlers}>
        <mesh material={material}>
          <boxGeometry args={size} />
        </mesh>
        {/* lock byte */}
        <mesh position={[-size[0] / 2 + 0.12, size[1] / 2 - 0.12, size[2] / 2 + 0.01]} raycast={() => null}>
          <boxGeometry args={[0.14, 0.14, 0.04]} />
          <meshStandardMaterial color={owner ? SESSION_COLOR[owner] : '#1e293b'} emissive={owner ? SESSION_COLOR[owner] : '#000'} emissiveIntensity={owner ? 1 : 0} />
        </mesh>
      </group>
      <Html position={[position[0] + 0.05, position[1] - 0.08, position[2] + size[2] / 2 + 0.02]} center zIndexRange={[21, 0]} style={{ pointerEvents: 'none' }}>
        <div className="oae-label flex flex-col items-center font-mono leading-tight" style={{ opacity: dim ? 0.4 : 1 }}>
          <span className="text-[10px] font-bold text-slate-950">{row}</span>
          <span className={`rounded px-0.5 text-[10px] font-bold ${uncommitted ? 'bg-red-500/80 text-white' : 'text-slate-950'}`}>{r.value}</span>
          <span className="text-[8px] text-slate-800">lock byte: {itl !== null ? itl + 1 : 0}</span>
        </div>
      </Html>
      {itl !== null && owner && (
        <Line
          points={[lockByte, itlSlotPosition(shelf, itl)]}
          color={SESSION_COLOR[owner]}
          lineWidth={1.4}
          dashed
          dashSize={0.08}
          gapSize={0.05}
          transparent
          opacity={dim ? 0.35 : 0.95}
        />
      )}
      <Padlock owner={owner} position={[position[0], position[1] + size[1] / 2 + 0.24, position[2] + 0.1]} dim={dim} />
    </>
  )
}

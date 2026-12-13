import { useMemo } from 'react'
import { Html } from '@react-three/drei'
import { useAnimatedMaterial, useNodeMaterial, useNodeVisual } from '../../hooks/useNodeVisual'
import type { OracleComponent } from '../../types'
import { BoxEdges } from './BoxEdges'
import { NodeLabel } from './NodeLabel'
import { TmLockBand } from './TmLockBand'
import { SESSION_COLOR } from './locks/lockUi'
import { useLockState } from './locks/useLockState'

/** x position of ITL slot i in the block header. */
export function itlSlotPosition(c: OracleComponent, i: number): [number, number, number] {
  return [c.position[0] - 0.9 + i * 1.05, c.position[1] + c.size[1] / 2 - 0.28, c.position[2] + 0.1]
}

/**
 * The EMP data block, zoomed in: a translucent "shelf" holding the row tiles,
 * with ITL slots in the block header and the TM lock band around it.
 */
export function TableShelf({ component }: { component: OracleComponent }) {
  const { id, position, size, color } = component
  const { hovered, selected, status, availability, handlers } = useNodeVisual(id)
  const material = useNodeMaterial(color, 0.1, 0.1)
  useMemo(() => {
    material.depthWrite = false
  }, [material])
  useAnimatedMaterial(material, { baseOpacity: 0.1, baseEmissive: 0.1, status, hovered, selected, availability })
  const lock = useLockState()
  const dim = status === 'dim'

  return (
    <>
      <group position={position} {...handlers}>
        <mesh material={material}>
          <boxGeometry args={size} />
        </mesh>
        <BoxEdges size={size} color="#8cc2ff" opacity={0.6} status={status} hovered={hovered} availability={availability} />
        {/* block header strip */}
        <mesh position={[0, size[1] / 2 - 0.28, 0]} raycast={() => null}>
          <boxGeometry args={[size[0] - 0.1, 0.42, size[2] - 0.05]} />
          <meshBasicMaterial color="#1e3a8a" transparent opacity={dim ? 0.15 : 0.35} depthWrite={false} />
        </mesh>
      </group>
      <Html position={[position[0] - size[0] / 2 + 0.35, position[1] + size[1] / 2 - 0.28, position[2] + 0.3]} center zIndexRange={[21, 0]} style={{ pointerEvents: 'none' }}>
        <div className="oae-label text-[9px] font-bold tracking-wider text-sky-200" style={{ opacity: dim ? 0.4 : 1 }}>
          ITL
        </div>
      </Html>
      {lock.itl.map((owner, i) => (
        <group key={i} position={itlSlotPosition(component, i)}>
          <mesh raycast={() => null}>
            <boxGeometry args={[0.9, 0.3, 0.2]} />
            <meshStandardMaterial
              color={owner ? SESSION_COLOR[owner] : '#334155'}
              emissive={owner ? SESSION_COLOR[owner] : '#000000'}
              emissiveIntensity={owner ? 0.6 : 0}
              transparent
              opacity={dim ? 0.3 : 0.9}
            />
          </mesh>
          <Html position={[0, 0, 0.12]} center zIndexRange={[21, 0]} style={{ pointerEvents: 'none' }}>
            <div className="oae-label whitespace-nowrap font-mono text-[9px] font-bold text-slate-950" style={{ opacity: dim ? 0.4 : 1, color: owner ? '#0b1020' : '#94a3b8' }}>
              {i + 1}: {owner ? `txn ${owner}` : 'free'}
            </div>
          </Html>
        </group>
      ))}
      <TmLockBand center={position} size={size} />
      <NodeLabel
        id={id}
        text="EMP block (buffer cache)"
        color={color}
        position={component.labelOffset ? [position[0] + component.labelOffset[0], position[1] + component.labelOffset[1], position[2]] : position}
        status={status}
        availability={availability}
        hovered={hovered}
        selected={selected}
      />
    </>
  )
}

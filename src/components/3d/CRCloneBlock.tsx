import { useRef, useState } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { packetState } from '../../animation/packetState'
import { useAnimatedMaterial, useNodeMaterial, useNodeVisual } from '../../hooks/useNodeVisual'
import { getCurrentStep, getWorldState, useExplorerStore } from '../../store/useExplorerStore'
import type { OracleComponent } from '../../types'
import { BoxEdges } from './BoxEdges'
import { NodeLabel } from './NodeLabel'

/**
 * The consistent-read (CR) clone: a ghost copy of the data block in the buffer cache
 * (semi-transparent, blue outline). While undo is being applied it still shows the
 * current value; when the before image arrives it switches to SAL = 5000.
 */
export function CRCloneBlock({ component }: { component: OracleComponent }) {
  const { id, position, size, color } = component
  const { hovered, selected, status, availability, handlers } = useNodeVisual(id)
  const group = useRef<THREE.Group>(null)
  const material = useNodeMaterial(color, 0.22, 0.35)
  useAnimatedMaterial(material, { baseOpacity: 0.22, baseEmissive: 0.35, status, hovered, selected, group, availability })

  const undo = useExplorerStore((s) => getWorldState(s).undo)
  const applyingNow = useExplorerStore((s) => getCurrentStep(s)?.effects?.undo?.clone === 'applied')
  const [arrived, setArrived] = useState(true)
  useFrame((state) => {
    const a = !applyingNow || packetState.progress > 0.92
    if (a !== arrived) setArrived(a)
    if (group.current) group.current.rotation.y = Math.sin(state.clock.elapsedTime * 0.8) * 0.08
  })
  const applied = undo?.clone === 'applied' && arrived
  const sal = applied ? 5000 : (undo?.dataSal ?? 5000)

  return (
    <>
      <group ref={group} position={position} {...handlers}>
        <mesh material={material}>
          <boxGeometry args={size} />
        </mesh>
        <BoxEdges size={[size[0] * 1.04, size[1] * 1.04, size[2] * 1.04]} color="#93c5fd" opacity={0.95} status={status} hovered={hovered} availability={availability} />
      </group>
      {availability !== 'absent' && (
        <Html position={[position[0] + 0.95, position[1] + 0.05, position[2]]} center zIndexRange={[24, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className="oae-label whitespace-nowrap rounded-md border border-sky-300/70 bg-sky-950/85 px-2 py-1 text-[10px] leading-tight text-sky-100 shadow-[0_0_14px_rgba(96,165,250,0.5)]"
            style={{ opacity: status === 'dim' ? 0.35 : 1, transition: 'opacity 400ms' }}
          >
            <div className="font-semibold text-sky-300">CR clone · as of SCN 1000</div>
            <div className="font-mono">
              7839 KING SAL ={' '}
              <b className={applied ? 'text-emerald-300' : 'text-red-300'}>{sal}</b>
              {!applied && <span className="text-slate-400"> (applying undo…)</span>}
            </div>
          </div>
        </Html>
      )}
      <NodeLabel
        id={id}
        text={component.shortName ?? component.name}
        color={color}
        position={[position[0], position[1] + 0.62, position[2]]}
        status={status}
        availability={availability}
        hovered={hovered}
        selected={selected}
      />
    </>
  )
}

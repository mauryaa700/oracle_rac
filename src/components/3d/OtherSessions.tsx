import { useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { packetState } from '../../animation/packetState'
import { useNodeVisual } from '../../hooks/useNodeVisual'
import { getCurrentStep, useExplorerStore } from '../../store/useExplorerStore'
import { scenarioById } from '../../data/scenarios'
import type { OracleComponent } from '../../types'
import { NodeLabel } from './NodeLabel'

/** A row of small gray avatars: the other sessions that commit transactions during the query. */
export function OtherSessions({ component }: { component: OracleComponent }) {
  const { id, position, size, color } = component
  const { hovered, selected, status, availability, handlers } = useNodeVisual(id)
  const usesLab = useExplorerStore((s) => !!scenarioById[s.scenarioId].usesUndoLab)
  const txns = useExplorerStore((s) => s.undoLab.otherTxns)
  const churning = useExplorerStore((s) => getCurrentStep(s)?.effects?.undo?.ringPhase === 'churn')
  const count = usesLab ? Math.max(1, Math.min(12, txns)) : 4
  const material = useMemo(
    () => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.2, transparent: true, opacity: 0.85 }),
    [color],
  )
  const refs = useRef<(THREE.Group | null)[]>([])

  useFrame((state, dt) => {
    const k = 1 - Math.exp(-dt * 8)
    const targetOpacity = status === 'dim' ? 0.25 : hovered ? 1 : 0.85
    material.opacity += (targetOpacity - material.opacity) * k
    material.emissiveIntensity += ((hovered ? 1 : status === 'active' ? 0.6 : 0.2) - material.emissiveIntensity) * k
    refs.current.forEach((g, i) => {
      if (!g) return
      // During the churn step each avatar "commits" in turn: a little hop.
      const turn = churning ? packetState.progress * count - i : -1
      const hop = turn > 0 && turn < 1 ? Math.sin(turn * Math.PI) * 0.45 : 0
      g.position.y = hop + Math.sin(state.clock.elapsedTime * 2 + i) * 0.03
    })
  })

  const span = size[0]
  return (
    <>
      <group position={position} {...handlers}>
        {Array.from({ length: count }, (_, i) => {
          const x = count === 1 ? 0 : -span / 2 + (span * i) / (count - 1)
          return (
            <group key={i} position={[x, 0, 0]}>
              <group ref={(g) => void (refs.current[i] = g)}>
                <mesh material={material} position={[0, 0.28, 0]}>
                  <sphereGeometry args={[0.14, 16, 12]} />
                </mesh>
                <mesh material={material} position={[0, 0, 0]}>
                  <capsuleGeometry args={[0.13, 0.16, 4, 10]} />
                </mesh>
              </group>
            </group>
          )
        })}
      </group>
      <NodeLabel
        id={id}
        text={usesLab ? `Other sessions · ${txns} txns` : 'Other sessions'}
        color={color}
        position={[position[0], position[1] + 0.85, position[2]]}
        status={status}
        availability={availability}
        hovered={hovered}
        selected={selected}
      />
    </>
  )
}

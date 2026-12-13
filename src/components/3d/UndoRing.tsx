import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Html } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { useAnimatedMaterial, useNodeMaterial, useNodeVisual } from '../../hooks/useNodeVisual'
import { clock } from '../../simulation/undoSimulator'
import type { OracleComponent } from '../../types'
import { NodeLabel } from './NodeLabel'
import { RING_SLOT, UNDO_COLORS, beforeImageSlot, ringCenter, ringRadius, slotPosition } from './undo/undoLayout'
import { useUndoRing } from './undo/useUndoRing'

const RED = new THREE.Color('#ff2d3d')

/**
 * The undo tablespace drawn as a translucent cylinder with a ring of undo blocks on top,
 * used like a circular buffer. Colours come from the undo simulator's current frame:
 * orange = active, yellow = unexpired, gray = expired, dark = never used.
 */
export function UndoRing({ component }: { component: OracleComponent }) {
  const { id, position, color } = component
  const { hovered, selected, status, availability, alert, handlers } = useNodeVisual(id)
  const { sim, frame, frameIndex, phase } = useUndoRing()
  const n = frame.slots.length
  const r = ringRadius(n)
  const center = ringCenter()
  const shell = useNodeMaterial(color, 0.16, 0.12)
  useMemo(() => {
    shell.depthWrite = false
  }, [shell])
  useAnimatedMaterial(shell, { baseOpacity: 0.16, baseEmissive: 0.12, status, hovered, selected, availability, alert })

  const bi = beforeImageSlot(sim, frameIndex)
  const dim = status === 'dim'

  return (
    <>
      <group {...handlers}>
        {/* the tablespace: a translucent cylinder */}
        <mesh position={[position[0], position[1] + 0.1, position[2]]} material={shell}>
          <cylinderGeometry args={[r + 0.35, r + 0.35, 1.5, 48, 1, true]} />
        </mesh>
        <mesh position={[center[0], center[1] - 0.12, center[2]]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[r - 0.32, r + 0.32, 48]} />
          <meshBasicMaterial color="#0b1a12" transparent opacity={dim ? 0.25 : 0.7} side={THREE.DoubleSide} />
        </mesh>
        {frame.slots.map((slot, i) => (
          <UndoSlotMesh
            key={`${n}-${i}`}
            position={slotPosition(i, n)}
            color={UNDO_COLORS[slot.status]}
            crumble={!!slot.justOverwritten}
            focus={frame.focus === i}
            dim={dim}
          />
        ))}
      </group>

      {/* B's before image marker, or the place it was lost */}
      {bi.index >= 0 && (
        <Html position={addY(slotPosition(bi.index, n), 0.5)} center zIndexRange={[22, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className={`oae-label whitespace-nowrap rounded px-1.5 py-px text-[10px] font-bold shadow ${
              bi.lost ? 'bg-red-500 text-white' : 'bg-amber-300 text-slate-950'
            }`}
            style={{ opacity: dim ? 0.4 : 1 }}
          >
            {bi.lost ? '✗ 5000 overwritten' : 'B: 5000'}
          </div>
        </Html>
      )}

      {/* simulated clock + last event, while the ring is changing */}
      {(phase === 'churn' || phase === 'final') && (
        <Html position={[center[0] + r + 2.3, center[1] + 0.6, center[2]]} center zIndexRange={[22, 0]} style={{ pointerEvents: 'none' }}>
          <div className="oae-label w-56 rounded-md border border-white/15 bg-black/75 px-2 py-1 text-center text-[10px] leading-snug text-slate-200">
            <span className="font-mono font-bold text-amber-200">⏱ {clock(frame.t)}</span> · {frame.event}
          </div>
        </Html>
      )}

      <NodeLabel
        id={id}
        text={`Undo Tablespace · ${n} blocks`}
        color={color}
        position={[position[0], position[1] - 1.25, position[2] + r + 0.4]}
        status={status}
        availability={availability}
        hovered={hovered}
        selected={selected}
      />
    </>
  )
}

function addY(p: [number, number, number], dy: number): [number, number, number] {
  return [p[0], p[1] + dy, p[2]]
}

/** One undo block in the ring. Crumbles (shrinks, flashes red) when it is overwritten. */
function UndoSlotMesh({ position, color, crumble, focus, dim }: { position: [number, number, number]; color: string; crumble: boolean; focus: boolean; dim: boolean }) {
  const mesh = useRef<THREE.Mesh>(null)
  // One material per slot; the colour eases towards the new status colour.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, transparent: true, opacity: 0.95 }), [])
  const target = useMemo(() => new THREE.Color(color), [color])
  const crumbleStart = useRef<number | null>(null)
  useEffect(() => {
    if (crumble) crumbleStart.current = -1 // start on next frame
  }, [crumble])

  useFrame((state, dt) => {
    const m = mesh.current
    if (!m) return
    const t = state.clock.elapsedTime
    if (crumbleStart.current === -1) crumbleStart.current = t
    const k = 1 - Math.exp(-dt * 8)
    let scale = focus ? 1.15 + 0.08 * Math.sin(t * 6) : 1
    let emissive = focus ? 1.2 : 0.5
    material.color.lerp(target, k)
    material.emissive.lerp(target, k)
    if (crumbleStart.current !== null) {
      const x = (t - crumbleStart.current) / 1.6
      if (x < 1) {
        // shrink and flash red, then come back as the new owner's undo
        scale = 1 - 0.75 * Math.sin(Math.PI * x)
        material.emissive.copy(RED)
        emissive = 1.5
        m.rotation.y = x * Math.PI * 2
      } else {
        crumbleStart.current = null
        m.rotation.y = 0
      }
    }
    material.emissiveIntensity += (emissive - material.emissiveIntensity) * k
    material.opacity += ((dim ? 0.3 : 0.95) - material.opacity) * k
    m.scale.setScalar(m.scale.x + (scale - m.scale.x) * Math.min(1, k * 2))
  })

  return (
    <mesh ref={mesh} position={position} material={material}>
      <boxGeometry args={[RING_SLOT, RING_SLOT * 0.7, RING_SLOT]} />
    </mesh>
  )
}

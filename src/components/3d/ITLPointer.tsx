import { useMemo, useRef } from 'react'
import { Html, Line } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { makeCurve } from '../../animation/paths'
import { componentById } from '../../data/components'
import { getWorldState, useExplorerStore } from '../../store/useExplorerStore'
import type { Vec3 } from '../../types'
import { beforeImageSlot, dataBlockPosition, slotPosition } from './undo/undoLayout'
import { useUndoRing } from './undo/useUndoRing'

const COLORS = { active: '#fb923c', committed: '#facc15', following: '#7dd3fc', broken: '#ef4444' } as const

/**
 * Thin dashed line from the ITL entry in the data block header to the undo that holds
 * the before image: the cached undo block when it is in the buffer cache, otherwise the
 * block in the undo tablespace ring. It glows while being followed and breaks (red)
 * when that undo has been overwritten.
 */
export function ITLPointer() {
  const itl = useExplorerStore((s) => getWorldState(s).undo?.itl ?? 'none')
  const undoBlockCached = useExplorerStore((s) => !getWorldState(s).absent.includes('undoBlock'))
  const { sim, frame, frameIndex } = useUndoRing()
  const bi = beforeImageSlot(sim, frameIndex)

  const from: Vec3 = useMemo(() => {
    const p = dataBlockPosition()
    return [p[0], p[1] + 0.24, p[2]]
  }, [])
  const to: Vec3 | null =
    itl !== 'broken' && undoBlockCached
      ? componentById.undoBlock.position
      : bi.index >= 0
        ? slotPosition(bi.index, frame.slots.length)
        : null

  const points = useMemo(() => {
    if (!to) return null
    return makeCurve(from, to, undoBlockCached && itl !== 'broken' ? 0.5 : 1.2).getPoints(40)
  }, [from, to, undoBlockCached, itl])

  const lineRef = useRef<{ material: { dashOffset: number } } | null>(null)
  useFrame((_, dt) => {
    if (lineRef.current && itl === 'following') lineRef.current.material.dashOffset -= dt * 1.5
  })

  if (itl === 'none' || !points) return null
  const color = COLORS[itl]

  if (itl === 'broken') {
    // Draw the pointer with a gap near the end: the undo it points to is gone.
    const cut = Math.floor(points.length * 0.72)
    const gap = Math.floor(points.length * 0.84)
    const mid = points[Math.floor((cut + gap) / 2)]
    return (
      <>
        <Line points={points.slice(0, cut)} color={color} lineWidth={2.2} dashed dashSize={0.18} gapSize={0.1} transparent opacity={0.95} />
        <Line points={points.slice(gap)} color={color} lineWidth={2.2} dashed dashSize={0.18} gapSize={0.1} transparent opacity={0.6} />
        <Html position={[mid.x, mid.y, mid.z]} center zIndexRange={[26, 0]} style={{ pointerEvents: 'none' }}>
          <div className="oae-label whitespace-nowrap rounded-full bg-red-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-[0_0_14px_rgba(239,68,68,0.8)]">
            ✗ undo gone
          </div>
        </Html>
      </>
    )
  }

  const mid = points[Math.floor(points.length / 2)]
  return (
    <>
      <Line
        ref={lineRef as never}
        points={points}
        color={color}
        lineWidth={itl === 'following' ? 3 : 1.4}
        dashed
        dashSize={0.16}
        gapSize={0.1}
        transparent
        opacity={itl === 'following' ? 1 : 0.85}
      />
      <Html position={[mid.x, mid.y + 0.15, mid.z]} center zIndexRange={[26, 0]} style={{ pointerEvents: 'none' }}>
        <div className="oae-label whitespace-nowrap rounded bg-black/70 px-1.5 py-px text-[9px] font-semibold" style={{ color }}>
          ITL → undo
        </div>
      </Html>
    </>
  )
}

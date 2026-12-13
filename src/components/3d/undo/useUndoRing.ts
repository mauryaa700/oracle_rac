import { useState } from 'react'
import { useFrame } from '@react-three/fiber'
import { packetState } from '../../../animation/packetState'
import { getUndoSimulation } from '../../../simulation/undoSimulator'
import { getWorldState, undoSettingsFor, useExplorerStore } from '../../../store/useExplorerStore'
import { frameIndexFor } from './undoLayout'

/** The undo simulation for the current scenario and the frame the ring should show right now. */
export function useUndoRing() {
  const settings = useExplorerStore((s) => undoSettingsFor(s))
  const phase = useExplorerStore((s) => getWorldState(s).undo?.ringPhase ?? 'start')
  const sim = getUndoSimulation(settings)
  const [frameIndex, setFrameIndex] = useState(() => frameIndexFor(sim, phase, packetState.progress))
  // During the churn step the ring animates with the packet; otherwise it is fixed per phase.
  useFrame(() => {
    const i = frameIndexFor(sim, phase, packetState.progress)
    if (i !== frameIndex) setFrameIndex(i)
  })
  const safe = Math.min(frameIndex, sim.frames.length - 1)
  return { sim, frameIndex: safe, frame: sim.frames[safe], phase }
}

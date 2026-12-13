import { scenarioById } from '../../data/scenarios'
import { isComponentVisible, useExplorerStore } from '../../store/useExplorerStore'
import type { OracleComponent } from '../../types'
import { BufferCacheGrid } from './BufferCacheGrid'
import { CRCloneBlock } from './CRCloneBlock'
import { OtherSessions } from './OtherSessions'
import { RowTile } from './RowTile'
import { TableShelf } from './TableShelf'
import { UndoRing } from './UndoRing'
import { DiskFile } from './DiskFile'
import { MemoryBlock } from './MemoryBlock'
import { ProcessNode } from './ProcessNode'

/** Picks the right primitive for a component based on its shape. */
export function ComponentNode({ component }: { component: OracleComponent }) {
  const visible = useExplorerStore((s) => isComponentVisible(s, component.id))
  const undoModule = useExplorerStore((s) => scenarioById[s.scenarioId].module === 'undo')
  if (!visible) return null
  // In the read consistency module the undo tablespace is drawn as a ring buffer of undo blocks.
  if (undoModule && component.id === 'undoTablespace') return <UndoRing component={component} />
  return <Primitive component={component} />
}

function Primitive({ component }: { component: OracleComponent }) {
  switch (component.shape) {
    case 'laptop':
    case 'tower':
    case 'capsule':
    case 'sphere':
      return <ProcessNode component={component} />
    case 'ghost':
      return <CRCloneBlock component={component} />
    case 'avatars':
      return <OtherSessions component={component} />
    case 'shelf':
      return <TableShelf component={component} />
    case 'rowTile':
      return <RowTile component={component} />
    case 'grid':
      return <BufferCacheGrid component={component} />
    case 'cylinder':
    case 'cylinders':
      return <DiskFile component={component} />
    default:
      return <MemoryBlock component={component} />
  }
}

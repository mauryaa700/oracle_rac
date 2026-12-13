import { useEffect } from 'react'
import { Navigate, useParams } from 'react-router'
import { useExplorerStore, type LabKind } from '../store/useExplorerStore'
import { ScenarioWorkspace } from './LearnPage'

/** Lab tab: free play with the Undo Lab sliders, the Lock Lab consoles or the Index Lab. */
export function LabPage() {
  const { kind } = useParams()
  const labKind: LabKind | null = kind === 'lock' ? 'lock' : kind === 'undo' ? 'undo' : kind === 'index' ? 'index' : null
  useEffect(() => {
    if (labKind) useExplorerStore.getState().enterMode('lab', { labKind })
  }, [labKind])
  if (!labKind) return <Navigate to={`/lab/${useExplorerStore.getState().labKind}`} replace />
  return <ScenarioWorkspace mode="lab" />
}

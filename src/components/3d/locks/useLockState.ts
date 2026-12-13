import { getLockState, useExplorerStore } from '../../../store/useExplorerStore'

/** Current lock simulator state (scripted replay, or the live Lock Lab). */
export function useLockState() {
  return useExplorerStore((s) => getLockState(s))
}

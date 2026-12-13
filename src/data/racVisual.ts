import { nodeById, type RacState } from '../simulation/racSimulator'
import { parseRacId } from './racComponents'

/**
 * Whether a RAC component is in the scene right now: parts of a node that is not in the
 * cluster are absent; parts of a node whose instance is down are dimmed. Redo threads and undo
 * tablespaces stay on shared storage even when their instance is down (recovery needs them).
 */
export function racAvailability(rac: RacState, id: string): 'normal' | 'closed' | 'absent' {
  const p = parseRacId(id)
  if (!p) return 'normal'
  const n = nodeById(rac, p.node)
  if (!n) return 'absent'
  if (p.kind === 'redo' || p.kind === 'undo') return 'normal'
  if (p.kind === 'node') return n.powered ? 'normal' : 'closed'
  if (p.kind === 'vip') return n.vipHost === n.id ? 'normal' : 'closed'
  if (p.kind === 'ic') return n.powered && n.icUp ? 'normal' : 'closed'
  if (p.kind === 'cw') return n.powered && n.state !== 'REBOOTING' ? 'normal' : 'closed'
  if (p.kind === 'lsnr') return n.state === 'UP' && n.publicUp ? 'normal' : 'closed'
  return n.state === 'UP' ? 'normal' : 'closed'
}

export const nodeStateLabel = (rac: RacState, id: number) => {
  const n = nodeById(rac, id)
  if (!n) return ''
  if (!n.powered) return 'POWERED OFF'
  if (n.state === 'UP') return 'UP · OPEN'
  if (n.state === 'REBOOTING') return 'EVICTED · REBOOTING'
  if (n.state === 'STARTING') return 'STARTING'
  return n.state
}

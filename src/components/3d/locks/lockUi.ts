import type { RowId, SessionId } from '../../../simulation/lockSimulator'

/** Session colours used everywhere in the locks module. */
export const SESSION_COLOR: Record<SessionId, string> = { A: '#60a5fa', B: '#f87171', C: '#4ade80', D: '#facc15' }
export const SESSION_COMPONENT: Record<SessionId, string> = { A: 'sessionA', B: 'sessionB', C: 'sessionC', D: 'otherSessions' }
export const SERVER_COMPONENT: Record<SessionId, string> = { A: 'serverA', B: 'serverB', C: 'serverC', D: 'otherSessions' }
export const rowComponent = (r: RowId) => `row${r}`

import { dbByName, type DgDatabase, type DgState } from '../simulation/dataGuardSimulator'
import type { DgKind, DgSite } from './dgComponents'

/** Splits a Data Guard component id ('dg-mum-lgwr') into its site and kind. */
export function parseDgId(id: string): { site: DgSite; kind: DgKind } | null {
  const m = /^dg-(mum|hyd)-(\w+)$/.exec(id)
  return m ? { site: m[1] as DgSite, kind: m[2] as DgKind } : null
}

const STANDBY_ONLY: DgKind[] = ['rfs', 'mrp', 'srl']
const PRIMARY_ONLY: DgKind[] = ['transport']
const INSTANCE: DgKind[] = ['sga', 'redoBuffer', 'lgwr', 'arcn', 'transport', 'rfs', 'mrp', 'session']

/** Whether a site component is working in the current roles ('closed' draws it dimmed). */
export function dgAvailability(dg: DgState, id: string, troubleshoot = false): 'normal' | 'closed' {
  const p = parseDgId(id)
  if (!p) return 'normal'
  const db = dbByName(dg, p.site)
  if (!db || !db.siteUp) return 'closed'
  if (db.openMode === 'DOWN' && INSTANCE.includes(p.kind)) return 'closed'
  if (db.needsReinstate && INSTANCE.includes(p.kind)) return 'closed'
  const primary = db.role === 'PRIMARY'
  if (primary && STANDBY_ONLY.includes(p.kind)) return 'closed'
  if (!primary && PRIMARY_ONLY.includes(p.kind)) return 'closed'
  // In a case, a stopped MRP0 is for the student to find, so it is not dimmed.
  if (!primary && p.kind === 'mrp' && !troubleshoot && (!db.applyOn || db.role === 'SNAPSHOT STANDBY')) return 'closed'
  if (!primary && p.kind === 'session' && db.openMode === 'MOUNTED') return 'closed'
  return 'normal'
}

export const roleLabel = (db: DgDatabase | undefined) =>
  !db ? '' : !db.siteUp ? 'SITE DOWN' : db.needsReinstate ? 'NEEDS REINSTATE' : db.openMode === 'DOWN' ? `${db.role} · SHUT DOWN` : `${db.role} · ${db.openMode}`

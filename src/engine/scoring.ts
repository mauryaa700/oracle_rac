import type { Case } from './caseTypes'

/**
 * Troubleshooting case scoring (out of 100):
 *   Root cause correct ............ 40
 *   Key evidence selected ......... 20 (shared out over the case's key clues; -5 per red herring picked)
 *   Immediate fix correct ......... 20
 *   Long-term prevention correct .. 10
 *   Efficiency bonus .............. up to 10 (only with the right root cause backed by a key clue: 10 at or under par,
 *                                    then -1 per extra investigation step)
 *   Hints ......................... -5 each (max 3)
 *   Pause time .................... -2 per use
 */

export const POINTS = { rootCause: 40, evidence: 20, fix: 20, prevention: 10, efficiency: 10, hint: 5, pause: 2, redHerring: 5 } as const
export const MAX_HINTS = 3

export type Badge = 'Junior DBA' | 'DBA' | 'Senior DBA' | 'Oracle Ace'

export function badgeFor(score: number): Badge {
  if (score >= 95) return 'Oracle Ace'
  if (score >= 80) return 'Senior DBA'
  if (score >= 50) return 'DBA'
  return 'Junior DBA'
}

export interface DiagnosisAnswers {
  diagnosisId: string | null
  evidence: string[]
  fixId: string | null
  preventionId: string | null
}

export interface ScoreInput {
  caseDef: Pick<Case, 'correctDiagnosisId' | 'correctFixId' | 'correctPreventionId' | 'clues' | 'parSteps'>
  answers: DiagnosisAnswers
  steps: number
  hintsUsed: number
  pauses: number
}

export interface ScoreBreakdown {
  rootCause: number
  evidence: number
  fix: number
  prevention: number
  efficiency: number
  hintPenalty: number
  pausePenalty: number
  total: number
  badge: Badge
  keyFound: number
  keyTotal: number
  redHerringsPicked: number
}

export function efficiencyBonus(steps: number, par: number, rootCorrect: boolean): number {
  if (!rootCorrect) return 0
  if (steps <= par) return POINTS.efficiency
  return Math.max(0, POINTS.efficiency - (steps - par))
}

export function evidenceScore(caseDef: ScoreInput['caseDef'], selected: string[]): { score: number; keyFound: number; keyTotal: number; redHerringsPicked: number } {
  const key = caseDef.clues.filter((c) => c.isKey).map((c) => c.id)
  const herrings = new Set(caseDef.clues.filter((c) => c.isRedHerring).map((c) => c.id))
  const chosen = new Set(selected)
  const keyFound = key.filter((k) => chosen.has(k)).length
  const redHerringsPicked = [...chosen].filter((k) => herrings.has(k)).length
  const raw = key.length ? (POINTS.evidence * keyFound) / key.length : POINTS.evidence
  const score = Math.max(0, Math.min(POINTS.evidence, Math.round(raw - POINTS.redHerring * redHerringsPicked)))
  return { score, keyFound, keyTotal: key.length, redHerringsPicked }
}

export function scoreCase(input: ScoreInput): ScoreBreakdown {
  const { caseDef, answers } = input
  const rootOk = answers.diagnosisId === caseDef.correctDiagnosisId
  const ev = evidenceScore(caseDef, answers.evidence)
  const rootCause = rootOk ? POINTS.rootCause : 0
  const fix = answers.fixId === caseDef.correctFixId ? POINTS.fix : 0
  const prevention = answers.preventionId === caseDef.correctPreventionId ? POINTS.prevention : 0
  // No bonus for a lucky guess: the right root cause must be backed by at least one key clue.
  const efficiency = efficiencyBonus(input.steps, caseDef.parSteps, rootOk && ev.keyFound > 0)
  const hintPenalty = Math.min(input.hintsUsed, MAX_HINTS) * POINTS.hint
  const pausePenalty = input.pauses * POINTS.pause
  const total = Math.max(0, Math.min(100, rootCause + ev.score + fix + prevention + efficiency - hintPenalty - pausePenalty))
  return {
    rootCause,
    evidence: ev.score,
    fix,
    prevention,
    efficiency,
    hintPenalty,
    pausePenalty,
    total,
    badge: badgeFor(total),
    keyFound: ev.keyFound,
    keyTotal: ev.keyTotal,
    redHerringsPicked: ev.redHerringsPicked,
  }
}

/** Overall DBA rank on the case library: the badge of the average best score over solved cases. */
export function dbaRank(bestScores: number[], totalCases: number): { average: number; badge: Badge | null; solved: number; totalCases: number } {
  if (bestScores.length === 0) return { average: 0, badge: null, solved: 0, totalCases }
  const average = Math.round(bestScores.reduce((a, b) => a + b, 0) / bestScores.length)
  return { average, badge: badgeFor(average), solved: bestScores.length, totalCases }
}

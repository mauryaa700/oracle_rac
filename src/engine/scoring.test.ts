import { describe, expect, it } from 'vitest'
import { badgeFor, dbaRank, efficiencyBonus, evidenceScore, scoreCase, type ScoreInput } from './scoring'

const caseDef: ScoreInput['caseDef'] = {
  correctDiagnosisId: 'd1',
  correctFixId: 'f1',
  correctPreventionId: 'p1',
  parSteps: 4,
  clues: [
    { id: 'k1', text: '', isKey: true, isRedHerring: false },
    { id: 'k2', text: '', isKey: true, isRedHerring: false },
    { id: 'n1', text: '', isKey: false, isRedHerring: false },
    { id: 'r1', text: '', isKey: false, isRedHerring: true },
  ],
}
const perfect = { diagnosisId: 'd1', evidence: ['k1', 'k2'], fixId: 'f1', preventionId: 'p1' }

describe('scoring', () => {
  it('gives 100 for a perfect diagnosis at or under par', () => {
    const s = scoreCase({ caseDef, answers: perfect, steps: 4, hintsUsed: 0, pauses: 0 })
    expect(s).toMatchObject({ rootCause: 40, evidence: 20, fix: 20, prevention: 10, efficiency: 10, total: 100, badge: 'Oracle Ace' })
  })

  it('splits the evidence points over the key clues and penalises red herrings', () => {
    expect(evidenceScore(caseDef, ['k1']).score).toBe(10)
    expect(evidenceScore(caseDef, ['k1', 'k2', 'n1']).score).toBe(20)
    expect(evidenceScore(caseDef, ['k1', 'k2', 'r1']).score).toBe(15)
    expect(evidenceScore(caseDef, ['r1']).score).toBe(0)
  })

  it('loses 1 efficiency point per step over par and none without the right root cause', () => {
    expect(efficiencyBonus(4, 4, true)).toBe(10)
    expect(efficiencyBonus(7, 4, true)).toBe(7)
    expect(efficiencyBonus(30, 4, true)).toBe(0)
    expect(efficiencyBonus(1, 4, false)).toBe(0)
  })

  it('subtracts 5 per hint (max 3) and 2 per pause', () => {
    const s = scoreCase({ caseDef, answers: perfect, steps: 4, hintsUsed: 5, pauses: 2 })
    expect(s.hintPenalty).toBe(15)
    expect(s.pausePenalty).toBe(4)
    expect(s.total).toBe(81)
    expect(s.badge).toBe('Senior DBA')
  })

  it('gives no efficiency bonus for a guess without key evidence', () => {
    const s = scoreCase({ caseDef, answers: { ...perfect, evidence: [] }, steps: 0, hintsUsed: 0, pauses: 0 })
    expect(s.efficiency).toBe(0)
    expect(s.total).toBe(70)
  })

  it('never goes below 0', () => {
    const s = scoreCase({ caseDef, answers: { diagnosisId: 'd2', evidence: ['r1'], fixId: 'f2', preventionId: 'p2' }, steps: 20, hintsUsed: 3, pauses: 9 })
    expect(s.total).toBe(0)
    expect(s.badge).toBe('Junior DBA')
  })

  it('maps scores to badges at the documented thresholds', () => {
    expect([49, 50, 79, 80, 94, 95].map(badgeFor)).toEqual(['Junior DBA', 'DBA', 'DBA', 'Senior DBA', 'Senior DBA', 'Oracle Ace'])
  })

  it('ranks the DBA by the average best score of solved cases', () => {
    expect(dbaRank([], 6).badge).toBeNull()
    expect(dbaRank([100, 80], 6)).toMatchObject({ average: 90, badge: 'Senior DBA', solved: 2 })
  })
})

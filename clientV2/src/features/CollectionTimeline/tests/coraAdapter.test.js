import { describe, expect, it } from 'vitest'
import { calculateCora } from '../../../shared/lib.js'
import { CORA_COLOR, coraLatest, coraScore } from '../lib/coraAdapter.js'

// A snapshot row with its by-severity triplets, and the equivalent shape the
// shared calculateCora takes (the dashboard badge path).
const row = {
  snapshotAt: '2026-01-10T00:00:00Z',
  assignedHighCount: 20,
  assignedMediumCount: 100,
  assignedLowCount: 30,
  assessedHighCount: 18,
  assessedMediumCount: 80,
  assessedLowCount: 30,
  highCount: 2,
  mediumCount: 10,
  lowCount: 1,
}
const asMetrics = r => ({
  assessmentsBySeverity: { high: r.assignedHighCount, medium: r.assignedMediumCount, low: r.assignedLowCount },
  assessedBySeverity: { high: r.assessedHighCount, medium: r.assessedMediumCount, low: r.assessedLowCount },
  findings: { high: r.highCount, medium: r.mediumCount, low: r.lowCount },
})

describe('coraAdapter', () => {
  it('coraScore matches the shared calculateCora weightedAvg for the same state', () => {
    const expected = calculateCora(asMetrics(row))
    expect(coraScore(row)).toBe(expected.weightedAvg)
    expect(coraScore(row)).toBeCloseTo((((2 + 2) / 20) * 10 + ((20 + 10) / 100) * 4 + (1 / 30) * 1) / 15 * 100, 10)
  })

  it('treats missing assessed/finding counters as 0 but a wholly missing assigned triplet as a gap', () => {
    const partial = { assignedHighCount: 10, assignedMediumCount: null, assignedLowCount: null, highCount: 1 }
    // Only one assigned field present: still computes (nulls read as 0).
    expect(coraScore(partial)).toBe(calculateCora({
      assessmentsBySeverity: { high: 10, medium: 0, low: 0 },
      assessedBySeverity: { high: 0, medium: 0, low: 0 },
      findings: { high: 1, medium: 0, low: 0 },
    }).weightedAvg)

    expect(coraScore({ ...row, assignedHighCount: null, assignedMediumCount: null, assignedLowCount: null })).toBe(null)
    expect(coraScore({ highCount: 5 })).toBe(null)
    expect(coraScore(null)).toBe(null)
  })

  it('coraLatest scans back past trailing rows that cannot compute', () => {
    const noAssigned = { snapshotAt: '2026-01-11T00:00:00Z', highCount: 99 }
    const latest = coraLatest([row, noAssigned])
    expect(latest.weightedAvg).toBe(coraScore(row))
    expect(latest.riskRating).toBe(calculateCora(asMetrics(row)).riskRating)
    expect(coraLatest([noAssigned])).toBe(null)
    expect(coraLatest([])).toBe(null)
  })

  it('exports one CORA line color', () => {
    expect(CORA_COLOR).toMatch(/^#[0-9a-f]{6}$/i)
  })
})

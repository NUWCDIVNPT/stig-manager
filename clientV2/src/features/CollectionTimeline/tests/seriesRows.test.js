import { describe, expect, it } from 'vitest'
import { formatMetricValue, groupRows, keysAtLatestPoint, latestOf, toPoint } from '../lib/seriesRows.js'

const rows = [
  { snapshotAt: '2026-01-01T00:00:00Z', benchmarkId: 'A', n: 1 },
  { snapshotAt: '2026-01-01T00:00:00Z', benchmarkId: 'B', n: 5 },
  { snapshotAt: '2026-01-02T00:00:00Z', benchmarkId: 'A', n: 4, isCurrent: 1 },
]

describe('seriesRows', () => {
  it('groupRows keeps first-seen order and applies init from the first row', () => {
    const groups = groupRows(rows, r => r.benchmarkId, r => ({ label: `STIG ${r.benchmarkId}` }))
    expect(groups.map(g => g.key)).toEqual(['A', 'B'])
    expect(groups[0].label).toBe('STIG A')
    expect(groups[0].rows).toHaveLength(2)
    expect(groups[1].rows).toHaveLength(1)
  })

  it('keysAtLatestPoint lists only the keys with a row at the last point', () => {
    // B was captured on the first day only.
    expect([...keysAtLatestPoint(rows, r => r.benchmarkId)]).toEqual(['A'])
    expect([...keysAtLatestPoint(rows.slice(0, 2), r => r.benchmarkId)].sort()).toEqual(['A', 'B'])
    expect(keysAtLatestPoint([], r => r.benchmarkId).size).toBe(0)
  })

  it('toPoint carries the live flag and extras', () => {
    const p = toPoint(rows[2], 4, { rev: 'V1R1' })
    expect(p.x).toBeInstanceOf(Date)
    expect(p).toMatchObject({ y: 4, live: true, rev: 'V1R1' })
    expect(toPoint(rows[0], 1).live).toBe(false)
  })

  it('latestOf reads the last row', () => {
    const valueOf = r => r.n
    expect(latestOf(rows, valueOf)).toBe(4)
    expect(latestOf([], valueOf)).toBe(null)
  })

  it('formatMetricValue rounds and suffixes percent mode', () => {
    expect(formatMetricValue(41.6, 'percent')).toBe('42%')
    expect(formatMetricValue(41.6, 'count')).toBe(42)
    expect(formatMetricValue(null, 'percent')).toBe('0%')
  })
})

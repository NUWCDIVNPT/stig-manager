import { describe, expect, it } from 'vitest'
import { useChartMode } from '../composables/useChartMode.js'
import { chartFor, COUNTER_METRICS } from '../lib/metricCatalog.js'

const metric = key => COUNTER_METRICS.find(m => m.key === key)
const row = { snapshotAt: '2026-01-31T00:00:00Z', ruleCount: 2000, assessedCount: 1700, pass: 1275, highCount: 3 }

describe('useChartMode', () => {
  it('opens the workflow-progress charts in percent mode and the rest in count mode', () => {
    const { modeFor } = useChartMode()
    expect(modeFor(chartFor(metric('assessedCount'), 'STIG'))).toBe('percent')
    expect(modeFor(metric('accepted'))).toBe('percent')
    expect(modeFor(metric('pass'))).toBe('count')
    // No denominator: count only.
    expect(modeFor(metric('highCount'))).toBe('count')
  })

  it('keeps a chosen mode per chart', () => {
    const { modeFor, setMode } = useChartMode()
    const assessed = metric('assessedCount')
    setMode(assessed, 'count')
    expect(modeFor(assessed)).toBe('count')
    expect(modeFor(metric('accepted'))).toBe('percent')
  })

  it('plots the share in percent mode and the raw counter in count mode', () => {
    const { pointValue } = useChartMode()
    const assessed = metric('assessedCount')
    expect(pointValue(row, assessed)).toBe(85)
    expect(pointValue(row, assessed, 'count')).toBe(1700)
    expect(pointValue({ ruleCount: 0, assessedCount: 0 }, assessed, 'percent')).toBe(0)
  })

  it('builds points whose tooltip detail gives the figure the mode does not plot', () => {
    const { chartPoint } = useChartMode()
    const assessed = metric('assessedCount')
    expect(chartPoint(row, assessed, 'percent', { rev: 'V1R2' })).toEqual({
      x: new Date(row.snapshotAt),
      y: 85,
      live: false,
      detail: '1,700 of 2,000',
      rev: 'V1R2',
    })
    expect(chartPoint(row, assessed, 'count').detail).toBe('85% of 2,000')
    // The denominator is the metric's own: Pass is a share of the assessed checks.
    expect(chartPoint(row, metric('pass'), 'percent').detail).toBe('1,275 of 1,700')
    expect(chartPoint(row, metric('highCount')).detail).toBeUndefined()
  })

  it('gives a percent legend figure the counts behind it as hover text', () => {
    const { latestTip } = useChartMode()
    const earlier = { ...row, assessedCount: 100 }
    expect(latestTip([earlier, row], metric('assessedCount'), 'percent')).toBe('1,700 of 2,000 checks at the latest point shown')
    expect(latestTip([row], metric('pass'), 'percent')).toBe('1,275 of 1,700 assessed checks at the latest point shown')
    // Count mode and an empty range fall back to the legend's generic text.
    expect(latestTip([row], metric('assessedCount'), 'count')).toBeUndefined()
    expect(latestTip([], metric('assessedCount'), 'percent')).toBeUndefined()
  })
})

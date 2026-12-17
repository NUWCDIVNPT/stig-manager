import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { useComposition } from '../composables/useComposition.js'

// Workflow funnel over 200 checks: 50 accepted, 30 submitted, 10 rejected,
// 120 assessed in total (so 30 saved), leaving 80 unassessed.
const first = { snapshotAt: '2026-01-01T00:00:00Z', ruleCount: 200, assessedCount: 60, accepted: 10, submitted: 10, rejected: 0 }
const last = { snapshotAt: '2026-01-31T00:00:00Z', ruleCount: 200, assessedCount: 120, accepted: 50, submitted: 30, rejected: 10 }

const bandByLabel = (c, label) => c.bands.find(b => b.label === label)

describe('useComposition', () => {
  it('plots the four assessed bands as percents of ruleCount and leaves Unassessed legend-only', () => {
    const c = useComposition(ref([first, last]))
    expect(c.series.value.map(s => s.label)).toEqual(['Accepted', 'Submitted', 'Rejected', 'Saved'])
    expect(c.bands.map(b => b.label)).toEqual(['Accepted', 'Submitted', 'Rejected', 'Saved', 'Unassessed'])

    const lastPct = Object.fromEntries(c.series.value.map(s => [s.label, s.data[1].y]))
    expect(lastPct).toEqual({ Accepted: 25, Submitted: 15, Rejected: 5, Saved: 15 })
    // The plotted bands plus the unplotted remainder cover every check.
    const unassessedPct = (bandByLabel(c, 'Unassessed').val(last) / last.ruleCount) * 100
    expect(Object.values(lastPct).reduce((a, b) => a + b, 0) + unassessedPct).toBe(100)
    expect(c.series.value[0].data[1].x).toEqual(new Date(last.snapshotAt))
    // Each point carries the counts behind its percent for the tooltip.
    expect(c.series.value[0].data[1].detail).toBe('50 of 200')
  })

  it('gives Unassessed the same fill as the dashboard Progress card', () => {
    const c = useComposition(ref([]))
    expect(bandByLabel(c, 'Unassessed').color).toBe('var(--metrics-status-chart-unassessed)')
  })

  it('derives Saved as the assessed remainder, floored at zero', () => {
    const c = useComposition(ref([]))
    const saved = bandByLabel(c, 'Saved')
    expect(saved.val(last)).toBe(30)
    // Inconsistent counters (status counts exceeding assessed) do not go negative.
    expect(saved.val({ assessedCount: 5, accepted: 10, submitted: 0, rejected: 0 })).toBe(0)
    expect(bandByLabel(c, 'Unassessed').val({ ruleCount: 5, assessedCount: 10 })).toBe(0)
  })

  it('gives each band its latest share for the legend and the counts behind it for the hover text', () => {
    const c = useComposition(ref([first, last]))
    expect(c.latest(bandByLabel(c, 'Accepted'))).toBe('25%')
    expect(c.latest(bandByLabel(c, 'Unassessed'))).toBe('40%')
    expect(c.latestTip(bandByLabel(c, 'Accepted'))).toBe('50 of 200 checks at the latest point shown')
    expect(c.latestTip(bandByLabel(c, 'Unassessed'))).toBe('80 of 200 checks at the latest point shown')
    expect(c.totalChecks.value).toBe(200)
  })

  it('is safe on empty rows and a zero rule count', () => {
    const empty = useComposition(ref([]))
    expect(empty.series.value.every(s => s.data.length === 0)).toBe(true)
    expect(empty.totalChecks.value).toBe(0)
    expect(empty.latest(bandByLabel(empty, 'Accepted'))).toBe('0%')
    expect(empty.latestTip(bandByLabel(empty, 'Accepted'))).toBeUndefined()

    const zero = useComposition(ref([{ snapshotAt: '2026-01-01', ruleCount: 0, assessedCount: 0, accepted: 0 }]))
    expect(zero.series.value[0].data[0].y).toBe(0)
  })
})

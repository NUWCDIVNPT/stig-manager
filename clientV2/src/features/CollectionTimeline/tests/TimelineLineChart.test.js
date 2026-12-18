import { describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import { renderWithProviders } from '../../../testUtils/utils'
import TimelineLineChart from '../components/TimelineLineChart.vue'

// jsdom has no canvas: stand in for PrimeVue's Chart and keep the options it
// was handed so the x-axis configuration can be checked directly.
const captured = vi.hoisted(() => ({ options: null }))
vi.mock('primevue/chart', () => ({
  default: {
    name: 'Chart',
    props: ['type', 'data', 'options'],
    setup(props) {
      captured.options = props.options
      return () => null
    },
  },
}))

const series = [{
  label: 'Assessed',
  color: '#4a90d9',
  data: [
    { x: new Date('2026-12-07T05:00:00Z'), y: 1 },
    { x: new Date('2026-12-08T05:00:00Z'), y: 2 },
  ],
}]

describe('timelineLineChart x-axis', () => {
  it('never ticks below a day, whatever the range', () => {
    renderWithProviders(TimelineLineChart, { props: { series } })
    const x = captured.options.scales.x
    expect(x.type).toBe('time')
    // Snapshots are daily at most: sub-day ticks would make one capture a day
    // look like several.
    expect(x.time.minUnit).toBe('day')
    // No unit is forced, so long ranges can still step up to week/month ticks.
    expect(x.time.unit).toBeUndefined()
    expect(x.time.displayFormats).toMatchObject({ day: 'MMM d', week: 'MMM d', month: 'MMM yyyy' })
  })

  it('keeps the capture time in the tooltip', () => {
    renderWithProviders(TimelineLineChart, { props: { series } })
    expect(captured.options.scales.x.time.tooltipFormat).toBe('PP HH:mm')
  })
})

// A hovered point as Chart.js hands it to the tooltip.
function point(label, y, raw = {}, dataset = {}) {
  return {
    label: 'Dec 8, 2026 05:00',
    dataset: { label, borderColor: '#4a90d9', ...dataset },
    raw,
    parsed: { y },
    formattedValue: String(y),
  }
}

// Hover: call the tooltip handler the way Chart.js does, then read the tooltip.
async function hover(dataPoints, props = {}) {
  renderWithProviders(TimelineLineChart, { props: { series, ...props } })
  const { tooltip } = captured.options.plugins
  const chart = { canvas: document.createElement('canvas'), width: 800 }
  const sorted = tooltip.itemSort ? dataPoints.toSorted(tooltip.itemSort) : dataPoints
  tooltip.external({ chart, tooltip: { opacity: 1, caretX: 100, caretY: 50, dataPoints: sorted } })
  await nextTick()
  const leave = async () => {
    tooltip.external({ chart, tooltip: { opacity: 0, dataPoints: [] } })
    await nextTick()
  }
  return { tip: document.querySelector('.chart-tip'), leave }
}
const cells = tip => Array.from(tip.querySelectorAll('.chart-tip-rows > span:not(.chart-tip-swatch)'), el => el.textContent)

describe('timelineLineChart tooltip', () => {
  it('picks up every line at the capture nearest the cursor, matched by date', () => {
    renderWithProviders(TimelineLineChart, { props: { series } })
    // By x and not by index: a line that starts later in the range has its
    // nth point on another day.
    expect(captured.options.interaction).toEqual({ mode: 'nearest', axis: 'x', intersect: false })
    // Drawn as a page element, which a tall list does not outgrow.
    expect(captured.options.plugins.tooltip.enabled).toBe(false)
  })

  it('lists each line with its revision and value, and goes away when the cursor leaves', async () => {
    const { tip, leave } = await hover([
      point('STIG_A', 40, { rev: 'V1R1', detail: '40 of 100' }),
      point('STIG_B', 85, { rev: 'V2R3' }),
    ], { valueSuffix: '%' })
    expect(tip.querySelector('.chart-tip-title').textContent.trim()).toBe('Dec 8, 2026 05:00')
    // Series order: this chart is not ranked.
    expect(cells(tip)).toEqual(['STIG_A (V1R1)', '40% (40 of 100)', 'STIG_B (V2R3)', '85%'])
    await leave()
    expect(document.querySelector('.chart-tip')).toBeNull()
  })

  it('lists a ranked chart largest first', async () => {
    const { tip, leave } = await hover([point('Low', 3), point('High', 90), point('Mid', 41)], { tooltipRanked: true })
    expect(cells(tip)).toEqual(['High', '90', 'Mid', '41', 'Low', '3'])
    await leave()
  })

  it('says how many lines a long list leaves out', async () => {
    const many = Array.from({ length: 27 }, (_, i) => point(`STIG_${i}`, i))
    const { tip, leave } = await hover(many, { tooltipRanked: true })
    expect(tip.querySelectorAll('.chart-tip-swatch')).toHaveLength(20)
    expect(cells(tip).slice(0, 2)).toEqual(['STIG_26', '26'])
    expect(tip.querySelector('.chart-tip-more').textContent.trim()).toBe('+7 more')
    await leave()
  })

  it('marks the current-state point and names a revision change', async () => {
    const { tip, leave } = await hover([
      point('STIG_A', 5, { live: true, rev: 'V1R2', revChange: { from: 'V1R1', to: 'V1R2' } }),
      point('Total', 9, {}, { note: 'Everything so far' }),
    ])
    expect(tip.querySelector('.chart-tip-title').textContent.trim()).toBe('Dec 8, 2026 05:00 · Current state')
    expect(tip.querySelector('.chart-tip-notes').textContent.trim().split('\n')).toEqual([
      'STIG_A: revision changed V1R1 → V1R2',
      'Total: Everything so far',
    ])
    await leave()
  })

  it('lists a point breakdown under its own line', async () => {
    const { tip, leave } = await hover([
      point('CAT 1', 6, { breakdown: [{ label: 'STIG_A', value: 4 }, { label: 'STIG_B', value: 2 }] }),
      point('CAT 2', 0, { breakdown: [] }),
    ])
    expect(cells(tip)).toEqual(['CAT 1', '6', 'STIG_A', '4', 'STIG_B', '2', 'CAT 2', '0'])
    await leave()
  })
})

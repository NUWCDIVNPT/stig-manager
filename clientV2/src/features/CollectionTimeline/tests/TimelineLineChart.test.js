import { describe, expect, it, vi } from 'vitest'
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

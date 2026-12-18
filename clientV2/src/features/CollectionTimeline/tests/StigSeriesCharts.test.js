import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import StigSeriesCharts from '../components/StigSeriesCharts.vue'

vi.mock('primevue/chart', () => ({ default: { template: '<div class="chart-stub" />' } }))

const COUNTS = { revisionStr: 'V1R1', assetCount: 10, ruleCount: 1000, assessedCount: 400, highCount: 20, accepted: 100 }
const row = (snapshotAt, benchmarkId, extra = {}) => ({ snapshotAt, benchmarkId, ...COUNTS, ...extra })

// RHEL_7 was unassigned after its 11/02 capture; RHEL_8 runs to the live point.
const series = [
  row('2026-11-01T00:05:00Z', 'RHEL_7'),
  row('2026-11-02T00:05:00Z', 'RHEL_7'),
  row('2026-12-16T00:05:00Z', 'RHEL_8'),
  row('2026-12-17T12:00:00Z', 'RHEL_8', { isCurrent: 1 }),
]

function mountView() {
  return mount(StigSeriesCharts, {
    props: { series },
    global: { stubs: { GridSearch: true, AddChartControl: true, MetricChartCard: true, TimelineLineChart: true }, directives: { tooltip: {} } },
  })
}

const checkboxOf = (wrapper, name) => wrapper.findAll('.panel-row').find(r => r.text().includes(name)).find('input')
const totals = wrapper => wrapper.find('.totals-summary').text().replace(/\s+/g, ' ')

describe('stigSeriesCharts', () => {
  it('lists a STIG that is no longer assigned apart from the others, unchecked, with its last capture', () => {
    const wrapper = mountView()
    expect(wrapper.find('.panel-subhead').text()).toBe('No longer assigned')
    expect(checkboxOf(wrapper, 'RHEL_8').element.checked).toBe(true)
    expect(checkboxOf(wrapper, 'RHEL_7').element.checked).toBe(false)
    const removedRow = wrapper.findAll('.panel-row').find(r => r.text().includes('RHEL_7'))
    expect(removedRow.text()).toContain(`last captured ${new Date('2026-11-02T00:05:00Z').toLocaleDateString()}`)
    expect(wrapper.find('.panel-count').text()).toBe('1 of 2 shown')
  })

  it('totals only the assigned STIGs, also when a removed one is plotted', async () => {
    const wrapper = mountView()
    expect(totals(wrapper)).toBe('Across 1 STIG: Assessed 400,CAT 1 20,Accepted 100')

    await checkboxOf(wrapper, 'RHEL_7').setValue(true)
    expect(wrapper.find('.panel-count').text()).toBe('2 of 2 shown')
    expect(totals(wrapper)).toBe('Across 1 assigned STIG: Assessed 400,CAT 1 20,Accepted 100')
  })
})

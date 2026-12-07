import { fireEvent, screen } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../../testUtils/utils.js'
import MetricsSummaryGrid from '../MetricsSummaryGrid.vue'

// The VirtualScroller measures nothing in JSDOM, so the real DataTable renders
// no body. Headers are what these tests check, so the mock renders the column
// children (each of which yields a mocked Column).
vi.mock('primevue/datatable', () => ({
  default: {
    name: 'DataTable',
    props: ['value', 'sortField', 'sortOrder'],
    template: `
      <div data-testid="mock-datatable" :data-sort-field="sortField" :data-sort-order="sortOrder">
        <table>
          <thead><tr><slot /></tr></thead>
          <tbody><tr v-for="row in value" :key="row.benchmarkId ?? row.assetId"><td>{{ row.benchmarkId ?? row.assetName }}</td><td data-cell="stigCnt">{{ row.stigCnt }}</td><td data-cell="notReviewed">{{ row.notReviewed }}</td><td data-cell="revisionPinned">{{ String(row.revisionPinned) }}</td></tr></tbody>
        </table>
        <slot v-if="!value.length" name="empty" />
      </div>
    `,
  },
}))

vi.mock('primevue/column', () => ({
  default: {
    name: 'Column',
    props: ['field', 'header', 'sortField'],
    template: '<th :data-field="field" :data-sort-field="sortField">{{ header }}</th>',
  },
}))

vi.mock('../ColumnToggle.vue', () => ({
  default: {
    name: 'ColumnToggle',
    props: ['modelValue', 'columns'],
    emits: ['update:modelValue'],
    template: `
      <div data-testid="column-toggle">
        <button
          v-for="c in columns"
          :key="c.field"
          type="button"
          :data-option="c.field"
          @click="$emit('update:modelValue', modelValue.some(s => s.field === c.field)
            ? modelValue.filter(s => s.field !== c.field)
            : [...modelValue, c])"
        >{{ c.header }}</button>
      </div>
    `,
  },
}))

const metrics = {
  assessments: 10,
  assessed: 5,
  minTs: '2026-01-01T00:00:00Z',
  maxTs: '2026-02-01T00:00:00Z',
  maxTouchTs: '2026-02-01T00:00:00Z',
  statuses: { saved: 2, submitted: 1, accepted: 1, rejected: 0 },
  results: { pass: 3, fail: 1, notapplicable: 1, other: 5 },
  findings: { low: 1, medium: 1, high: 1 },
  assessmentsBySeverity: { low: 3, medium: 4, high: 3 },
  assessedBySeverity: { low: 2, medium: 2, high: 1 },
}

const stigRows = [
  { benchmarkId: 'RHEL_9_STIG', title: 'Red Hat Enterprise Linux 9', revisionStr: 'V1R2', revisionPinned: true, assets: 3, metrics },
  { benchmarkId: 'MS_Windows_11_STIG', title: 'Microsoft Windows 11', revisionStr: 'V2R8', revisionPinned: false, assets: 3, metrics },
]
const checklistRows = [{ assetId: '1', name: 'host-1', labels: [], benchmarkId: 'RHEL_9_STIG', revisionStr: 'V1R2', revisionPinned: true, metrics }]
const assetRows = [
  { assetId: '1', name: 'host-1', labels: [], benchmarkIds: ['RHEL_9_STIG', 'MS_Windows_11_STIG'], metrics },
  { assetId: '2', name: 'host-2', labels: [], benchmarkIds: [], metrics },
]

function bodyRows(container) {
  return [...container.querySelectorAll('tbody td:first-child')].map(td => td.textContent)
}

function headerFields(container) {
  return [...container.querySelectorAll('th[data-field]')].map(th => th.dataset.field)
}

function toggleOptions() {
  return [...screen.getByTestId('column-toggle').querySelectorAll('button')].map(b => b.dataset.option)
}

describe('metricsSummaryGrid column toggle', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('offers every column except the identity column, default-hidden ones included', () => {
    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    const headers = headerFields(container)
    expect(headers[0]).toBe('benchmarkId')
    expect(toggleOptions()).not.toContain('benchmarkId')
    // Shown columns keep their grid order in the toggle
    expect(toggleOptions().filter(f => headers.includes(f))).toEqual(headers.slice(1))
    // Extra endpoint data is offered but starts off
    for (const field of ['title', 'ruleCount', 'assessedCnt', 'notReviewed', 'saved', 'pass', 'notapplicable', 'checksCat1', 'assessedCat3']) {
      expect(toggleOptions()).toContain(field)
      expect(headers).not.toContain(field)
    }
  })

  it('shows a default-hidden column once turned on and stores only that change', async () => {
    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    await fireEvent.click(screen.getByRole('button', { name: 'Pass' }))

    expect(headerFields(container)).toContain('pass')
    expect(JSON.parse(localStorage.getItem('metricsGrid.columns.stig'))).toEqual({ pass: true })

    await fireEvent.click(screen.getByRole('button', { name: 'Pass' }))

    expect(headerFields(container)).not.toContain('pass')
    expect(JSON.parse(localStorage.getItem('metricsGrid.columns.stig'))).toEqual({})
  })

  it('derives not reviewed from checks minus assessed', () => {
    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    expect([...container.querySelectorAll('td[data-cell="notReviewed"]')].map(td => td.textContent)).toEqual(['5', '5'])
  })

  it('carries the pinned-revision flag onto STIG and checklist rows for RevisionColumn', () => {
    const pinned = container => [...container.querySelectorAll('td[data-cell="revisionPinned"]')].map(td => td.textContent)

    const stigGrid = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })
    expect(pinned(stigGrid.container)).toEqual(['true', 'false'])
    stigGrid.unmount()

    const checklistGrid = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: checklistRows, aggType: 'unagg', parentAggType: 'stig', dataKey: 'assetId' },
    })
    expect(pinned(checklistGrid.container)).toEqual(['true'])
  })

  it('counts the assigned STIGs for an asset row', () => {
    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: assetRows, aggType: 'asset', dataKey: 'assetId' },
    })

    expect([...container.querySelectorAll('td[data-cell="stigCnt"]')].map(td => td.textContent)).toEqual(['2', '0'])
  })

  it('hides a deselected column and remembers it per column set', async () => {
    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    await fireEvent.click(screen.getByRole('button', { name: 'Oldest' }))

    expect(headerFields(container)).not.toContain('oldest')
    expect(headerFields(container)).toContain('newest')
    expect(JSON.parse(localStorage.getItem('metricsGrid.columns.stig'))).toEqual({ oldest: false })

    await fireEvent.click(screen.getByRole('button', { name: 'Oldest' }))

    expect(headerFields(container)).toContain('oldest')
    expect(JSON.parse(localStorage.getItem('metricsGrid.columns.stig'))).toEqual({})
  })

  it('applies stored column choices on mount', () => {
    localStorage.setItem('metricsGrid.columns.stig', JSON.stringify({ cat3: false, cat2: false, fail: true }))

    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    expect(headerFields(container)).not.toContain('cat3')
    expect(headerFields(container)).not.toContain('cat2')
    expect(headerFields(container)).toContain('cat1')
    expect(headerFields(container)).toContain('fail')
  })

  it('never hides the identity column even if stored as hidden', () => {
    localStorage.setItem('metricsGrid.columns.stig', JSON.stringify({ benchmarkId: false }))

    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    expect(headerFields(container)[0]).toBe('benchmarkId')
  })

  it('keys the checklist grid under its parent so it does not share the parent grid choices', () => {
    localStorage.setItem('metricsGrid.columns.stig', JSON.stringify({ oldest: false }))

    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: checklistRows, aggType: 'unagg', parentAggType: 'stig', dataKey: 'assetId' },
    })

    expect(headerFields(container)).toContain('oldest')
    expect(headerFields(container)[0]).toBe('assetName')
  })

  it('shows the title and badge in the header bar', () => {
    renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: checklistRows, aggType: 'unagg', parentAggType: 'stig', title: 'Checklists', badge: 'Asset 7' },
    })

    expect(screen.getByRole('heading', { name: 'Checklists' })).toBeInTheDocument()
    expect(screen.getByText('Asset 7')).toBeInTheDocument()
  })

  it('filters rows on the searchable columns after the debounce', async () => {
    vi.useFakeTimers()
    try {
      const { container } = renderWithProviders(MetricsSummaryGrid, {
        props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
      })
      expect(bodyRows(container)).toHaveLength(2)

      await fireEvent.update(screen.getByRole('textbox', { name: 'Search rows' }), 'windows')
      expect(bodyRows(container)).toHaveLength(2)

      await vi.advanceTimersByTimeAsync(250)
      expect(bodyRows(container)).toEqual(['MS_Windows_11_STIG'])

      // Title text only counts once the Title column is shown
      await fireEvent.update(screen.getByRole('textbox', { name: 'Search rows' }), 'red hat')
      await vi.advanceTimersByTimeAsync(250)
      expect(bodyRows(container)).toEqual([])
      expect(container.querySelector('.agg-grid-empty-state').textContent).toContain('No rows match the current search and filters.')

      await fireEvent.click(screen.getByRole('button', { name: 'Title' }))
      expect(bodyRows(container)).toEqual(['RHEL_9_STIG'])

      await fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
      await vi.advanceTimersByTimeAsync(250)
      expect(bodyRows(container)).toHaveLength(2)
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('applies filter rules from the Filter button', async () => {
    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    await fireEvent.click(screen.getByRole('button', { name: 'Filters' }))
    await fireEvent.click(await screen.findByRole('button', { name: 'Add rule' }))
    const value = await screen.findByRole('textbox', { name: 'Value' })
    await fireEvent.update(value, 'windows')
    expect(bodyRows(container)).toHaveLength(2)

    await fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    expect(bodyRows(container)).toEqual(['MS_Windows_11_STIG'])
    const trigger = screen.getByRole('button', { name: 'Filters, 1 applied' })
    await fireEvent.mouseEnter(trigger)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Any column contains "windows"')
  })

  it('ignores unreadable stored values', () => {
    localStorage.setItem('metricsGrid.columns.stig', '{not json')

    const { container } = renderWithProviders(MetricsSummaryGrid, {
      props: { apiMetricsSummary: stigRows, aggType: 'stig', dataKey: 'benchmarkId' },
    })

    expect(headerFields(container)).toContain('oldest')
  })
})

describe('metricsSummaryGrid default sort', () => {
  const labelRows = [{ labelId: 'L1', name: 'web', color: '000000', description: '', assets: 2, metrics }]
  const collectionRows = [{ collectionId: '1', name: 'Prod', assets: 2, stigs: 1, checklists: 2, metrics }]
  const sortOf = () => {
    const dt = screen.getByTestId('mock-datatable')
    return [dt.dataset.sortField, dt.dataset.sortOrder]
  }

  // The legacy client's defaults: each grid by its name column, ascending
  it.each([
    ['STIGs', { aggType: 'stig', apiMetricsSummary: stigRows }, 'benchmarkId'],
    ['assets', { aggType: 'asset', apiMetricsSummary: assetRows }, 'assetName'],
    ['labels', { aggType: 'label', apiMetricsSummary: labelRows }, 'labelName'],
    ['collections', { aggType: 'collection', apiMetricsSummary: collectionRows }, 'collectionName'],
    ['a STIG\'s checklists (assets)', { aggType: 'unagg', parentAggType: 'stig', apiMetricsSummary: checklistRows }, 'assetName'],
    ['an asset\'s checklists (STIGs)', { aggType: 'unagg', parentAggType: 'asset', apiMetricsSummary: checklistRows }, 'benchmarkId'],
  ])('sorts %s by name until the user sorts', (_, props, field) => {
    renderWithProviders(MetricsSummaryGrid, { props })
    expect(sortOf()).toEqual([field, '1'])
  })

  it('sorts the Label column by label name, not the label chip objects', () => {
    const { container } = renderWithProviders(MetricsSummaryGrid, { props: { aggType: 'label', apiMetricsSummary: labelRows } })
    expect(container.querySelector('th[data-field="label"]').dataset.sortField).toBe('labelName')
  })
})

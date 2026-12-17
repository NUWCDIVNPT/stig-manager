import { screen } from '@testing-library/vue'
import { describe, expect, it, vi } from 'vitest'
import { h, nextTick, ref } from 'vue'
import { useGridSort } from '../../../shared/composables/useGridSort.js'
import { severitySortValue } from '../../../shared/lib/gridSorts.js'
import { renderWithProviders } from '../../../testUtils/utils.js'
import AssetChecklistGridTable from '../components/AssetChecklistGridTable.vue'

// The component reads route.query.ruleId (initial-load auto-scroll) at mount;
// an empty query makes that watcher a no-op under test.
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
}))

vi.mock('../../../shared/csv.js', () => ({ exportDataTableCsv: vi.fn() }))

const { exportDataTableCsv } = await import('../../../shared/csv.js')

// The mocked DataTable's scroller, 10 rows of 30px tall
const scroller = vi.hoisted(() => ({
  scrollTo: vi.fn(),
  $el: { scrollTop: 0, clientHeight: 300, querySelector: () => null },
}))

// Mock PrimeVue components to avoid JSDOM virtual scrolling issues
vi.mock('primevue/datatable', () => ({
  default: {
    name: 'DataTable',
    props: ['value', 'selection', 'filters', 'loading', 'sortField', 'sortOrder', 'pt'],
    methods: { getVirtualScrollerRef: () => scroller },
    template: `
      <div data-testid="mock-datatable" :data-sort-field="sortField?.name || sortField" :data-sort-order="sortOrder">
        <button data-testid="mock-sort" @click="$emit('update:sortField', 'ruleId'); $emit('update:sortOrder', -1)">Sort</button>
        <div v-for="(row, index) in value" :key="row.ruleId" data-testid="mock-row" v-bind="pt.bodyRow({ props: { rowData: row }, context: { index } })" />
        <slot></slot> <!-- Renders the Column components -->
        <slot name="header"></slot>
        <slot name="footer"></slot>
        <slot name="empty"></slot>
        <button data-testid="mock-row-click" @click="$emit('update:selection', value[0])">Select First Row</button>
      </div>
    `,
  },
}))

vi.mock('primevue/column', () => ({
  default: {
    name: 'Column',
    props: ['field', 'header'],
    template: '<div data-testid="mock-column" :data-field="field"></div>',
  },
}))

describe('assetChecklistGridTable', () => {
  const defaultProps = {
    gridData: [],
    isLoading: false,
    selectedRow: null,
    visibleFields: new Set(['groupId', 'ruleId', 'result', 'status', 'severity']),
    itemSize: 30,
  }

  function createWrapper(props = {}) {
    return renderWithProviders(AssetChecklistGridTable, {
      props: { ...defaultProps, totalCount: props.gridData?.length ?? 0, ...props },
    })
  }

  // Returns a ref to the component, for calling what it exposes
  function mountWithRef(props) {
    const table = ref()
    renderWithProviders({ setup: () => () => h(AssetChecklistGridTable, { ...defaultProps, ...props, ref: table }) })
    return table
  }

  describe('column Visibility', () => {
    it('renders only the columns specified in visibleFields', () => {
      const visibleFields = new Set(['ruleId', 'result'])
      createWrapper({ visibleFields })

      const columns = screen.getAllByTestId('mock-column')
      const fields = columns.map(c => c.getAttribute('data-field'))

      expect(fields).toContain('ruleId')
      expect(fields).toContain('result')

      // Ensure other columns are NOT rendered
      expect(fields).not.toContain('groupId')
      expect(fields).not.toContain('status')
    })

    it('adds the revision to the CSV with the STIG column only', () => {
      const fields = () => screen.getAllByTestId('mock-column').map(c => c.getAttribute('data-field'))
      const { unmount } = createWrapper({ visibleFields: new Set(['benchmarkId', 'ruleId']) })
      expect(fields()).toEqual(['benchmarkId', 'revisionStr', 'ruleId'])
      unmount()

      createWrapper({ visibleFields: new Set(['ruleId']) })
      expect(fields()).toEqual(['ruleId'])
    })
  })

  describe('read-only rows', () => {
    const gridData = [{ ruleId: 'SV-1', access: 'rw' }, { ruleId: 'SV-2', access: 'r' }]
    const opacities = () => screen.getAllByTestId('mock-row').map(row => row.style.opacity)

    it('dims the rows the user can only read', () => {
      createWrapper({ gridData, accessMode: 'rw' })
      expect(opacities()).toEqual(['', '0.7'])
    })

    it('dims nothing when every row is read only', () => {
      createWrapper({ gridData: [gridData[1]], accessMode: 'r' })
      expect(opacities()).toEqual([''])
    })
  })

  describe('line between STIGs', () => {
    const gridData = ['A', 'A', 'B', 'C'].map((benchmarkId, i) => ({ benchmarkId, ruleId: `SV-${i}` }))
    const visibleFields = new Set(['benchmarkId', 'ruleId'])
    const ends = () => screen.getAllByTestId('mock-row').map(row => row.classList.contains('row-stig-end'))

    it('marks the last row of each STIG but the bottom one, only while sorted by STIG', async () => {
      createWrapper({ gridData, visibleFields })
      expect(ends()).toEqual([false, true, true, false])

      screen.getByTestId('mock-sort').click()
      await nextTick()
      expect(ends()).toEqual([false, false, false, false])
    })
  })

  describe('stigInView', () => {
    // 20 rows of A, then 3 of B, which can't reach the top
    const gridData = Array.from({ length: 23 }, (_, i) => ({ benchmarkId: i < 20 ? 'A' : 'B', ruleId: `SV-${i}` }))
    const visibleFields = new Set(['benchmarkId', 'ruleId'])

    function inView(scrollTop, selectedRow = null) {
      scroller.$el.scrollTop = scrollTop
      return mountWithRef({ gridData, visibleFields, selectedRow })
    }

    it('is the top row\'s STIG once the selected row is scrolled off', () => {
      expect(inView(150, gridData[22]).value.stigInView()).toBe('A')
      expect(inView(600, gridData[0]).value.stigInView()).toBe('B')
    })

    it('is the selected row\'s STIG while that row shows', () => {
      expect(inView(390, gridData[20]).value.stigInView()).toBe('B')
    })

    it('is nothing when not sorted by STIG', async () => {
      const table = inView(0)
      screen.getByTestId('mock-sort').click()
      await nextTick()
      expect(table.value.stigInView()).toBe(null)
    })
  })

  describe('jumpToStig', () => {
    it('sorts by STIG if it isn\'t, and returns the STIG\'s first row', async () => {
      const gridData = ['A', 'B', 'B'].map((benchmarkId, i) => ({ benchmarkId, ruleId: `SV-${i}` }))
      const table = mountWithRef({ gridData, visibleFields: new Set(['benchmarkId', 'ruleId']) })
      screen.getByTestId('mock-sort').click()
      await nextTick()
      expect(screen.getByTestId('mock-datatable').getAttribute('data-sort-field')).toBe('ruleId')

      expect(await table.value.jumpToStig('B')).toEqual(expect.objectContaining({ ruleId: 'SV-1' }))
      expect(scroller.scrollTo).toHaveBeenLastCalledWith({ top: 30, behavior: 'auto' })
      expect(screen.getByTestId('mock-datatable').getAttribute('data-sort-field')).toBe('benchmarkId')
      expect(screen.getByTestId('mock-datatable').getAttribute('data-sort-order')).toBe('1')
      expect(await table.value.jumpToStig('C')).toBe(null)
    })
  })

  describe('empty State', () => {
    it('renders empty state message when gridData is empty', () => {
      createWrapper({ gridData: [] })
      expect(screen.getByText('No checklist items found.')).toBeInTheDocument()
    })
  })

  describe('footer Statistics & Metrics', () => {
    it('calculates aggregate counts correctly for badges', () => {
      const gridData = [
        { ruleId: 'V-1', result: 'fail', status: 'submitted' },
        { ruleId: 'V-2', result: 'fail', status: 'submitted' },
        { ruleId: 'V-3', result: 'pass', status: 'accepted' },
        { ruleId: 'V-4', result: 'notapplicable', status: 'saved' },
        { ruleId: 'V-5', result: 'informational', status: 'saved' },
      ]

      createWrapper({ gridData })

      const footer = document.querySelector('.status-footer')
      const getBadgeCountByTitle = (title) => {
        const badge = footer.querySelector(`[title="${title}"]`)
        return badge?.querySelector('.status-count')?.textContent
      }

      expect(getBadgeCountByTitle('Open/Fail')).toBe('2')
      expect(getBadgeCountByTitle('Not A Finding/Pass')).toBe('1')
      expect(getBadgeCountByTitle('Not Applicable')).toBe('1')
      expect(getBadgeCountByTitle('Not Reviewed or has a non-compliance result such as informational.')).toBe('1')

      expect(getBadgeCountByTitle('Submitted')).toBe('2')
      expect(getBadgeCountByTitle('Accepted')).toBe('1')
      expect(getBadgeCountByTitle('Rejected')).toBe('0')
    })
  })

  describe('interactions & Emits', () => {
    it('emits update:selectedRow when a row is clicked via datatable selection update', async () => {
      const gridData = [{ ruleId: 'V-1' }, { ruleId: 'V-2' }]
      const { emitted } = createWrapper({ gridData })

      const rowClicker = screen.getByTestId('mock-row-click')
      rowClicker.click()

      expect(emitted()['update:selectedRow']).toBeTruthy()
      expect(emitted()['update:selectedRow'][0][0]).toEqual(expect.objectContaining({ ruleId: 'V-1' }))
    })

    it('emits refresh when footer refresh action is triggered', async () => {
      const { emitted } = createWrapper()

      // The refresh button doesn't have a label or aria-label in the template, so we find it by icon
      const refreshBtn = document.querySelector('.pi-refresh').closest('button')
      refreshBtn.click()

      expect(emitted().refresh).toBeTruthy()
    })

    it('exports the DataTable through the shared CSV serializer and does not emit refresh', async () => {
      const { emitted } = createWrapper()
      // The DataTable template ref reaches StatusFooter's dt prop on the tick after mount.
      await nextTick()

      const exportBtn = document.querySelector('.pi-download').closest('button')
      exportBtn.click()

      expect(exportDataTableCsv).toHaveBeenCalledOnce()
      expect(exportDataTableCsv.mock.calls[0][0]).toBeTruthy()
      expect(emitted().refresh).toBeFalsy()
    })
  })

  describe('filtered rows', () => {
    it('counts the filtered rows against the unfiltered total', () => {
      createWrapper({ gridData: [{ ruleId: 'V-1' }], totalCount: 3, isFiltered: true })
      expect(document.querySelector('.status-footer').textContent).toMatch(/1\D+3/)
    })

    it('says so when search and filters hide every row', () => {
      createWrapper({ gridData: [], totalCount: 3, isFiltered: true })
      expect(screen.getByText('No rules match the current search and filters.')).toBeTruthy()
    })
  })

  describe('remembered sort', () => {
    const sortOf = () => {
      const dt = screen.getByTestId('mock-datatable')
      return [dt.getAttribute('data-sort-field'), dt.getAttribute('data-sort-order')]
    }

    it('sorts by Group, or Rule while Group is hidden, until the user sorts', () => {
      const { unmount } = createWrapper({ stateKey: 'review' })
      expect(sortOf()).toEqual(['groupId', '1'])
      unmount()

      createWrapper({ stateKey: 'review', visibleFields: new Set(['ruleId', 'result']) })
      expect(sortOf()).toEqual(['ruleId', '1'])
    })

    it('sorts All STIGs by STIG, showing the STIG column', () => {
      createWrapper({ stateKey: 'review-all', visibleFields: new Set(['benchmarkId', 'groupId', 'ruleId']) })
      expect(sortOf()).toEqual(['benchmarkId', '1'])
      expect(screen.getAllByTestId('mock-column').map(c => c.getAttribute('data-field'))).toContain('benchmarkId')
    })

    it('restores a remembered CAT sort', () => {
      const s = useGridSort('review')
      s.sortField.value = severitySortValue
      s.sortOrder.value = -1
      createWrapper({ stateKey: 'review' })
      expect(sortOf()).toEqual(['severitySortValue', '-1'])
    })

    it('keeps a header sort for the next mount with the same key', async () => {
      const { unmount } = createWrapper({ stateKey: 'review' })
      screen.getByTestId('mock-sort').click()
      await nextTick()
      expect(sortOf()).toEqual(['ruleId', '-1'])
      unmount()

      createWrapper({ stateKey: 'review' })
      expect(sortOf()).toEqual(['ruleId', '-1'])
    })
  })
})

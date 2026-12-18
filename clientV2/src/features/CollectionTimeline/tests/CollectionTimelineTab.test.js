import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import CollectionTimelineTab from '../components/CollectionTimelineTab.vue'
import { useSnapshotIndex } from '../composables/useSnapshotIndex.js'
import { useSnapshotSeries } from '../composables/useSnapshotSeries.js'

vi.mock('../composables/useSnapshotIndex.js', () => ({
  useSnapshotIndex: vi.fn(),
}))
vi.mock('../composables/useSnapshotSeries.js', () => ({
  useSnapshotSeries: vi.fn(),
}))
vi.mock('../composables/useAssetRoster.js', () => ({
  useAssetRoster: () => ({ assets: ref(null), isLoading: ref(false) }),
}))
vi.mock('../../../shared/stores/globalAppStore.js', () => ({
  useGlobalAppStore: () => ({ user: { collectionGrants: [] } }),
}))
vi.mock('vue-router', () => ({
  useRoute: () => ({ query: {} }),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}))

const stubs = [
  'TimelineToolbar',
  'TimelineCollectionView',
  'StigSeriesCharts',
  'TimelineStigAssetView',
  'Message',
  'Skeleton',
  'router-link',
]

function mountTab(overrides = {}) {
  useSnapshotIndex.mockReturnValue({
    index: ref(overrides.idx?.index ?? null),
    isLoading: ref(overrides.idx?.isLoading ?? false),
    error: ref(overrides.idx?.error ?? null),
    load: vi.fn(),
  })
  useSnapshotSeries.mockReturnValue({
    series: ref(overrides.series?.value ?? []),
    isLoading: ref(overrides.series?.isLoading ?? false),
    error: ref(overrides.series?.error ?? null),
    load: vi.fn(),
  })
  return mount(CollectionTimelineTab, {
    props: { collectionId: '21', ...overrides.props },
    global: { stubs: overrides.stubs ?? stubs },
  })
}

describe('collectionTimelineTab', () => {
  beforeEach(() => vi.clearAllMocks())

  it('renders loading skeletons while series is loading and index is populated', () => {
    const wrapper = mountTab({
      idx: { index: { snapshotCount: 10, earliestSnapshotAt: '2026-01-01', latestSnapshotAt: '2026-05-01', benchmarkIds: [], assets: [] } },
      series: { isLoading: true },
    })
    expect(wrapper.html()).toContain('skeleton-stub')
  })

  it('renders the no-snapshots-ever empty state when snapshotCount is 0', () => {
    const wrapper = mountTab({
      idx: { index: { snapshotCount: 0, earliestSnapshotAt: null, latestSnapshotAt: null, benchmarkIds: [], assets: [] } },
    })
    expect(wrapper.text()).toContain('No snapshots captured yet')
  })

  it('renders the no-snapshots-in-range empty state when index has data but series is empty', () => {
    const wrapper = mountTab({
      idx: { index: { snapshotCount: 90, earliestSnapshotAt: '2026-02-01T00:00:00Z', latestSnapshotAt: '2026-05-01T00:00:00Z', benchmarkIds: [], assets: [] } },
      series: { value: [] },
    })
    expect(wrapper.text()).toContain('No snapshots in this range')
    expect(wrapper.text()).toContain('Show last year')
  })

  it('surfaces an inline error message when series fetch fails', () => {
    const wrapper = mountTab({
      idx: { index: { snapshotCount: 5, earliestSnapshotAt: '2026-04-01', latestSnapshotAt: '2026-05-01', benchmarkIds: [], assets: [] } },
      series: { error: 'boom' },
    })
    expect(wrapper.html()).toContain('message-stub')
  })

  it('shows only the error after a failed series request, not the previous charts or an empty-range message', () => {
    const idx = { index: { snapshotCount: 5, earliestSnapshotAt: '2026-04-01', latestSnapshotAt: '2026-05-01', benchmarkIds: [], assets: [] } }
    const stale = mountTab({ idx, series: { value: [{ collectionId: '20' }], error: 'boom' } })
    expect(stale.html()).toContain('message-stub')
    expect(stale.html()).not.toContain('timeline-collection-view-stub')
    const empty = mountTab({ idx, series: { error: 'boom' } })
    expect(empty.text()).not.toContain('No snapshots in this range')
  })

  it('does not report another Collection\'s empty history when the index request fails', () => {
    const wrapper = mountTab({
      idx: { index: { snapshotCount: 0, earliestSnapshotAt: null, latestSnapshotAt: null, benchmarkIds: [], assets: [] }, error: 'boom' },
    })
    expect(wrapper.text()).not.toContain('No snapshots captured yet')
  })

  it('retries both requests, since either may be the one that failed', async () => {
    const wrapper = mountTab({
      idx: { error: 'boom' },
      stubs: { ...Object.fromEntries(stubs.map(s => [s, true])), Message: { template: '<div><slot /></div>' } },
    })
    const loadIndex = useSnapshotIndex.mock.results[0].value.load
    const loadSeries = useSnapshotSeries.mock.results[0].value.load
    loadIndex.mockClear()
    loadSeries.mockClear()
    await wrapper.find('.retry-btn').trigger('click')
    expect(loadIndex).toHaveBeenCalledTimes(1)
    expect(loadSeries).toHaveBeenCalledTimes(1)
  })

  it('disables Export CSV while the series is loading, when the rows on hand answer the previous request', () => {
    const exportButton = isLoading => mountTab({
      idx: { index: { snapshotCount: 5, earliestSnapshotAt: '2026-04-01', latestSnapshotAt: '2026-05-01', benchmarkIds: [], assets: [] } },
      series: { value: [{ collectionId: '21' }], isLoading },
      stubs: { ...Object.fromEntries(stubs.map(s => [s, true])), TimelineToolbar: { template: '<div><slot name="actions" /></div>' } },
    }).find('button.action-btn')
    expect(exportButton(true).element.disabled).toBe(true)
    expect(exportButton(false).element.disabled).toBe(false)
  })

  it('folds the Collection Label filter into the series request', () => {
    mountTab({ props: { selectedLabelNames: ['web', null] } })
    const request = useSnapshotSeries.mock.calls[0][1]
    expect(request.value.label).toEqual({ labelMatch: 'null', labelName: ['web'] })
  })

  it('names the Label filter in the empty-range message when one is active', () => {
    const wrapper = mountTab({
      idx: { index: { snapshotCount: 90, earliestSnapshotAt: '2026-02-01T00:00:00Z', latestSnapshotAt: '2026-05-01T00:00:00Z', benchmarkIds: [], assets: [] } },
      series: { value: [] },
      props: { selectedLabelNames: ['web'] },
    })
    expect(wrapper.text()).toContain('No snapshots in this range for the selected Labels')
  })
})

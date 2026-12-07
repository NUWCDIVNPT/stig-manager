import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import CollectionTimelineTab from '../components/CollectionTimelineTab.vue'
import { useSnapshotSeries } from '../composables/useSnapshotSeries.js'
import { DAY_MS, DEFAULT_FILTERS, MAX_RANGE_DAYS } from '../lib/timelineFilters.js'

// The Timeline's filters live in the route query, one key each (useQuerySelection):
// non-default values only, read back from the URL, and settable by a link from
// another Collection tab while the Timeline is mounted but hidden.
const roster = ref(null)
vi.mock('../composables/useSnapshotIndex.js', () => ({
  useSnapshotIndex: () => ({ index: ref(null), isLoading: ref(false), error: ref(null), load: vi.fn() }),
}))
vi.mock('../composables/useAssetRoster.js', () => ({
  useAssetRoster: () => ({ assets: roster, isLoading: ref(false) }),
}))
vi.mock('../composables/useSnapshotSeries.js', () => ({
  useSnapshotSeries: vi.fn(() => ({ series: ref([]), isLoading: ref(false), error: ref(null), load: vi.fn() })),
}))
vi.mock('../../../shared/stores/globalAppStore.js', () => ({
  useGlobalAppStore: () => ({ user: { collectionGrants: [] } }),
}))
const stubs = ['TimelineToolbar', 'TimelineCollectionView', 'StigSeriesCharts', 'TimelineStigAssetView', 'ExportSeriesCsvButton', 'Message', 'Skeleton']

const Empty = { template: '<div />' }
let router

async function mountTab(query = {}) {
  await router.push({ name: 'collection-timeline', params: { collectionId: '21' }, query })
  await router.isReady()
  return mount(CollectionTimelineTab, { props: { collectionId: '21' }, global: { stubs, plugins: [router] } })
}

// The filters the fetcher was handed (the Tab's own state, as the API sees it).
const apiFilters = () => useSnapshotSeries.mock.calls.at(-1)[1].value
const toolbar = w => w.findComponent({ name: 'TimelineToolbar' })
const toolbarFilters = w => toolbar(w).props('filters')
const query = () => router.currentRoute.value.query

async function setFilters(wrapper, partial) {
  toolbar(wrapper).vm.$emit('update:filters', { ...toolbarFilters(wrapper), ...partial })
  await flushPromises()
}

describe('collectionTimelineTab URL state', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    roster.value = null
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/collection/:collectionId/stigs', name: 'collection-stigs', component: Empty },
        { path: '/collection/:collectionId/timeline', name: 'collection-timeline', component: Empty },
      ],
    })
  })

  it('reads dimension, range, resolution, Asset and STIG from the URL', async () => {
    const wrapper = await mountTab({ dimension: 'stigAsset', range: '7d', resolution: 'weekly', asset: '42', stig: 'RHEL_9' })
    expect(toolbarFilters(wrapper)).toMatchObject({ dimension: 'stigAsset', range: '7d', resolution: 'weekly', assetId: '42', focus: 'RHEL_9' })
  })

  it('starts from the defaults with an empty query', async () => {
    const wrapper = await mountTab()
    expect(toolbarFilters(wrapper)).toEqual({ ...DEFAULT_FILTERS })
  })

  it('falls back to the default dimension for an unknown one', async () => {
    const wrapper = await mountTab({ dimension: 'label' })
    expect(toolbarFilters(wrapper).dimension).toBe(DEFAULT_FILTERS.dimension)
  })

  it('clamps a custom window over MAX_RANGE_DAYS before it reaches the fetcher', async () => {
    const to = new Date('2026-06-15T00:00:00.000Z')
    const from = new Date(to.getTime() - 500 * DAY_MS)
    const wrapper = await mountTab({ range: 'custom', from: from.toISOString(), to: to.toISOString() })
    const f = toolbarFilters(wrapper)
    expect(f.customTo).toEqual(to)
    expect((f.customTo.getTime() - f.customFrom.getTime()) / DAY_MS).toBe(MAX_RANGE_DAYS)
    expect(apiFilters().customFrom).toBe(new Date(to.getTime() - MAX_RANGE_DAYS * DAY_MS).toISOString())
  })

  it('writes only non-default filters and keeps the Label filter keys it does not own', async () => {
    const wrapper = await mountTab({ labelName: ['web'], labelMatch: 'null' })

    await setFilters(wrapper, { dimension: 'stig', resolution: 'monthly', focus: 'RHEL_9' })
    expect(query()).toEqual({ labelName: ['web'], labelMatch: 'null', dimension: 'stig', resolution: 'monthly', stig: 'RHEL_9' })
    expect(toolbarFilters(wrapper)).toMatchObject({ dimension: 'stig', resolution: 'monthly', focus: 'RHEL_9' })

    // Back to defaults: the owned keys drop out, the Label keys stay.
    await setFilters(wrapper, { ...DEFAULT_FILTERS })
    expect(query()).toEqual({ labelName: ['web'], labelMatch: 'null' })
  })

  it('writes the custom window only while the range is custom', async () => {
    const wrapper = await mountTab()
    const customFrom = new Date('2026-05-01T00:00:00.000Z')
    const customTo = new Date('2026-06-01T00:00:00.000Z')

    await setFilters(wrapper, { range: 'custom', customFrom, customTo })
    expect(query()).toEqual({ range: 'custom', from: customFrom.toISOString(), to: customTo.toISOString() })
    expect(toolbarFilters(wrapper)).toMatchObject({ customFrom, customTo })

    await setFilters(wrapper, { range: '7d' })
    expect(query()).toEqual({ range: '7d' })
  })

  it('keeps the chosen Asset across a view change', async () => {
    const wrapper = await mountTab({ dimension: 'stigAsset', asset: '42' })
    await setFilters(wrapper, { dimension: 'stig' })
    expect(query()).toEqual({ dimension: 'stig', asset: '42' })
    expect(toolbarFilters(wrapper).assetId).toBe('42')
  })

  it('drops a chosen Asset that is not in the roster', async () => {
    const wrapper = await mountTab({ dimension: 'stigAsset', asset: '42' })
    roster.value = [{ assetId: '7' }]
    await flushPromises()
    expect(toolbarFilters(wrapper).assetId).toBeNull()
    expect(query()).toEqual({ dimension: 'stigAsset' })
  })

  describe('while hidden behind another tab', () => {
    const stigsTab = { name: 'collection-stigs', params: { collectionId: '21' } }
    const timelineTab = { name: 'collection-timeline', params: { collectionId: '21' } }

    it('ignores the other tab\'s query', async () => {
      const wrapper = await mountTab({ range: '7d' })
      await router.push({ ...stigsTab, query: { stig: 'RHEL_9' } })
      await flushPromises()
      expect(toolbarFilters(wrapper)).toMatchObject({ range: '7d', focus: null })
    })

    it('opens scoped to a STIG from a graph link, keeping the range it had', async () => {
      const wrapper = await mountTab({ range: '7d', dimension: 'stigAsset', asset: '42' })
      await router.push(stigsTab)
      await router.push({ ...timelineTab, query: { dimension: 'stig', stig: 'RHEL_9' } })
      await flushPromises()
      expect(toolbarFilters(wrapper)).toMatchObject({ dimension: 'stig', focus: 'RHEL_9', range: '7d', assetId: '42' })
      expect(query()).toEqual({ dimension: 'stig', stig: 'RHEL_9', range: '7d', asset: '42' })
    })

    it('opens scoped to an Asset from a graph link', async () => {
      const wrapper = await mountTab()
      await router.push(stigsTab)
      await router.push({ ...timelineTab, query: { dimension: 'stigAsset', asset: '7' } })
      await flushPromises()
      expect(toolbarFilters(wrapper)).toMatchObject({ dimension: 'stigAsset', assetId: '7' })
    })

    it('restores what it showed when reopened without a query', async () => {
      const wrapper = await mountTab({ dimension: 'stig', range: '7d' })
      await router.push(stigsTab)
      await router.push(timelineTab)
      await flushPromises()
      expect(toolbarFilters(wrapper)).toMatchObject({ dimension: 'stig', range: '7d' })
      expect(query()).toEqual({ dimension: 'stig', range: '7d' })
    })
  })

  it('drops the STIG focus from the URL once the user changes the panel selection', async () => {
    const wrapper = await mountTab({ dimension: 'stig', stig: 'RHEL_9', range: '7d' })
    const view = () => wrapper.findComponent({ name: 'StigSeriesCharts' })
    expect(view().props('focusKey')).toBe('RHEL_9')

    view().vm.$emit('clear-focus')
    await flushPromises()
    expect(view().props('focusKey')).toBe(null)
    expect(query()).toEqual({ dimension: 'stig', range: '7d' })
  })
})

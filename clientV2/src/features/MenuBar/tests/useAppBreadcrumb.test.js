import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { forgetViews, rememberView } from '../../../router/lastViews.js'
import { fetchAssetStigs } from '../../../shared/api/assetsApi.js'
import { fetchCollectionStig, fetchCollectionStigs } from '../../../shared/api/collectionsApi.js'
import { fetchStigRevisions } from '../../../shared/api/stigsApi.js'
import { useCurrentUser } from '../../../shared/composables/useCurrentUser.js'
import { TOOLTIPS } from '../../../shared/lib/tooltips.js'
import { useAppBreadcrumb } from '../composables/useAppBreadcrumb.js'

vi.mock('vue-router', () => ({
  useRoute: vi.fn(),
  useRouter: vi.fn(),
}))

vi.mock('../../../shared/composables/useCurrentUser.js', () => ({
  useCurrentUser: vi.fn(),
}))

vi.mock('../../../shared/api/assetsApi.js', () => ({
  fetchAsset: vi.fn().mockResolvedValue(null),
  fetchAssetStigs: vi.fn().mockResolvedValue([]),
}))

vi.mock('../../../shared/api/collectionsApi.js', () => ({
  fetchCollectionStig: vi.fn().mockResolvedValue(null),
  fetchCollectionStigs: vi.fn().mockResolvedValue([]),
}))

vi.mock('../../../shared/api/stigsApi.js', () => ({
  fetchStigRevisions: vi.fn().mockResolvedValue([]),
}))

// Collection Review of bench-1 with a label filter, unless overridden
function mockRoute(overrides = {}) {
  const route = reactive({
    name: 'collection-benchmark-review',
    params: { collectionId: 'coll-1', benchmarkId: 'bench-1', revisionStr: 'V1R1' },
    query: { labelName: 'label-a' },
    matched: [{ meta: { breadcrumbs: [{ dropdownType: 'stig' }] } }],
    ...overrides,
  })
  useRoute.mockReturnValue(route)
  return route
}

describe('useAppBreadcrumb', () => {
  let mockPush

  beforeEach(() => {
    vi.clearAllMocks()
    forgetViews()
    mockPush = vi.fn()
    // linkTo reads the current route and the target's meta; every review route shows the filter
    useRouter.mockReturnValue({
      push: mockPush,
      get currentRoute() { return { value: useRoute() } },
      resolve: to => ({ params: to.params ?? {}, meta: {} }),
    })
    useCurrentUser.mockReturnValue({ user: ref({ collectionGrants: [] }) })
    fetchAssetStigs.mockResolvedValue([])
    fetchCollectionStigs.mockResolvedValue([])
    fetchCollectionStig.mockResolvedValue(null)
    fetchStigRevisions.mockResolvedValue([])
    mockRoute()
  })

  it('carries the label filter when switching revision from Collection Review', () => {
    const { navigateToRevision } = useAppBreadcrumb()

    navigateToRevision('V2R1')

    expect(mockPush).toHaveBeenCalledWith({
      name: 'collection-benchmark-review',
      params: { collectionId: 'coll-1', benchmarkId: 'bench-1', revisionStr: 'V2R1' },
      query: { labelName: ['label-a'] },
    })
  })

  it('drops the label filter when switching collection', () => {
    mockRoute({ name: 'collection-stigs', params: { collectionId: 'coll-1' }, matched: [{ meta: { collectionView: true } }] })
    const { navigateToCollection } = useAppBreadcrumb()

    navigateToCollection('coll-2')

    expect(mockPush).toHaveBeenCalledWith({ name: 'collection-stigs', params: { collectionId: 'coll-2' } })
  })

  it('reopens a tab that asks for it as it was last left in the chosen collection', () => {
    const timeline = collectionId => ({ name: 'collection-timeline', params: { collectionId }, meta: { viewGroup: 'collection', reopenAsLeft: true } })
    rememberView({ ...timeline('coll-2'), query: { dimension: 'stig', range: '1y', labelName: 'label-b' } })
    mockRoute({ ...timeline('coll-1'), matched: [{ meta: { collectionView: true } }], query: { dimension: 'stigAsset', asset: '42' } })
    const { navigateToCollection } = useAppBreadcrumb()

    // What that collection was left with, minus its label filter; nothing from the one being left.
    navigateToCollection('coll-2')
    expect(mockPush).toHaveBeenLastCalledWith({
      name: 'collection-timeline',
      params: { collectionId: 'coll-2' },
      query: { dimension: 'stig', range: '1y' },
    })

    // A collection not visited yet opens on the tab's defaults.
    navigateToCollection('coll-3')
    expect(mockPush).toHaveBeenLastCalledWith({ name: 'collection-timeline', params: { collectionId: 'coll-3' } })
  })

  it('carries the label filter when switching STIG from Collection Review', () => {
    const { navigateToStig } = useAppBreadcrumb()

    navigateToStig('bench-2')

    expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({
      name: 'collection-benchmark-review',
      params: expect.objectContaining({ benchmarkId: 'bench-2' }),
      query: { labelName: ['label-a'] },
    }))
  })

  describe('on Asset Review', () => {
    const assetParams = { collectionId: 'coll-1', assetId: 'asset-1', benchmarkId: 'bench-1', revisionStr: 'V1R1' }

    it('carries the label filter when switching STIG', () => {
      mockRoute({ name: 'collection-asset-review', params: assetParams, query: { labelName: 'label-a', ruleId: 'SV-1' } })
      const { navigateToStig } = useAppBreadcrumb()

      navigateToStig('bench-2')

      // ruleId belongs to the old STIG, so only the filter rides along
      expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({
        name: 'collection-asset-review',
        params: expect.objectContaining({ assetId: 'asset-1', benchmarkId: 'bench-2' }),
        query: { labelName: ['label-a'] },
      }))
    })

    it('carries the label filter when switching revision', () => {
      mockRoute({ name: 'collection-asset-review', params: assetParams, query: { labelMatch: 'null', ruleId: 'SV-1' } })
      const { navigateToRevision } = useAppBreadcrumb()

      navigateToRevision('V2R1')

      expect(mockPush).toHaveBeenCalledWith({
        name: 'collection-asset-review',
        params: { ...assetParams, revisionStr: 'V2R1' },
        query: { labelMatch: 'null' },
      })
    })

    it('sends an empty query without a label filter', () => {
      mockRoute({ name: 'collection-asset-review', params: assetParams, query: {} })
      const { navigateToRevision } = useAppBreadcrumb()

      navigateToRevision('V2R1')

      expect(mockPush).toHaveBeenCalledWith(expect.objectContaining({ query: {} }))
    })

    it('starts the STIG picker with All STIGs', async () => {
      fetchAssetStigs.mockResolvedValue([{ benchmarkId: 'bench-1', revisionStr: 'V1R1' }, { benchmarkId: 'bench-2', revisionStr: 'V3R1' }])
      mockRoute({ name: 'collection-asset-review', params: assetParams, query: {} })
      const { stigPickerOptions, stigPickerValue } = useAppBreadcrumb()
      await flushPromises()

      expect(stigPickerOptions.value.map(o => o.label)).toEqual(['All STIGs', 'bench-1', 'bench-2'])
      expect(stigPickerValue.value).toBe('bench-1')
    })

    it('leaves All STIGs out when the asset has only one STIG', async () => {
      fetchAssetStigs.mockResolvedValue([{ benchmarkId: 'bench-1', revisionStr: 'V1R1' }])
      mockRoute({ name: 'collection-asset-review', params: assetParams, query: {} })
      const { stigPickerOptions } = useAppBreadcrumb()
      await flushPromises()

      expect(stigPickerOptions.value.map(o => o.label)).toEqual(['bench-1'])
    })

    it('opens All STIGs, dropping the STIG\'s rule', () => {
      mockRoute({ name: 'collection-asset-review', params: assetParams, query: { ruleId: 'SV-1' } })
      const { stigPickerOptions, navigateToStig } = useAppBreadcrumb()

      navigateToStig(stigPickerOptions.value[0].benchmarkId)

      expect(mockPush).toHaveBeenCalledWith({
        name: 'collection-asset-review-all',
        params: { collectionId: 'coll-1', assetId: 'asset-1' },
        query: {},
      })
    })

    describe('from All STIGs', () => {
      const allParams = { collectionId: 'coll-1', assetId: 'asset-1' }

      it('shows All STIGs as the picked STIG, even with only one STIG', async () => {
        fetchAssetStigs.mockResolvedValue([{ benchmarkId: 'bench-1', revisionStr: 'V1R1' }])
        mockRoute({ name: 'collection-asset-review-all', params: allParams, query: {} })
        const { stigPickerOptions, stigPickerValue } = useAppBreadcrumb()
        await flushPromises()

        expect(fetchAssetStigs).toHaveBeenCalledWith('asset-1')
        expect(stigPickerOptions.value.find(o => o.benchmarkId === stigPickerValue.value)?.label).toBe('All STIGs')
      })

      it('opens one STIG at its revision from the picker', async () => {
        fetchAssetStigs.mockResolvedValue([{ benchmarkId: 'bench-2', revisionStr: 'V3R1' }])
        mockRoute({ name: 'collection-asset-review-all', params: allParams, query: {} })
        const { navigateToStig } = useAppBreadcrumb()
        await flushPromises()

        navigateToStig('bench-2')

        expect(mockPush).toHaveBeenCalledWith({
          name: 'collection-asset-review',
          params: { ...allParams, benchmarkId: 'bench-2', revisionStr: 'V3R1' },
          query: {},
        })
      })
    })
  })

  it('has no All STIGs option on Collection Review', () => {
    const { stigPickerOptions } = useAppBreadcrumb()

    expect(stigPickerOptions.value.some(o => o.label === 'All STIGs')).toBe(false)
  })

  it('limits the Collection Review STIG list to the label filter', () => {
    useAppBreadcrumb()

    expect(fetchCollectionStigs).toHaveBeenCalledWith('coll-1', { labelName: ['label-a'] })
  })

  it('refetches the STIG list when the label filter changes', async () => {
    const route = mockRoute()
    useAppBreadcrumb()

    route.query = { labelMatch: 'null' }
    await nextTick()

    expect(fetchCollectionStigs).toHaveBeenCalledTimes(2)
    expect(fetchCollectionStigs).toHaveBeenLastCalledWith('coll-1', { labelMatch: 'null' })
  })

  it('clears the previous STIG\'s revisions when the STIG changes', async () => {
    fetchStigRevisions.mockResolvedValueOnce([{ revisionStr: 'V1R1' }])
    const route = mockRoute({ query: {} })
    const { stigRevisionOptions } = useAppBreadcrumb()
    await flushPromises()
    expect(stigRevisionOptions.value).toEqual([{ revisionStr: 'V1R1' }])

    fetchStigRevisions.mockRejectedValueOnce(new Error('fail'))
    route.params = { ...route.params, benchmarkId: 'bench-2' }
    await flushPromises()

    expect(stigRevisionOptions.value).toEqual([])
  })

  it('explains a missing STIG by the label filter when the Collection has it', async () => {
    fetchCollectionStig.mockResolvedValue({ benchmarkId: 'bench-1' })
    const { stigInvalidTooltip } = useAppBreadcrumb()
    await flushPromises()

    expect(fetchCollectionStig).toHaveBeenCalledWith('coll-1', 'bench-1')
    expect(stigInvalidTooltip.value).toBe(TOOLTIPS.collectionReview.stigNotInLabelFilter)
  })

  it('explains a missing STIG by Collection assignment when the Collection lacks it', async () => {
    fetchCollectionStig.mockResolvedValue(null)
    const { stigInvalidTooltip } = useAppBreadcrumb()
    await flushPromises()

    expect(fetchCollectionStig).toHaveBeenCalledWith('coll-1', 'bench-1')
    expect(stigInvalidTooltip.value).toBe(TOOLTIPS.breadcrumb.stigNotInCollection)
  })

  it('does not probe the Collection when the filtered list has the STIG', async () => {
    fetchCollectionStigs.mockResolvedValue([{ benchmarkId: 'bench-1' }])
    useAppBreadcrumb()
    await flushPromises()

    expect(fetchCollectionStig).not.toHaveBeenCalled()
  })

  it('reuses the probe result across label filter changes', async () => {
    const route = mockRoute()
    useAppBreadcrumb()
    await flushPromises()
    expect(fetchCollectionStig).toHaveBeenCalledTimes(1)

    route.query = { labelName: 'label-b' }
    await flushPromises()

    expect(fetchCollectionStigs).toHaveBeenCalledTimes(2)
    expect(fetchCollectionStig).toHaveBeenCalledTimes(1)
  })

  it('probes again when the STIG changes', async () => {
    const route = mockRoute()
    useAppBreadcrumb()
    await flushPromises()

    route.params = { ...route.params, benchmarkId: 'bench-2' }
    await flushPromises()

    expect(fetchCollectionStig).toHaveBeenCalledTimes(2)
    expect(fetchCollectionStig).toHaveBeenLastCalledWith('coll-1', 'bench-2')
  })

  it('treats STIG options as unavailable while loading and after a failed fetch', async () => {
    let reject
    fetchCollectionStigs.mockReturnValueOnce(new Promise((_, r) => {
      reject = r
    }))
    const { isStigOptionsUnavailable } = useAppBreadcrumb()

    expect(isStigOptionsUnavailable.value).toBe(true)
    reject(new Error('fail'))
    await flushPromises()

    expect(isStigOptionsUnavailable.value).toBe(true)
  })

  it('treats revision options as unavailable after a failed fetch', async () => {
    fetchStigRevisions.mockRejectedValueOnce(new Error('fail'))
    const { isRevisionOptionsUnavailable } = useAppBreadcrumb()
    await flushPromises()

    expect(isRevisionOptionsUnavailable.value).toBe(true)
  })

  it('explains a missing STIG by Collection assignment without a label filter', () => {
    mockRoute({ query: {} })
    const { stigInvalidTooltip } = useAppBreadcrumb()

    expect(stigInvalidTooltip.value).toBe(TOOLTIPS.breadcrumb.stigNotInCollection)
  })

  it('explains a missing STIG by Asset assignment on Asset Review', () => {
    mockRoute({
      name: 'collection-asset-review',
      params: { collectionId: 'coll-1', assetId: 'asset-1', benchmarkId: 'bench-1', revisionStr: 'V1R1' },
      query: {},
    })
    const { stigInvalidTooltip } = useAppBreadcrumb()

    expect(stigInvalidTooltip.value).toBe(TOOLTIPS.breadcrumb.stigNotOnAsset)
  })
})

describe('isRevisionPinned', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    useRouter.mockReturnValue({ push: vi.fn() })
    useCurrentUser.mockReturnValue({ user: ref({ collectionGrants: [] }) })
    mockRoute()
  })

  it('is true only for a revision option listing the route Collection', () => {
    const { isRevisionPinned } = useAppBreadcrumb()
    expect(isRevisionPinned({ revisionStr: 'V1R1', collectionIds: ['coll-1'] })).toBe(true)
    expect(isRevisionPinned({ revisionStr: 'V1R2', collectionIds: ['coll-2'] })).toBe(false)
    expect(isRevisionPinned({ revisionStr: 'V1R3' })).toBe(false)
  })
})

import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { fetchCollectionAssetSummary } from '../../../shared/api/collectionsApi.js'
import { useAssetRoster } from '../composables/useAssetRoster.js'

vi.mock('../../../shared/api/collectionsApi.js', () => ({
  fetchCollectionAssetSummary: vi.fn(),
}))

const summary = [
  { assetId: '42', name: 'host-01', labels: [{ labelId: 'l1', name: 'web', color: '4f46e5' }], benchmarkIds: ['RHEL_9', 'VPN_SRG'], metrics: {} },
  { assetId: '43', name: 'host-02', labels: [], benchmarkIds: [], metrics: {} },
]

describe('useAssetRoster', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    fetchCollectionAssetSummary.mockResolvedValue(summary)
  })

  it('does not fetch until enabled, and is null until loaded', async () => {
    const enabled = ref(false)
    const { assets } = useAssetRoster('21', ref({}), enabled)
    await flushPromises()
    expect(fetchCollectionAssetSummary).not.toHaveBeenCalled()
    expect(assets.value).toBeNull()

    enabled.value = true
    await flushPromises()
    expect(fetchCollectionAssetSummary).toHaveBeenCalledWith('21', {})
  })

  it('maps the summary rows to picker rows', async () => {
    const { assets } = useAssetRoster('21', ref({}), true)
    await flushPromises()
    expect(assets.value).toEqual([
      { assetId: '42', name: 'host-01', labels: summary[0].labels, benchmarkIds: ['RHEL_9', 'VPN_SRG'], stigCount: 2 },
      { assetId: '43', name: 'host-02', labels: [], benchmarkIds: [], stigCount: 0 },
    ])
  })

  it('does not refetch when re-enabled with the same Collection and Label filter', async () => {
    const enabled = ref(true)
    useAssetRoster('21', ref({}), enabled)
    await flushPromises()
    enabled.value = false
    await flushPromises()
    enabled.value = true
    await flushPromises()
    expect(fetchCollectionAssetSummary).toHaveBeenCalledTimes(1)
  })

  it('is not loaded again as soon as the Collection changes, until that roster arrives', async () => {
    const collectionId = ref('21')
    const { assets } = useAssetRoster(() => collectionId.value, ref({}), true)
    await flushPromises()
    expect(assets.value).toHaveLength(2)

    collectionId.value = '22'
    expect(assets.value).toBeNull()
    await flushPromises()
    expect(fetchCollectionAssetSummary).toHaveBeenLastCalledWith('22', {})
    expect(assets.value).toHaveLength(2)
  })

  it('refetches with the Label filter params when they change', async () => {
    const labelParams = ref({})
    useAssetRoster('21', labelParams, true)
    await flushPromises()
    labelParams.value = { labelName: ['web'] }
    await flushPromises()
    expect(fetchCollectionAssetSummary).toHaveBeenLastCalledWith('21', { labelName: ['web'] })
  })

  it('is not loaded again as soon as the Label filter changes, until that roster arrives', async () => {
    const labelParams = ref({ labelName: ['web'] })
    const { assets } = useAssetRoster('21', labelParams, true)
    await flushPromises()
    expect(assets.value).toHaveLength(2)

    labelParams.value = {}
    expect(assets.value).toBeNull()
    await flushPromises()
    expect(assets.value).toHaveLength(2)
  })

  it('stays not loaded for a Label filter changed while disabled', async () => {
    const enabled = ref(true)
    const labelParams = ref({})
    const { assets } = useAssetRoster('21', labelParams, enabled)
    await flushPromises()
    enabled.value = false
    labelParams.value = { labelName: ['web'] }
    await flushPromises()
    expect(assets.value).toBeNull()
  })

  it('picks up a Label filter change made while disabled once enabled again', async () => {
    const enabled = ref(true)
    const labelParams = ref({})
    useAssetRoster('21', labelParams, enabled)
    await flushPromises()
    enabled.value = false
    labelParams.value = { labelMatch: 'null' }
    await flushPromises()
    expect(fetchCollectionAssetSummary).toHaveBeenCalledTimes(1)
    enabled.value = true
    await flushPromises()
    expect(fetchCollectionAssetSummary).toHaveBeenLastCalledWith('21', { labelMatch: 'null' })
  })
})

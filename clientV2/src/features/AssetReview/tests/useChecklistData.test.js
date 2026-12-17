import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { useGlobalError } from '../../../shared/composables/useGlobalError.js'
import { fetchAssetChecklists, fetchChecklist } from '../api/assetReviewApi.js'
import { useChecklistData } from '../composables/useChecklistData.js'

vi.mock('../api/assetReviewApi.js', () => ({
  fetchAssetChecklists: vi.fn(),
  fetchChecklist: vi.fn(),
}))

// Without a STIG it loads All STIGs
function setup({ benchmarkId, revisionStr } = {}) {
  return useChecklistData({ assetId: ref('1'), benchmarkId: ref(benchmarkId), revisionStr: ref(revisionStr) })
}

describe('useChecklistData', () => {
  it('gives single-STIG rows the route\'s STIG and keys them by STIG and rule', async () => {
    fetchChecklist.mockResolvedValue({ access: 'rw', checklist: [{ ruleId: 'SV-1' }] })
    const { gridData, ruleLookupMap, accessMode, loadChecklist } = setup({ benchmarkId: 'STIG_A', revisionStr: 'V1R1' })
    await loadChecklist()

    expect(gridData.value).toEqual([{ ruleId: 'SV-1', benchmarkId: 'STIG_A' }])
    expect(ruleLookupMap.value.get('STIG_A:SV-1')).toBe(gridData.value[0])
    expect(accessMode.value).toBe('rw')
  })

  it('loads All STIGs without a STIG, writable if any row is', async () => {
    fetchAssetChecklists.mockResolvedValue([
      { benchmarkId: 'STIG_A', ruleId: 'SV-1', access: 'r' },
      { benchmarkId: 'STIG_B', ruleId: 'SV-1', access: 'rw' },
    ])
    const { ruleLookupMap, accessMode, loadChecklist } = setup()
    await loadChecklist()

    expect(fetchAssetChecklists).toHaveBeenCalledWith('1', ['comment', 'detail'], { signal: expect.any(AbortSignal) })
    expect([...ruleLookupMap.value.keys()]).toEqual(['STIG_A:SV-1', 'STIG_B:SV-1'])
    expect(accessMode.value).toBe('rw')
  })

  describe('when the view changes before the first load finishes', () => {
    const allStigsRows = [{ benchmarkId: 'STIG_B', ruleId: 'SV-2', access: 'rw' }]

    it('keeps the single STIG\'s access when All STIGs arrives late', async () => {
      let resolveAllStigs
      fetchAssetChecklists.mockReturnValue(new Promise((resolve) => {
        resolveAllStigs = resolve
      }))
      fetchChecklist.mockResolvedValue({ access: 'r', checklist: [{ ruleId: 'SV-1' }] })
      const benchmarkId = ref()
      const { gridData, accessMode, loadChecklist } = useChecklistData({ assetId: ref('1'), benchmarkId, revisionStr: ref('V1R1') })

      const lateLoad = loadChecklist()
      benchmarkId.value = 'STIG_A'
      await loadChecklist()
      resolveAllStigs(allStigsRows)
      await lateLoad

      expect(gridData.value.map(r => r.ruleId)).toEqual(['SV-1'])
      expect(accessMode.value).toBe('r')
    })

    it('keeps All STIGs\' access when the single STIG arrives late', async () => {
      let resolveStig
      fetchChecklist.mockReturnValue(new Promise((resolve) => {
        resolveStig = resolve
      }))
      fetchAssetChecklists.mockResolvedValue(allStigsRows)
      const benchmarkId = ref('STIG_A')
      const { gridData, accessMode, loadChecklist } = useChecklistData({ assetId: ref('1'), benchmarkId, revisionStr: ref('V1R1') })

      const lateLoad = loadChecklist()
      benchmarkId.value = undefined
      await loadChecklist()
      resolveStig({ access: 'r', checklist: [{ ruleId: 'SV-1' }] })
      await lateLoad

      expect(gridData.value.map(r => r.ruleId)).toEqual(['SV-2'])
      expect(accessMode.value).toBe('rw')
    })
  })

  it('reports a failed load in the global error modal', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    fetchAssetChecklists.mockRejectedValue(new Error('Bad request'))
    const { checklistError, loadChecklist } = setup()
    await loadChecklist()

    expect(useGlobalError().error.value.message).toBe('Bad request')
    expect(checklistError.value.message).toBe('Bad request')
  })

  it('hands a failed load to onError instead of the modal when given one', async () => {
    useGlobalError().clearError()
    const err = new Error('Forbidden')
    fetchAssetChecklists.mockRejectedValue(err)
    const onError = vi.fn()
    const { checklistError, loadChecklist } = useChecklistData({ assetId: ref('1'), benchmarkId: ref(), revisionStr: ref(), onError })
    await loadChecklist()

    expect(onError).toHaveBeenCalledWith(err)
    expect(useGlobalError().error.value).toBeNull()
    expect(checklistError.value.message).toBe('Forbidden')
  })

  it('shows a saved review on every row of its rule, keeping each row\'s STIG and access', async () => {
    fetchAssetChecklists.mockResolvedValue([
      { benchmarkId: 'STIG_A', ruleId: 'SV-1', access: 'rw', result: null },
      { benchmarkId: 'STIG_B', ruleId: 'SV-1', access: 'r', result: null },
      { benchmarkId: 'STIG_B', ruleId: 'SV-2', access: 'r', result: null },
    ])
    const { gridData, loadChecklist, upsertReview } = setup()
    await loadChecklist()

    upsertReview({ ruleId: 'SV-1', result: 'fail', access: 'r' })

    expect(gridData.value).toEqual([
      { benchmarkId: 'STIG_A', ruleId: 'SV-1', access: 'rw', result: 'fail' },
      { benchmarkId: 'STIG_B', ruleId: 'SV-1', access: 'r', result: 'fail' },
      { benchmarkId: 'STIG_B', ruleId: 'SV-2', access: 'r', result: null },
    ])
  })

  it('drops a review that arrives after the view moved to another asset', async () => {
    fetchAssetChecklists.mockResolvedValue([{ benchmarkId: 'STIG_A', ruleId: 'SV-1', access: 'rw', result: null }])
    const assetId = ref('1')
    const { gridData, loadChecklist, upsertReview } = useChecklistData({ assetId, benchmarkId: ref(), revisionStr: ref() })
    await loadChecklist()
    assetId.value = '2'
    await loadChecklist()

    upsertReview({ assetId: '1', ruleId: 'SV-1', result: 'fail' })
    expect(gridData.value[0].result).toBeNull()

    upsertReview({ assetId: '2', ruleId: 'SV-1', result: 'fail' })
    expect(gridData.value[0].result).toBe('fail')
  })

  it('shows a saved review on the rows of other rules that share it, keeping each row\'s rule', async () => {
    fetchAssetChecklists.mockResolvedValue([
      { benchmarkId: 'STIG_A', ruleId: 'SV-1r1', access: 'rw', result: null },
      { benchmarkId: 'STIG_B', ruleId: 'SV-1r2', access: 'r', result: null },
      { benchmarkId: 'STIG_B', ruleId: 'SV-2', access: 'r', result: null },
    ])
    const { gridData, ruleLookupMap, loadChecklist, upsertReview } = setup()
    await loadChecklist()

    upsertReview({ ruleId: 'SV-1r1', ruleIds: ['SV-1r1', 'SV-1r2'], result: 'fail', access: 'r' })

    expect(gridData.value.map(r => [r.ruleId, r.access, r.result])).toEqual([
      ['SV-1r1', 'rw', 'fail'],
      ['SV-1r2', 'r', 'fail'],
      ['SV-2', 'r', null],
    ])
    expect(ruleLookupMap.value.get('STIG_B:SV-1r2').result).toBe('fail')
  })
})

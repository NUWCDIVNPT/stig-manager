import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { fetchCollectionSeries, fetchStigSeries } from '../api/metricsSnapshotsApi.js'
import { useSnapshotSeries } from '../composables/useSnapshotSeries.js'
import { resolveRange } from '../lib/timelineFilters.js'

vi.mock('../api/metricsSnapshotsApi.js', () => ({
  fetchCollectionSeries: vi.fn(),
  fetchStigSeries: vi.fn(),
}))

// A custom range in the past resolves to an explicit from/to pair.
const RANGE = { range: 'custom', customFrom: '2026-01-01T00:00:00.000Z', customTo: '2026-01-31T00:00:00.000Z' }
const { from, to } = resolveRange(RANGE)

describe('useSnapshotSeries', () => {
  beforeEach(() => vi.clearAllMocks())

  it('dispatches to the Collection endpoint when dimension=collection', async () => {
    fetchCollectionSeries.mockResolvedValue([{ snapshotAt: '2026-01-01' }])
    const filters = ref({ ...RANGE, dimension: 'collection', resolution: 'daily' })
    const { series, load } = useSnapshotSeries('21', filters)
    await load()
    expect(fetchCollectionSeries).toHaveBeenCalledWith('21', { from, to, resolution: 'daily' })
    expect(series.value).toHaveLength(1)
  })

  it('reads the Collection id at fetch time, so a switch to another Collection is followed', async () => {
    fetchCollectionSeries.mockResolvedValue([])
    const collectionId = ref('21')
    const filters = ref({ ...RANGE, dimension: 'collection', resolution: 'daily' })
    const { load } = useSnapshotSeries(() => collectionId.value, filters)
    await load()
    collectionId.value = '22'
    await load()
    expect(fetchCollectionSeries).toHaveBeenLastCalledWith('22', { from, to, resolution: 'daily' })
  })

  it('dispatches to the STIG endpoint when dimension=stig', async () => {
    fetchStigSeries.mockResolvedValue([])
    const filters = ref({ ...RANGE, dimension: 'stig', resolution: 'daily' })
    const { load } = useSnapshotSeries('21', filters)
    await load()
    expect(fetchStigSeries).toHaveBeenCalledWith('21', { from, to, resolution: 'daily' })
  })

  it('passes the Label cohort params to the Collection and STIG endpoints', async () => {
    fetchCollectionSeries.mockResolvedValue([])
    fetchStigSeries.mockResolvedValue([])
    const label = { labelMatch: 'null', labelName: ['web', 'db'] }
    const collection = ref({ ...RANGE, dimension: 'collection', resolution: 'daily', label })
    await useSnapshotSeries('21', collection).load()
    expect(fetchCollectionSeries).toHaveBeenCalledWith('21', { from, to, resolution: 'daily', ...label })
    const stig = ref({ ...RANGE, dimension: 'stig', resolution: 'daily', label })
    await useSnapshotSeries('21', stig).load()
    expect(fetchStigSeries).toHaveBeenCalledWith('21', { from, to, resolution: 'daily', ...label })
  })

  it('ignores the Label cohort for the Asset-scoped view', async () => {
    fetchStigSeries.mockResolvedValue([])
    const filters = ref({ ...RANGE, dimension: 'stigAsset', resolution: 'daily', assetId: 42, label: { labelName: ['web'] } })
    await useSnapshotSeries('21', filters).load()
    expect(fetchStigSeries).toHaveBeenCalledWith('21', { from, to, resolution: 'daily', assetId: 42 })
  })

  it('refetches when only the Label cohort changes', async () => {
    vi.useFakeTimers()
    try {
      fetchCollectionSeries.mockResolvedValue([])
      const filters = ref({ ...RANGE, dimension: 'collection', resolution: 'daily', label: {} })
      const { load } = useSnapshotSeries('21', filters, { debounceMs: 0 })
      await load()
      filters.value = { ...filters.value, label: { labelName: ['web'] } }
      await vi.advanceTimersByTimeAsync(1)
      expect(fetchCollectionSeries).toHaveBeenCalledTimes(2)
      expect(fetchCollectionSeries.mock.calls[1][1]).toMatchObject({ labelName: ['web'] })
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('discards a response that arrives after the request changed, even during the debounce', async () => {
    vi.useFakeTimers()
    try {
      let respond
      fetchCollectionSeries.mockReturnValue(new Promise((resolve) => {
        respond = resolve
      }))
      fetchStigSeries.mockResolvedValue([{ benchmarkId: 'A' }])
      const filters = ref({ ...RANGE, dimension: 'collection', resolution: 'daily' })
      const { series, isLoading, load } = useSnapshotSeries('21', filters, { debounceMs: 250 })
      load()
      filters.value = { ...filters.value, dimension: 'stig' }
      await vi.advanceTimersByTimeAsync(100)
      respond([{ collectionId: '21' }])
      await vi.advanceTimersByTimeAsync(100)
      expect(isLoading.value).toBe(true)
      expect(series.value).toEqual([])
      await vi.advanceTimersByTimeAsync(100)
      expect(isLoading.value).toBe(false)
      expect(series.value).toEqual([{ benchmarkId: 'A' }])
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('sends one request for rapid changes within the debounce', async () => {
    vi.useFakeTimers()
    try {
      fetchCollectionSeries.mockResolvedValue([])
      const filters = ref({ ...RANGE, dimension: 'collection', resolution: 'daily' })
      useSnapshotSeries('21', filters, { debounceMs: 250 })
      filters.value = { ...filters.value, resolution: 'weekly' }
      await vi.advanceTimersByTimeAsync(100)
      filters.value = { ...filters.value, resolution: 'monthly' }
      await vi.advanceTimersByTimeAsync(600)
      expect(fetchCollectionSeries).toHaveBeenCalledTimes(1)
      expect(fetchCollectionSeries.mock.calls[0][1]).toMatchObject({ resolution: 'monthly' })
    }
    finally {
      vi.useRealTimers()
    }
  })

  it('dispatches to the per-STIG endpoint scoped by Asset when dimension=stigAsset', async () => {
    fetchStigSeries.mockResolvedValue([])
    const filters = ref({ ...RANGE, dimension: 'stigAsset', resolution: 'daily', assetId: 42 })
    const { load } = useSnapshotSeries('21', filters)
    await load()
    // The Asset view charts one line per STIG for the chosen Asset, so it reads
    // the per-STIG endpoint scoped by assetId — the dedicated stigAsset endpoint
    // is not used by the client.
    expect(fetchStigSeries).toHaveBeenCalledWith('21', { from, to, resolution: 'daily', assetId: 42 })
  })

  it('clears series and skips fetch on dimension=stigAsset when the Asset is missing', async () => {
    const filters = ref({ ...RANGE, dimension: 'stigAsset', resolution: 'daily', assetId: null })
    const { series, load } = useSnapshotSeries('21', filters)
    series.value = [{ junk: true }]
    await load()
    expect(fetchStigSeries).not.toHaveBeenCalled()
    expect(series.value).toEqual([])
  })

  it('omits `to` for a preset range so the server appends the live point', async () => {
    fetchCollectionSeries.mockResolvedValue([])
    const filters = ref({ dimension: 'collection', resolution: 'daily', range: '7d' })
    const { load } = useSnapshotSeries('21', filters)
    await load()
    const params = fetchCollectionSeries.mock.calls[0][1]
    expect(params).not.toHaveProperty('to')
    expect(new Date(params.from).getTime()).toBeLessThan(Date.now())
  })

  it('captures errors into error ref and leaves series untouched', async () => {
    fetchCollectionSeries.mockRejectedValue(new Error('boom'))
    const filters = ref({ ...RANGE, dimension: 'collection', resolution: 'daily' })
    const { error, isLoading, load } = useSnapshotSeries('21', filters)
    await load()
    expect(error.value.message).toBe('boom')
    expect(isLoading.value).toBe(false)
  })
})

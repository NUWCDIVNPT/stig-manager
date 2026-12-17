import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { fetchSnapshotIndex } from '../api/metricsSnapshotsApi.js'
import { useSnapshotIndex } from '../composables/useSnapshotIndex.js'

vi.mock('../api/metricsSnapshotsApi.js', () => ({
  fetchSnapshotIndex: vi.fn(),
}))

describe('useSnapshotIndex', () => {
  beforeEach(() => vi.clearAllMocks())

  it('reads the Collection id at load time, so a switch to another Collection is followed', async () => {
    fetchSnapshotIndex.mockResolvedValue({ snapshotCount: 0 })
    const collectionId = ref('21')
    const { load } = useSnapshotIndex(() => collectionId.value)
    await load()
    collectionId.value = '22'
    await load()
    expect(fetchSnapshotIndex).toHaveBeenLastCalledWith('22')
  })

  it('loads the index payload into the reactive state', async () => {
    fetchSnapshotIndex.mockResolvedValue({
      earliestSnapshotAt: '2026-02-01T05:00:00Z',
      latestSnapshotAt: '2026-05-01T05:00:00Z',
      snapshotCount: 90,
    })

    const { index, isLoading, error, load } = useSnapshotIndex('21')
    expect(index.value).toBe(null)
    expect(isLoading.value).toBe(false)

    const p = load()
    expect(isLoading.value).toBe(true)
    await p

    expect(fetchSnapshotIndex).toHaveBeenCalledWith('21')
    expect(index.value.snapshotCount).toBe(90)
    expect(isLoading.value).toBe(false)
    expect(error.value).toBe(null)
  })

  it('captures fetch errors into the error ref', async () => {
    fetchSnapshotIndex.mockRejectedValue(new Error('boom'))
    const { error, load, isLoading } = useSnapshotIndex('21')
    await load()
    expect(error.value.message).toBe('boom')
    expect(isLoading.value).toBe(false)
  })
})

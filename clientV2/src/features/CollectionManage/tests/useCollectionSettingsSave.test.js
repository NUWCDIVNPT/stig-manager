import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { updateCollection } from '../../../shared/api/collectionsApi.js'
import { useCollectionResource } from '../composables/useCollectionResource.js'
import { useCollectionSettingsSave } from '../composables/useCollectionSettingsSave.js'

vi.mock('../../../shared/api/collectionsApi.js', () => ({
  updateCollection: vi.fn(),
}))
vi.mock('../composables/useCollectionResource.js', () => ({
  useCollectionResource: vi.fn(),
}))

const loadedSettings = {
  fields: { detail: { enabled: 'always', required: 'always' } },
  status: { canAccept: true },
  history: { maxReviews: 5 },
  importOptions: { unreviewed: 'commented' },
  metricsSnapshotsEnabled: false,
}

function mountComposable({ buildPayload, normalizeSettings }) {
  const collection = ref({ collectionId: '21', settings: loadedSettings })
  useCollectionResource.mockReturnValue({
    collection,
    isLoading: ref(false),
    setCollection: vi.fn(),
  })
  return useCollectionSettingsSave({
    collectionId: () => '21',
    buildPayload,
    ...(normalizeSettings ? { normalizeSettings } : {}),
  })
}

describe('useCollectionSettingsSave', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    updateCollection.mockResolvedValue({ collectionId: '21', settings: loadedSettings })
  })

  it('merges the panel payload over the loaded settings so unmanaged keys survive a save', async () => {
    // A panel that manages only history (like Import Options manages only its
    // own keys) must not drop metricsSnapshotsEnabled from the PATCHed object.
    const { performSave } = mountComposable({
      buildPayload: state => ({ history: { ...state.history, maxReviews: 9 } }),
    })
    await performSave()

    expect(updateCollection).toHaveBeenCalledTimes(1)
    const sent = updateCollection.mock.calls[0][1].settings
    expect(sent.history).toEqual({ maxReviews: 9 })
    expect(sent.metricsSnapshotsEnabled).toBe(false)
    expect(sent.fields).toEqual(loadedSettings.fields)
  })

  it('lets the panel payload override the loaded value of a key it manages', async () => {
    const { state, performSave } = mountComposable({
      buildPayload: state => ({ metricsSnapshotsEnabled: state.metricsSnapshotsEnabled }),
    })
    state.value.metricsSnapshotsEnabled = true
    await performSave()

    expect(updateCollection.mock.calls[0][1].settings.metricsSnapshotsEnabled).toBe(true)
  })

  it('applies normalizeSettings when seeding state from loaded settings', () => {
    const { state } = mountComposable({
      buildPayload: s => s,
      normalizeSettings: s => ({ ...s, metricsSnapshotsEnabled: s.metricsSnapshotsEnabled ?? true }),
    })
    // Loaded value is preserved (false), not overwritten by the default.
    expect(state.value.metricsSnapshotsEnabled).toBe(false)
  })
})

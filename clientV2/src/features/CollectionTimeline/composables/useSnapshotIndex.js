import { toValue } from 'vue'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { fetchSnapshotIndex } from '../api/metricsSnapshotsApi.js'

// The Timeline index: the coverage of a Collection's captured history
// (earliest, latest, count), which does not depend on the Label filter. Errors
// stay local (`error`) so the tab can render its inline retry message instead
// of the global modal. `collectionId` is a value or getter, read at load time
// (the tab outlives a Collection switch).
export function useSnapshotIndex(collectionId) {
  const { state: index, isLoading, error, execute: load } = useAsyncState(
    () => fetchSnapshotIndex(toValue(collectionId)),
    { immediate: false, onError: null },
  )
  return { index, isLoading, error, load }
}

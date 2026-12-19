import { computed, markRaw, toValue, watch } from 'vue'
import { fetchCollectionAssetSummary } from '../../../shared/api/collectionsApi.js'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'

// The Asset picker's roster: the Collection's Assets as they are now, with
// their Labels and assigned STIGs, from the same metrics summary the Assets
// tab reads. `labelParams` holds the Collection Label filter params, so the
// roster is the cohort being charted. Fetched only while `enabled` (the Asset
// view is showing) and again only when the Collection or Label filter changed
// since the last fetch, so switching views does not refetch it.
export function useAssetRoster(collectionId, labelParams, enabled) {
  const requestKey = computed(() => JSON.stringify([toValue(collectionId), toValue(labelParams)]))

  // The summary is held with the request it answers.
  const { state: summary, isLoading, execute } = useAsyncState(
    async () => {
      const key = requestKey.value
      const rows = await fetchCollectionAssetSummary(toValue(collectionId), toValue(labelParams))
      // Raw: read-only rows, thousands of them in a large Collection.
      return markRaw({ key, rows })
    },
    { immediate: false, initialState: null },
  )

  // null until loaded, so callers can tell "not loaded" from "empty". A roster
  // for another Collection or Label filter says nothing about this one, so it
  // counts as not loaded from the moment the request changes: a caller checking
  // a chosen Asset against the roster never judges it by the previous one.
  const assets = computed(() => {
    if (summary.value?.key !== requestKey.value) {
      return null
    }
    return summary.value.rows.map(a => ({
      assetId: a.assetId,
      name: a.name,
      labels: a.labels ?? [],
      benchmarkIds: a.benchmarkIds ?? [],
      stigCount: a.benchmarkIds?.length ?? 0,
    }))
  })

  let loadedKey = null
  watch([() => toValue(enabled), requestKey], ([on, key]) => {
    if (on && key !== loadedKey) {
      loadedKey = key
      execute()
    }
  }, { immediate: true })

  return { assets, isLoading }
}

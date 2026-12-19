import { markRaw, toValue, watch } from 'vue'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { fetchCollectionSeries, fetchStigSeries } from '../api/metricsSnapshotsApi.js'
import { resolveRange } from '../lib/timelineFilters.js'

// Fetch for one request: filters -> rows. The Collection and STIG views carry
// the Collection Label filter (`f.label`, the labelName/labelMatch params from
// buildLabelFilterParams) so they chart today's Label cohort back through
// history. The Asset view charts one line per STIG for the chosen Asset, so it
// reads the per-STIG endpoint scoped by assetId (no STIG selection) and ignores
// the Label filter: a single, explicitly picked Asset is its own scope. With no
// Asset chosen yet it yields no rows.
const FETCHERS = {
  collection: (id, params, f) => fetchCollectionSeries(id, { ...params, ...f.label }),
  stig: (id, params, f) => fetchStigSeries(id, { ...params, ...f.label }),
  stigAsset: (id, params, f) => (f.assetId ? fetchStigSeries(id, { ...params, assetId: f.assetId }) : Promise.resolve([])),
}

// Drives series-fetching from a reactive request ref: { dimension, resolution,
// range, customFrom, customTo, assetId, label } (see
// timelineFilters; `label` is the buildLabelFilterParams object).
// `collectionId` is a value or getter, read at fetch time: the tab outlives a
// switch to another Collection, so a captured id would keep charting the old one.
// Debounced so rapid filter changes (range picker drag) coalesce. Errors stay
// local (`error`) so the tab can render its inline retry message.
export function useSnapshotSeries(collectionId, filtersRef, { debounceMs = 250 } = {}) {
  const { state: series, isLoading, error, execute } = useAsyncState(
    async (delayMs, { signal }) => {
      if (delayMs) {
        await new Promise(resolve => setTimeout(resolve, delayMs))
        if (signal.aborted) {
          // Superseded during the debounce: never sent, and the result is discarded.
          return []
        }
      }
      const f = filtersRef.value || {}
      // The window is resolved at fetch time so a preset range is anchored to
      // now. Omit `to` entirely when absent so the server sees an up-to-now
      // window (and appends the live point); sending to=null would defeat that.
      const { from, to } = resolveRange(f)
      const params = { from, resolution: f.resolution }
      if (to != null) {
        params.to = to
      }
      const rows = await (FETCHERS[f.dimension] || FETCHERS.collection)(toValue(collectionId), params, f)
      // Raw: a series is up to hundreds of thousands of read-only rows, and
      // making each one reactive costs more than charting it.
      return markRaw(Array.isArray(rows) ? rows : [])
    },
    { immediate: false, initialState: [], onError: null },
  )

  const load = () => execute(0)

  // Watch the request as a string so only a change to what is sent triggers a
  // fetch (a replaced-but-equal filters object, or a display-only key such as
  // focus, does not).
  watch(() => JSON.stringify(filtersRef.value), () => {
    // Execute now and debounce inside the request. This flips to loading
    // synchronously (this pre-flush watcher runs before the re-render) and
    // supersedes a request still in flight, so its rows cannot land during the
    // debounce. Either way the new view would otherwise render against the
    // previous dimension's series, which corrupts the per-view selection.
    execute(debounceMs)
  })

  return { series, isLoading, error, load }
}

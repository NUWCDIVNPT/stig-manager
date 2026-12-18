import { computed, markRaw, ref } from 'vue'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { fetchAssetChecklists, fetchChecklist } from '../api/assetReviewApi.js'
import { checklistRowKey } from '../lib/checklistRowKey.js'

// onError: called with a failed load's error; defaults to the global error modal
export function useChecklistData({ assetId, benchmarkId, revisionStr, onError }) {
  const accessMode = ref('r')

  const {
    state: checklistData,
    isLoading: isChecklistLoading,
    error: checklistError,
    execute: loadChecklist,
  } = useAsyncState(
    async ({ signal }) => {
      const projection = ['comment', 'detail']
      const stig = benchmarkId.value
      let rows, access
      if (stig) {
        const response = await fetchChecklist(assetId.value, stig, revisionStr.value, projection, { signal })
        access = response.access ?? 'r'
        // Rows get the route's STIG, so they key the same way as All STIGs rows
        rows = (response.checklist ?? []).map(row => ({ ...row, benchmarkId: stig }))
      }
      else {
        // No STIG is All STIGs, where access is per row
        rows = await fetchAssetChecklists(assetId.value, projection, { signal })
        access = rows.some(r => r.access === 'rw') ? 'rw' : 'r'
      }
      // Aborted once a newer load starts: these rows are dropped, so their access must be too
      if (!signal.aborted) {
        accessMode.value = access
      }
      // markRaw: rows are only ever replaced whole, and tracking every field of every row is slow on All STIGs
      return rows.map(row => markRaw(row))
    },
    { immediate: false, initialState: [], onError },
  )

  const gridData = computed(() => checklistData.value || [])

  const ruleLookupMap = computed(() => {
    const map = new Map()
    for (const item of gridData.value) {
      map.set(checklistRowKey(item), item)
    }
    return map
  })

  // ruleIds are all the rules sharing this review: one review covers a check in every STIG that has it.
  // Its ruleId and access aren't per STIG, so rows keep their own.
  function upsertReview(review) {
    // A request can outlast its asset's grid, and rows merge by ruleId, so another asset's rows would take its review
    if (review.assetId != null && String(review.assetId) !== String(assetId.value)) {
      return
    }
    const ruleIds = new Set([review.ruleId, ...(review.ruleIds ?? [])])
    checklistData.value.forEach((row, idx) => {
      if (ruleIds.has(row.ruleId)) {
        checklistData.value[idx] = markRaw({ ...row, ...review, ruleId: row.ruleId, access: row.access })
      }
    })
  }

  return {
    accessMode,
    checklistData,
    isChecklistLoading,
    checklistError,
    gridData,
    ruleLookupMap,
    loadChecklist,
    upsertReview,
  }
}

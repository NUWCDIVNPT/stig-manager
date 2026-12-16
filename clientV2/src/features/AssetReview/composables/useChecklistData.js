import { computed, markRaw, ref } from 'vue'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { fetchAssetChecklists, fetchChecklist } from '../api/assetReviewApi.js'
import { checklistRowKey } from '../lib/checklistRowKey.js'

export function useChecklistData({ assetId, benchmarkId, revisionStr }) {
  const accessMode = ref('r')

  const {
    state: checklistData,
    isLoading: isChecklistLoading,
    error: checklistError,
    execute: loadChecklist,
  } = useAsyncState(
    // markRaw: rows are only ever replaced whole, and tracking every field of every row is slow on All STIGs
    // signal is aborted once a newer load starts: its rows are dropped, so its access must be too
    async ({ signal }) => {
      // No STIG is All STIGs, where access is per row
      if (!benchmarkId.value) {
        const rows = await fetchAssetChecklists(assetId.value, ['comment', 'detail'])
        if (!signal.aborted) {
          accessMode.value = rows.some(r => r.access === 'rw') ? 'rw' : 'r'
        }
        return rows.map(row => markRaw(row))
      }
      const stig = benchmarkId.value
      const response = await fetchChecklist(
        assetId.value,
        stig,
        revisionStr.value,
        ['comment', 'detail'],
      )
      if (!signal.aborted) {
        accessMode.value = response.access ?? 'r'
      }
      // Rows get the route's STIG, so they key the same way as All STIGs rows
      return (response.checklist ?? []).map(row => markRaw({ ...row, benchmarkId: stig }))
    },
    { immediate: false, initialState: [] },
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
    const ruleIds = new Set([review.ruleId, ...(review.ruleIds ?? [])])
    checklistData.value.forEach((row, idx) => {
      if (ruleIds.has(row.ruleId)) {
        checklistData.value[idx] = { ...row, ...review, ruleId: row.ruleId, access: row.access }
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

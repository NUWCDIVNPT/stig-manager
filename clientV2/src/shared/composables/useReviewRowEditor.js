import { computed, ref, toValue } from 'vue'
import { patchReview, putReview } from '../api/reviewsApi.js'
import { statusPayloadForAction } from '../lib/reviewFormUtils.js'
import { useAsyncState } from './useAsyncState.js'

/**
 * Edits one grid row's review at a time in a ReviewEditPopover: opens it, saves from it, and
 * keeps the user from leaving unsaved edits. Bind `popover` as the ReviewEditPopover's ref.
 *
 * Anything that would leave the open review must check `blockIfUnsaved()` first.
 *
 * @param {object} options
 * @param {import('vue').MaybeRefOrGetter<string>} options.collectionId
 * @param {(row: object) => string|number} options.assetIdOf the asset whose review the row shows
 * @param {(row: object) => *} options.rowKey identifies a row across reloads
 * @param {(key: *) => object|undefined} options.findRow the grid's current copy of a row
 * @param {(review: object, ids: { assetId: string|number, ruleId: string }) => void} options.onSaved
 * @param {boolean} [options.waitForStatus] also block while a Submit, Accept or Unsubmit is in
 *   flight after the popover closes. Needed where a late reply could be merged into the wrong row.
 */
export function useReviewRowEditor({ collectionId, assetIdOf, rowKey, findRow, onSaved, waitForStatus = false }) {
  const popover = ref(null)
  const editingRow = ref(null)
  const currentReview = computed(() => (editingRow.value && findRow(rowKey(editingRow.value))) ?? null)

  const { isLoading: isSavingReview, error: saveError, execute: saveReview } = useAsyncState(
    async ({ assetId, ruleId, result, detail, comment, status, resultEngine }) => {
      const body = { result, detail: detail ?? '', comment: comment ?? '', resultEngine, status: status || 'saved' }
      onSaved(await putReview(toValue(collectionId), assetId, ruleId, body), { assetId, ruleId })
    },
    // The popover stays open and shows a failed save inline
    { immediate: false, onError: null },
  )

  const { isLoading: isSavingStatus, execute: saveStatus } = useAsyncState(
    async ({ assetId, ruleId, status }) => {
      onSaved(await patchReview(toValue(collectionId), assetId, ruleId, { status }), { assetId, ruleId })
    },
    { immediate: false },
  )

  const isSaving = computed(() => isSavingReview.value || isSavingStatus.value)

  function onSave(payload) {
    if (!editingRow.value) {
      return
    }
    // The engine's evidence only stands while its result does
    const row = currentReview.value
    const resultEngine = row?.result === payload.result ? (row.resultEngine ?? null) : null
    saveReview({ ...payload, resultEngine, assetId: assetIdOf(editingRow.value) })
  }

  function onStatusAction({ ruleId, actionType }) {
    const status = statusPayloadForAction(actionType)
    if (editingRow.value && status !== null) {
      saveStatus({ assetId: assetIdOf(editingRow.value), ruleId, status })
    }
  }

  function onClose() {
    editingRow.value = null
  }

  const isEditing = row => !!editingRow.value && !!row && rowKey(editingRow.value) === rowKey(row)

  // True when the open review must not be left yet: a save is in flight, or the form has
  // unsaved edits, which also raises the popover's warning.
  function blockIfUnsaved() {
    if (isSaving.value && (waitForStatus || editingRow.value)) {
      return true
    }
    if (popover.value?.isDirty) {
      popover.value.triggerUnsavedWarning()
      return true
    }
    return false
  }

  // Opens the row's review. Returns false if the open one can't be left yet.
  function openRow(event, row) {
    const isSameRow = isEditing(row)
    if (!isSameRow && blockIfUnsaved()) {
      return false
    }
    editingRow.value = row
    popover.value?.openForRow(event, isSameRow)
    return true
  }

  // Closes without asking
  function closeEditor() {
    popover.value?.hide()
    editingRow.value = null
  }

  // The popover points at its row, so the grid holds still while it can't close, and scrolling closes it otherwise
  function onGridWheel(event) {
    if (editingRow.value && (popover.value?.isDirty || isSaving.value)) {
      event.preventDefault()
    }
  }

  function onGridScroll() {
    if (editingRow.value && !blockIfUnsaved()) {
      closeEditor()
    }
  }

  return {
    popover,
    editingRow,
    currentReview,
    isSaving,
    saveError,
    isEditing,
    blockIfUnsaved,
    openRow,
    closeEditor,
    onSave,
    onStatusAction,
    onClose,
    onGridWheel,
    onGridScroll,
  }
}

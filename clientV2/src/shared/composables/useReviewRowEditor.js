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
 * @param {(review: object) => void} options.onSaved gets the review under the asset and rule it was saved for,
 *   as the API can name another rule. A status change can finish after the user has moved on, so check them.
 */
export function useReviewRowEditor({ collectionId, assetIdOf, rowKey, findRow, onSaved }) {
  const popover = ref(null)
  const editingRow = ref(null)
  const currentReview = computed(() => (editingRow.value && findRow(rowKey(editingRow.value))) ?? null)

  const { isLoading: isSavingReview, error: saveError, execute: saveReview } = useAsyncState(
    async ({ assetId, ruleId, ...body }) => {
      const review = await putReview(toValue(collectionId), assetId, ruleId, body)
      onSaved({ ...review, assetId, ruleId })
    },
    // The popover stays open and shows a failed save inline
    { immediate: false, onError: null },
  )

  const { isLoading: isSavingStatus, execute: saveStatus } = useAsyncState(
    async ({ assetId, ruleId, status }) => {
      const review = await patchReview(toValue(collectionId), assetId, ruleId, { status })
      onSaved({ ...review, assetId, ruleId })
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
    if (editingRow.value) {
      saveStatus({ assetId: assetIdOf(editingRow.value), ruleId, status: statusPayloadForAction(actionType) })
    }
  }

  function onClose() {
    editingRow.value = null
  }

  const isEditing = row => !!editingRow.value && rowKey(editingRow.value) === rowKey(row)

  // True when the open review must not be left yet: a save is in flight, or the form has
  // unsaved edits, which also raises the popover's warning.
  function blockIfUnsaved() {
    if (isSaving.value && editingRow.value) {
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

import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { patchReview, putReview } from '../api/reviewsApi.js'
import { useReviewRowEditor } from './useReviewRowEditor.js'

vi.mock('../api/reviewsApi.js', () => ({ putReview: vi.fn(), patchReview: vi.fn() }))

const { triggerError } = vi.hoisted(() => ({ triggerError: vi.fn() }))
vi.mock('./useGlobalError.js', () => ({ useGlobalError: () => ({ triggerError }) }))

const ENGINE = { type: 'scap', product: 'scc' }
const ROW_A = { id: 'a', assetId: '1', result: 'pass', resultEngine: ENGINE }
const ROW_B = { id: 'b', assetId: '2', result: 'fail' }
const SAVE = { ruleId: 'r1', result: 'pass', detail: 'd', comment: 'c', status: 'saved' }

describe('useReviewRowEditor', () => {
  let rows, popover, onSaved

  function setup() {
    const editor = useReviewRowEditor({
      collectionId: 'c1',
      assetIdOf: row => row.assetId,
      rowKey: row => row.id,
      findRow: key => rows.value.find(row => row.id === key),
      onSaved,
    })
    editor.popover.value = popover
    return editor
  }

  // Holds a request open until the returned function is called
  function hold(request) {
    let finish
    request.mockReturnValueOnce(new Promise((resolve) => {
      finish = resolve
    }))
    return () => {
      finish({})
      return flushPromises()
    }
  }

  beforeEach(() => {
    vi.clearAllMocks()
    rows = ref([ROW_A, ROW_B])
    popover = { isDirty: false, openForRow: vi.fn(), hide: vi.fn(), triggerUnsavedWarning: vi.fn() }
    onSaved = vi.fn()
    putReview.mockResolvedValue({ result: 'pass' })
    patchReview.mockResolvedValue({ status: 'submitted' })
  })

  describe('opening a row', () => {
    it('tells the popover whether it is already on that row', () => {
      const { openRow } = setup()

      expect(openRow('click 1', ROW_A)).toBe(true)
      expect(openRow('click 2', ROW_A)).toBe(true)

      expect(popover.openForRow.mock.calls).toEqual([['click 1', false], ['click 2', true]])
    })

    it('stays on the open row, and warns, when it has unsaved edits', () => {
      const { openRow, isEditing } = setup()
      openRow({}, ROW_A)
      popover.isDirty = true

      expect(openRow({}, ROW_B)).toBe(false)

      expect(isEditing(ROW_A)).toBe(true)
      expect(popover.triggerUnsavedWarning).toHaveBeenCalled()
    })

    it('follows the grid\'s current copy of the row', () => {
      const { openRow, currentReview } = setup()
      openRow({}, ROW_A)

      rows.value = [{ ...ROW_A, detail: 'reloaded' }, ROW_B]

      expect(currentReview.value.detail).toBe('reloaded')
    })
  })

  describe('saving', () => {
    it('saves to the row\'s asset and hands back the result', async () => {
      const { openRow, onSave } = setup()
      openRow({}, ROW_A)

      onSave(SAVE)
      await flushPromises()

      expect(putReview).toHaveBeenCalledWith('c1', '1', 'r1', { result: 'pass', detail: 'd', comment: 'c', status: 'saved', resultEngine: ENGINE })
      expect(onSaved).toHaveBeenCalledWith({ result: 'pass', assetId: '1', ruleId: 'r1' })
    })

    it('drops the result engine when the result changes', () => {
      const { openRow, onSave } = setup()
      openRow({}, ROW_A)

      onSave({ ...SAVE, result: 'fail' })

      expect(putReview.mock.calls[0][3].resultEngine).toBeNull()
    })

    it('sends only the status for a status change', async () => {
      const { openRow, onStatusAction } = setup()
      openRow({}, ROW_A)

      onStatusAction({ ruleId: 'r1', actionType: 'submit' })
      await flushPromises()

      expect(patchReview).toHaveBeenCalledWith('c1', '1', 'r1', { status: 'submitted' })
      expect(onSaved).toHaveBeenCalledWith({ status: 'submitted', assetId: '1', ruleId: 'r1' })
    })

    // The API names a review by the rule it was last saved under, maybe one from another revision
    it.each([
      ['a save', putReview, ({ onSave }) => onSave(SAVE)],
      ['a status change', patchReview, ({ onStatusAction }) => onStatusAction({ ruleId: 'r1', actionType: 'submit' })],
    ])('hands back %s under the rule it was for, whatever rule the API names', async (_name, request, save) => {
      request.mockResolvedValue({ assetId: '1', ruleId: 'older-rule' })
      const editor = setup()
      editor.openRow({}, ROW_A)

      save(editor)
      await flushPromises()

      expect(onSaved).toHaveBeenCalledWith({ assetId: '1', ruleId: 'r1' })
    })

    it('ignores a click in the popover while it fades out', () => {
      const { openRow, onClose, onSave, onStatusAction } = setup()
      openRow({}, ROW_A)
      onClose()

      onSave(SAVE)
      onStatusAction({ ruleId: 'r1', actionType: 'submit' })

      expect(putReview).not.toHaveBeenCalled()
      expect(patchReview).not.toHaveBeenCalled()
    })

    it('leaves a failed save to the popover, but reports a failed status change', async () => {
      const { openRow, onSave, onStatusAction, saveError } = setup()
      openRow({}, ROW_A)
      const error = new Error('HTTP 500')

      putReview.mockRejectedValueOnce(error)
      onSave(SAVE)
      await flushPromises()
      expect(saveError.value).toBe(error)
      expect(triggerError).not.toHaveBeenCalled()

      patchReview.mockRejectedValueOnce(error)
      onStatusAction({ ruleId: 'r1', actionType: 'submit' })
      await flushPromises()
      expect(triggerError).toHaveBeenCalledWith(error)
      expect(onSaved).not.toHaveBeenCalled()
    })
  })

  describe('leaving the open review', () => {
    it('blocks without a warning during a save', async () => {
      const finish = hold(putReview)
      const { openRow, onSave, blockIfUnsaved } = setup()
      openRow({}, ROW_A)
      onSave(SAVE)

      expect(blockIfUnsaved()).toBe(true)
      expect(popover.triggerUnsavedWarning).not.toHaveBeenCalled()

      await finish()
      expect(blockIfUnsaved()).toBe(false)
    })

    it('does not wait for a Submit once the popover has closed', () => {
      hold(patchReview)
      const { openRow, onStatusAction, onClose, blockIfUnsaved } = setup()
      openRow({}, ROW_A)
      onStatusAction({ ruleId: 'r1', actionType: 'submit' })
      expect(blockIfUnsaved()).toBe(true)

      onClose()
      expect(blockIfUnsaved()).toBe(false)
    })

    it('closes on a grid scroll only when nothing is unsaved', () => {
      const { openRow, onGridScroll, editingRow } = setup()
      openRow({}, ROW_A)

      popover.isDirty = true
      onGridScroll()
      expect(popover.hide).not.toHaveBeenCalled()

      popover.isDirty = false
      onGridScroll()
      expect(popover.hide).toHaveBeenCalled()
      expect(editingRow.value).toBeNull()
    })

    it('holds the grid still while there are unsaved edits', () => {
      const { openRow, onGridWheel } = setup()
      const event = { preventDefault: vi.fn() }
      openRow({}, ROW_A)

      onGridWheel(event)
      expect(event.preventDefault).not.toHaveBeenCalled()

      popover.isDirty = true
      onGridWheel(event)
      expect(event.preventDefault).toHaveBeenCalled()
    })
  })
})

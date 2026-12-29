import { fireEvent, screen } from '@testing-library/vue'
import { flushPromises } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { h, nextTick, reactive, ref } from 'vue'
import { renderWithProviders } from '../../../testUtils/utils.js'

import ReviewEditPopover from '../ReviewEditPopover.vue'

vi.mock('primevue/textarea', () => ({
  default: {
    name: 'Textarea',
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
    template: `
      <textarea 
        data-testid="mock-textarea"
        :value="modelValue" 
        :disabled="disabled"
        @input="$emit('update:modelValue', $event.target.value)"
      ></textarea>
    `,
  },
}))

// dont need to test this here
vi.mock('../ReviewResources/ReviewResources.vue', () => ({
  default: {
    name: 'ReviewResources',
    template: '<div data-testid="mock-review-resources"></div>',
  },
}))

describe('reviewEditPopover.vue', () => {
  const defaultReview = {
    result: 'fail',
    detail: 'Initial detail',
    comment: 'Initial comment',
    status: {
      label: 'saved',
    },
  }

  const defaultProps = {
    selectedRuleId: 'V-123',
    collectionId: 'coll-1',
    assetId: 'asset-1',
    accessMode: 'rw',
    canAccept: true,
    fieldSettings: {
      detail: { required: 'always' },
      comment: { required: 'always' },
    },
  }

  let popover
  let row

  beforeEach(() => {
    vi.clearAllMocks()
    document.body.insertAdjacentHTML('beforeend', '<div data-fixture class="p-datatable"><table><tbody><tr><td>cell</td></tr></tbody></table></div>')
    row = document.querySelector('[data-fixture] td')
  })

  afterEach(() => {
    document.querySelector('[data-fixture]').remove()
  })

  const openForRow = async (isSameRow = false) => {
    popover.value.openForRow({ target: row, clientX: 0 }, isSameRow)
    await flushPromises()
  }

  // Renders the popover and opens it on a row, as a grid does
  function createWrapper(props = {}, { open = true } = {}) {
    popover = ref(null)
    const events = {}
    const record = name => (...args) => (events[name] ??= []).push(args)
    const state = reactive({ ...defaultProps, ...props })
    renderWithProviders({
      render: () => h(ReviewEditPopover, {
        'ref': popover,
        ...state,
        'onSave': record('save'),
        'onStatus-action': record('status-action'),
        'onClose': record('close'),
      }),
    })
    if (open) {
      popover.value.openForRow({ target: row, clientX: 0 }, false)
    }
    return {
      emitted: () => events,
      rerender: (next) => {
        Object.assign(state, next)
        return nextTick()
      },
    }
  }

  const isOpen = () => !!document.querySelector('.review-popover')

  describe('rendering & Initialization', () => {
    it('populates result, detail, and comment fields from currentReview prop', async () => {
      const { rerender } = createWrapper({ currentReview: null })
      await rerender({ currentReview: defaultReview })
      await flushPromises()

      const failOption = screen.getByText('Open').closest('li')
      expect(failOption).toHaveClass('review-edit-popover__result-item--active')

      const textareas = screen.getAllByTestId('mock-textarea')
      expect(textareas[0]).toHaveValue('Initial detail')
      expect(textareas[1]).toHaveValue('Initial comment')
    })

    it('read-only access disables the inputs', async () => {
      const { rerender } = createWrapper({ currentReview: null, accessMode: 'r' })
      await rerender({ currentReview: defaultReview })
      await flushPromises()

      const failOption = screen.getByText('Open').closest('li')
      expect(failOption).toHaveClass('review-edit-popover__result-item--disabled')

      const textareas = screen.getAllByTestId('mock-textarea')
      expect(textareas[0]).toBeDisabled()
      expect(textareas[1]).toBeDisabled()
    })
  })

  describe('user Interactions & Emits', () => {
    it('selecting a new Result, typing a Detail, and clicking Save emits @save', async () => {
      const { rerender, emitted } = createWrapper({ currentReview: null })
      await rerender({ currentReview: defaultReview })
      await flushPromises()

      // Change result to Pass
      const passOption = screen.getByText('Not a Finding').closest('li')
      await fireEvent.click(passOption)

      // Change detail
      const textareas = screen.getAllByTestId('mock-textarea')
      await fireEvent.update(textareas[0], 'New detail')

      // Click save
      const saveBtn = screen.getByText('Save').closest('button')
      await fireEvent.click(saveBtn)

      expect(emitted().save).toBeTruthy()
      expect(emitted().save[0][0]).toEqual({
        ruleId: 'V-123',
        result: 'pass',
        detail: 'New detail',
        comment: 'Initial comment',
        status: 'saved',
      })
    })

    it('clicking Submit emits @status-action with actionType: submit', async () => {
      const { rerender, emitted } = createWrapper({ currentReview: null })
      await rerender({ currentReview: defaultReview })
      await flushPromises()

      const submitBtn = screen.getByText('Submit').closest('button')
      await fireEvent.click(submitBtn)

      expect(emitted()['status-action']).toBeTruthy()
      expect(emitted()['status-action'][0][0]).toEqual({
        ruleId: 'V-123',
        actionType: 'submit',
      })
    })

    it('disables the Submit button if required fields are cleared', async () => {
      const { rerender } = createWrapper({ currentReview: null })
      await rerender({ currentReview: defaultReview })
      await flushPromises()

      // The button should be enabled initially
      const submitBtn = screen.getByText('Submit').closest('button')
      expect(submitBtn).not.toBeDisabled()

      // Clear the required detail field
      const textareas = screen.getAllByTestId('mock-textarea')
      await fireEvent.update(textareas[0], '')
      await flushPromises()

      // The button should now be disabled
      expect(submitBtn).toBeDisabled()
    })

    it('clicking Undo discards changes and resets form', async () => {
      const { rerender } = createWrapper({ currentReview: null })
      await rerender({ currentReview: defaultReview })
      await flushPromises()

      // Make a change
      const textareas = screen.getAllByTestId('mock-textarea')
      await fireEvent.update(textareas[0], 'Dirty detail')

      // Verify dirty
      expect(textareas[0]).toHaveValue('Dirty detail')

      // Click undo
      const undoBtn = screen.getByRole('button', { name: /undo/i })
      await fireEvent.click(undoBtn)

      // Verify reset
      expect(textareas[0]).toHaveValue('Initial detail')
    })
  })

  describe('waiting for a save', () => {
    async function typeAndSave(extraProps = {}) {
      const utils = createWrapper({ currentReview: null, ...extraProps })
      await utils.rerender({ currentReview: defaultReview })
      await flushPromises()
      await fireEvent.update(screen.getAllByTestId('mock-textarea')[0], 'Typed detail')
      await fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await utils.rerender({ isSaving: true })
      return utils
    }

    it('stays open until the save finishes', async () => {
      const { emitted, rerender } = await typeAndSave()

      expect(emitted().save).toHaveLength(1)
      expect(emitted().close).toBeUndefined()

      await rerender({ isSaving: false })
      await flushPromises()

      expect(emitted().close).toHaveLength(1)
    })

    it('locks the fields and the close button during the save', async () => {
      await typeAndSave()

      screen.getAllByTestId('mock-textarea').forEach(el => expect(el).toBeDisabled())
      expect(screen.getByTitle(/discards unsaved changes/)).toBeDisabled()
    })

    it('keeps the text and shows the error inline when the save fails', async () => {
      const { emitted, rerender } = await typeAndSave()

      await rerender({ isSaving: false, saveError: new Error('HTTP 500') })
      await flushPromises()

      expect(emitted().close).toBeUndefined()
      expect(screen.getAllByTestId('mock-textarea')[0]).toHaveValue('Typed detail')
      expect(screen.getByRole('alert')).toHaveTextContent('HTTP 500')
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
    })

    it('prefers the API\'s explanation of the failure', async () => {
      const { rerender } = await typeAndSave()
      const err = Object.assign(new Error('HTTP 403'), { body: { error: 'User has insufficient privilege' } })

      await rerender({ isSaving: false, saveError: err })
      await flushPromises()

      expect(screen.getByRole('alert')).toHaveTextContent('User has insufficient privilege')
    })

    it('clears the error when the next save starts', async () => {
      const { rerender } = await typeAndSave()
      await rerender({ isSaving: false, saveError: new Error('HTTP 500') })
      await flushPromises()

      await fireEvent.click(screen.getByRole('button', { name: 'Save' }))

      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('keeps the error when the row being edited is clicked again', async () => {
      const { rerender } = await typeAndSave()
      await rerender({ isSaving: false, saveError: new Error('HTTP 500') })

      await openForRow(true)

      expect(screen.getByRole('alert')).toHaveTextContent('HTTP 500')
    })

    it('clears the error on Undo', async () => {
      const { rerender } = await typeAndSave()
      await rerender({ isSaving: false, saveError: new Error('HTTP 500') })
      await flushPromises()

      await fireEvent.click(screen.getByTitle('Undo changes'))

      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('closes after a retry succeeds', async () => {
      const { emitted, rerender } = await typeAndSave()
      await rerender({ isSaving: false, saveError: new Error('HTTP 500') })
      await flushPromises()

      await fireEvent.click(screen.getByRole('button', { name: 'Save' }))
      await rerender({ isSaving: true, saveError: null })
      await rerender({ isSaving: false })
      await flushPromises()

      expect(emitted().close).toHaveLength(1)
    })

    it('stays open without a warning when the user tries to leave during the save', async () => {
      const { emitted } = await typeAndSave()

      await fireEvent.keyDown(document.body, { key: 'Escape' })

      expect(emitted().close).toBeUndefined()
      expect(screen.queryByText(/your changes to close/)).not.toBeInTheDocument()
    })

    it('ignores a save that finishes after the grid closed the popover and opened another row', async () => {
      const { emitted, rerender } = await typeAndSave()
      popover.value.hide()
      await openForRow()

      await rerender({ isSaving: false })
      await flushPromises()

      expect(emitted().close).toHaveLength(1)
      expect(isOpen()).toBe(true)
    })

    it('does not close for a status change that finishes while nothing was saved', async () => {
      const { emitted, rerender } = createWrapper({ currentReview: defaultReview, isSaving: true })

      await rerender({ isSaving: false })
      await flushPromises()

      expect(emitted().close).toBeUndefined()
    })
  })

  describe('leaving the review', () => {
    const waysToLeave = {
      'a press outside': () => fireEvent.pointerDown(document.body),
      'Escape': () => fireEvent.keyDown(document.body, { key: 'Escape' }),
      'a click on the same row': () => openForRow(true),
      'a window resize': () => fireEvent(window, new Event('resize')),
      'scrolling something the grid sits in': () => fireEvent.scroll(document),
    }

    async function openReview() {
      const utils = createWrapper({ currentReview: null })
      await utils.rerender({ currentReview: defaultReview })
      await flushPromises()
      return utils
    }

    const typeDetail = () => fireEvent.update(screen.getAllByTestId('mock-textarea')[0], 'Typed detail')

    it.each(Object.entries(waysToLeave))('%s closes a review with no changes', async (_name, leave) => {
      const { emitted } = await openReview()

      await leave()

      expect(emitted().close).toHaveLength(1)
      expect(isOpen()).toBe(false)
    })

    it.each(Object.entries(waysToLeave))('%s keeps unsaved text and warns', async (_name, leave) => {
      const { emitted } = await openReview()
      await typeDetail()

      await leave()

      expect(emitted().close).toBeUndefined()
      expect(screen.getAllByTestId('mock-textarea')[0]).toHaveValue('Typed detail')
      expect(screen.getByText(/your changes to close/)).toBeInTheDocument()
    })

    it('undo clears the warning, and the review can then be left', async () => {
      const { emitted } = await openReview()
      await typeDetail()
      await waysToLeave.Escape()

      await fireEvent.click(screen.getByTitle('Undo changes'))
      expect(screen.queryByText(/your changes to close/)).not.toBeInTheDocument()

      await waysToLeave.Escape()
      expect(emitted().close).toHaveLength(1)
    })

    it('the close button discards the changes', async () => {
      const { emitted } = await openReview()
      await typeDetail()

      await fireEvent.click(screen.getByTitle(/discards unsaved changes/))

      expect(emitted().close).toHaveLength(1)
      expect(popover.value.isDirty).toBe(false)
    })

    it('still guards unsaved edits after hide() is called with nothing open', async () => {
      const { emitted, rerender } = createWrapper({ currentReview: null }, { open: false })
      popover.value.hide()
      expect(emitted().close).toBeUndefined()

      await openForRow()
      await rerender({ currentReview: defaultReview })
      await typeDetail()
      await waysToLeave.Escape()

      expect(emitted().close).toBeUndefined()
      expect(screen.getByText(/your changes to close/)).toBeInTheDocument()
    })

    it.each([
      ['a filter menu', '<div class="p-popover"><button>pick</button></div>'],
      ['a select in a filter menu', '<div data-pc-section="overlay"><button>pick</button></div>'],
      ['the copy menu', '<div class="p-contextmenu"><button>pick</button></div>'],
    ])('stays open for a press in %s', async (_name, html) => {
      const { emitted } = await openReview()
      const overlay = document.createElement('div')
      overlay.innerHTML = html
      document.body.append(overlay)

      await fireEvent.pointerDown(overlay.querySelector('button'))
      overlay.remove()

      expect(emitted().close).toBeUndefined()
    })

    it('stops listening once closed', async () => {
      const { emitted } = await openReview()
      await waysToLeave.Escape()

      await waysToLeave.Escape()
      await fireEvent.pointerDown(document.body)

      expect(emitted().close).toHaveLength(1)
    })
  })

  describe('resizing the review fields', () => {
    const KEY = 'stigman:reviewPopoverMainHeight'
    const mainHeight = () => document.querySelector('.review-edit-popover__main').style.getPropertyValue('--sm-main-height')

    // The fields are capped at 40% of the viewport height; jsdom's root
    // font-size is 16px, so 2000px allows 50rem
    const innerHeight = window.innerHeight

    beforeEach(() => {
      localStorage.removeItem(KEY)
      window.innerHeight = 2000
    })

    afterEach(() => {
      window.innerHeight = innerHeight
    })

    it('starts at the default height', async () => {
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      expect(mainHeight()).toBe('20rem')
    })

    it('restores the stored height', async () => {
      localStorage.setItem(KEY, '25')
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      expect(mainHeight()).toBe('25rem')
    })

    it('ignores a stored value that is not a height', async () => {
      localStorage.setItem(KEY, 'tall')
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      expect(mainHeight()).toBe('20rem')
    })

    it('arrow keys on the handle resize and store the height', async () => {
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      const handle = screen.getByRole('separator')

      await fireEvent.keyDown(handle, { key: 'ArrowDown' })
      expect(mainHeight()).toBe('21rem')
      expect(localStorage.getItem(KEY)).toBe('21')

      await fireEvent.keyDown(handle, { key: 'ArrowUp' })
      await fireEvent.keyDown(handle, { key: 'ArrowUp' })
      expect(mainHeight()).toBe('19rem')
    })

    it('does not shrink below the minimum', async () => {
      localStorage.setItem(KEY, '14')
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      await fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowUp' })
      expect(mainHeight()).toBe('14rem')
    })

    it('does not grow past the viewport cap', async () => {
      window.innerHeight = 840 // 40% is 336px, 21rem
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      const handle = screen.getByRole('separator')

      await fireEvent.keyDown(handle, { key: 'ArrowDown' })
      await fireEvent.keyDown(handle, { key: 'ArrowDown' })
      expect(mainHeight()).toBe('21rem')
      expect(localStorage.getItem(KEY)).toBe('21')
    })

    it('shrinks on the first key press when the stored height is over the cap', async () => {
      localStorage.setItem(KEY, '45')
      window.innerHeight = 800
      createWrapper({ currentReview: defaultReview })
      await flushPromises()

      await fireEvent.keyDown(screen.getByRole('separator'), { key: 'ArrowUp' })
      expect(mainHeight()).toBe('19rem')
    })

    it('passes the cap to the stylesheet', async () => {
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      const main = document.querySelector('.review-edit-popover__main')
      expect(main.style.getPropertyValue('--sm-main-max-height')).toBe('40vh')
      expect(main.style.getPropertyValue('--sm-main-min-height')).toBe('14rem')
    })

    it('double-click resets to the default', async () => {
      localStorage.setItem(KEY, '30')
      createWrapper({ currentReview: defaultReview })
      await flushPromises()
      await fireEvent.dblClick(screen.getByRole('separator'))
      expect(mainHeight()).toBe('20rem')
      expect(localStorage.getItem(KEY)).toBe('20')
    })
  })

  describe('uI Indicators', () => {
    it('toggling Review Resources expands the section', async () => {
      const { rerender } = createWrapper({ currentReview: null })
      await rerender({ currentReview: defaultReview })
      await flushPromises()

      const toggle = screen.getByText('Review Resources')

      // initially hidden
      expect(screen.queryByTestId('mock-review-resources')).not.toBeInTheDocument()

      await fireEvent.click(toggle)

      // should now be visible
      expect(screen.getByTestId('mock-review-resources')).toBeInTheDocument()
    })
  })
})

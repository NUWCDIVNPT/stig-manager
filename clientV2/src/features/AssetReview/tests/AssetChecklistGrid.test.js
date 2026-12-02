import { fireEvent } from '@testing-library/dom'
import { screen, waitFor } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h, ref } from 'vue'
import { patchReview, postReviewBatch, putReview } from '../../../shared/api/reviewsApi.js'
import { useGridSearch } from '../../../shared/composables/useGridSearch.js'
import { renderWithProviders } from '../../../testUtils/utils.js'
import AssetChecklistGrid from '../components/AssetChecklistGrid.vue'

vi.mock('vue-router', () => ({
  useRoute: () => ({ params: {}, query: {} }),
}))

vi.mock('../../../shared/composables/useGridDensity.js', () => ({
  useGridDensity: () => ({
    lineClamp: 3,
    itemSize: 30,
    gridStyle: {},
    increaseRowHeight: vi.fn(),
    decreaseRowHeight: vi.fn(),
  }),
}))

vi.mock('../../../shared/api/reviewsApi.js', () => ({
  postReviewBatch: vi.fn(),
  patchReview: vi.fn(),
  putReview: vi.fn(),
}))

// Stub the heavy children; the table echoes the rows search and filters left
const popoverApi = vi.hoisted(() => ({
  openForRow: vi.fn(),
  hide: vi.fn(),
  isDirty: false,
  triggerUnsavedWarning: vi.fn(),
}))

const { triggerError } = vi.hoisted(() => ({ triggerError: vi.fn() }))
vi.mock('../../../shared/composables/useGlobalError.js', () => ({
  useGlobalError: () => ({ triggerError }),
}))

// How the stubbed table orders its rows, like a user's sort
const tableSort = vi.hoisted(() => ({ reversed: false }))

vi.mock('../components/AssetChecklistGridTable.vue', () => ({
  default: {
    name: 'AssetChecklistGridTable',
    props: ['gridData'],
    emits: ['update:selectedRow', 'row-click', 'refresh'],
    methods: {
      shownRows() {
        return tableSort.reversed ? [...this.gridData].reverse() : this.gridData
      },
    },
    template: `
      <div>
        <div data-testid="grid-table">{{ gridData.map(r => r.ruleId).join(",") }}</div>
        <button data-testid="table-refresh" @click="$emit('refresh')">refresh</button>
        <button v-for="row in gridData" :key="row.ruleId" :data-testid="'open-' + row.ruleId" @click="$emit('row-click', { data: row })">open</button>
      </div>
    `,
  },
}))

vi.mock('../../../components/common/ReviewEditPopover.vue', () => ({
  default: {
    name: 'ReviewEditPopover',
    props: ['saveError', 'isSaving'],
    emits: ['save', 'status-action', 'close'],
    template: `
      <div data-testid="review-popover">
        <button data-testid="trigger-status" @click="$emit('status-action', { ruleId: 'r1', actionType: 'submit' }); $emit('close')">Submit</button>
        <button data-testid="trigger-save" @click="$emit('save', { ruleId: 'r1', result: 'pass', detail: 'd', comment: '', status: 'saved' })">Save</button>
        <div v-if="saveError" data-testid="popover-save-error">{{ saveError }}</div>
      </div>
    `,
    setup(_, { expose }) {
      expose(popoverApi)
      return {}
    },
  },
}))

const SAVED_COMPLETE = { ruleId: 'r1', result: 'pass', detail: 'd', comment: '', status: 'saved' }
const SUBMITTED = { ruleId: 'r2', result: 'fail', detail: 'd', comment: 'c', status: 'submitted' }
const ACCEPTED = { ruleId: 'r3', result: 'pass', detail: 'd', comment: '', status: 'accepted' }

const fieldSettings = {
  detail: { enabled: 'always', required: 'always' },
  comment: { enabled: 'always', required: 'findings' },
}

function render(props = {}) {
  return renderWithProviders(AssetChecklistGrid, {
    props: {
      gridData: [SAVED_COMPLETE, SUBMITTED, ACCEPTED],
      selectedRuleId: null,
      asset: { assetId: 'a1', name: 'HOST-01' },
      revisionInfo: { display: 'V1R1' },
      accessMode: 'rw',
      selectRule: () => {},
      ruleLookupMap: new Map([[SAVED_COMPLETE.ruleId, SAVED_COMPLETE], [SUBMITTED.ruleId, SUBMITTED], [ACCEPTED.ruleId, ACCEPTED]]),
      fieldSettings,
      canAccept: true,
      collectionId: 'c1',
      assetId: 'a1',
      ...props,
    },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  postReviewBatch.mockResolvedValue({ inserted: 0, updated: 1, failedValidation: 0, validationErrors: [] })
})

describe('assetChecklistGrid unsaved edits', () => {
  const grid = ref(null)

  async function openRow(ruleId = 'r1') {
    renderWithProviders({
      render: () => h(AssetChecklistGrid, {
        ref: grid,
        gridData: [SAVED_COMPLETE, SUBMITTED, ACCEPTED],
        selectedRuleId: null,
        asset: { assetId: 'a1', name: 'HOST-01' },
        revisionInfo: { display: 'V1R1' },
        accessMode: 'rw',
        selectRule: () => {},
        ruleLookupMap: new Map([[SAVED_COMPLETE.ruleId, SAVED_COMPLETE], [SUBMITTED.ruleId, SUBMITTED], [ACCEPTED.ruleId, ACCEPTED]]),
        fieldSettings,
        canAccept: true,
        collectionId: 'c1',
        assetId: 'a1',
      }),
    })
    await fireEvent.click(await screen.findByTestId(`open-${ruleId}`))
  }

  beforeEach(() => {
    popoverApi.isDirty = false
  })

  it('closes a clean popover when the grid scrolls', async () => {
    await openRow()

    await fireEvent.scroll(screen.getByTestId('grid-table'))

    expect(popoverApi.hide).toHaveBeenCalled()
  })

  it('keeps a dirty popover open and warns when the grid scrolls', async () => {
    await openRow()
    popoverApi.isDirty = true

    await fireEvent.scroll(screen.getByTestId('grid-table'))

    expect(popoverApi.hide).not.toHaveBeenCalled()
    expect(popoverApi.triggerUnsavedWarning).toHaveBeenCalled()
  })

  it('blocks and warns when the popover is dirty', async () => {
    await openRow()
    popoverApi.isDirty = true

    expect(grid.value.blockIfUnsaved()).toBe(true)
    expect(popoverApi.triggerUnsavedWarning).toHaveBeenCalled()
  })

  it('reports nothing to protect when the popover is clean', async () => {
    await openRow()

    expect(grid.value.blockIfUnsaved()).toBe(false)
  })

  it('blocks moving to another row during a save, without a warning', async () => {
    let finish
    putReview.mockReturnValueOnce(new Promise((resolve) => {
      finish = resolve
    }))
    await openRow()
    await fireEvent.click(screen.getByTestId('trigger-save'))
    popoverApi.openForRow.mockClear()

    await fireEvent.click(screen.getByTestId('open-r2'))

    expect(popoverApi.openForRow).not.toHaveBeenCalled()
    expect(popoverApi.triggerUnsavedWarning).not.toHaveBeenCalled()
    finish({})
  })

  it('moves on after Submit closes the popover, without waiting for the PATCH', async () => {
    patchReview.mockReturnValueOnce(new Promise(() => {}))
    await openRow()
    await fireEvent.click(screen.getByTestId('trigger-status'))
    popoverApi.openForRow.mockClear()

    await fireEvent.click(screen.getByTestId('open-r2'))

    expect(popoverApi.openForRow).toHaveBeenCalled()
  })

  it('drops a Submit result that returns after the grid moved to another asset', async () => {
    let finish
    patchReview.mockReturnValueOnce(new Promise((resolve) => {
      finish = resolve
    }))
    const { emitted, rerender } = render()
    await fireEvent.click(await screen.findByTestId('open-r1'))
    await fireEvent.click(screen.getByTestId('trigger-status'))

    await rerender({ assetId: 'a2' })
    finish({ status: { label: 'submitted' } })
    await waitFor(() => expect(patchReview).toHaveBeenCalledWith('c1', 'a1', 'r1', expect.anything()))
    await new Promise(r => setTimeout(r, 0))

    expect(emitted()['review-saved']).toBeUndefined()
  })

  it('merges a Submit result for the asset still shown', async () => {
    patchReview.mockResolvedValueOnce({ status: { label: 'submitted' } })
    const { emitted } = render()
    await fireEvent.click(await screen.findByTestId('open-r1'))
    await fireEvent.click(screen.getByTestId('trigger-status'))

    await waitFor(() => expect(emitted()['review-saved']).toHaveLength(1))
  })

  it('does not refresh over unsaved edits, because a failed reload unmounts the grid', async () => {
    const onRefresh = vi.fn()
    renderWithProviders({
      render: () => h(AssetChecklistGrid, {
        ref: grid,
        onRefresh,
        gridData: [SAVED_COMPLETE],
        selectedRuleId: null,
        asset: { assetId: 'a1', name: 'HOST-01' },
        revisionInfo: { display: 'V1R1' },
        accessMode: 'rw',
        selectRule: () => {},
        ruleLookupMap: new Map([[SAVED_COMPLETE.ruleId, SAVED_COMPLETE]]),
        fieldSettings,
        canAccept: true,
        collectionId: 'c1',
        assetId: 'a1',
      }),
    })
    await fireEvent.click(await screen.findByTestId('open-r1'))
    popoverApi.isDirty = true

    await fireEvent.click(screen.getByTestId('table-refresh'))

    expect(onRefresh).not.toHaveBeenCalled()
    expect(popoverApi.triggerUnsavedWarning).toHaveBeenCalled()

    popoverApi.isDirty = false
    await fireEvent.click(screen.getByTestId('table-refresh'))

    expect(onRefresh).toHaveBeenCalledTimes(1)
  })

  it('does not start a bulk action over unsaved edits', async () => {
    await openRow()
    popoverApi.isDirty = true

    await fireEvent.click(await screen.findByRole('button', { name: /Submit All/i }))

    expect(screen.queryByRole('button', { name: /Submit 1 review/i })).not.toBeInTheDocument()
    expect(popoverApi.triggerUnsavedWarning).toHaveBeenCalled()

    popoverApi.isDirty = false
    await fireEvent.click(screen.getByRole('button', { name: /Submit All/i }))

    expect(await screen.findByRole('button', { name: /Submit 1 review/i })).toBeInTheDocument()
  })

  it('passes a failed save to the popover instead of the global error modal', async () => {
    putReview.mockRejectedValueOnce(new Error('HTTP 500'))
    await openRow()

    await fireEvent.click(screen.getByTestId('trigger-save'))

    expect(await screen.findByTestId('popover-save-error')).toHaveTextContent('HTTP 500')
    expect(triggerError).not.toHaveBeenCalled()
  })
})

describe('assetChecklistGrid bulk actions', () => {
  it('submits only the saved-complete rule via Submit All', async () => {
    const { emitted } = render()
    await fireEvent.click(await screen.findByRole('button', { name: /Submit All/i }))
    await fireEvent.click(await screen.findByRole('button', { name: /Submit 1 review/i }))
    await waitFor(() => expect(postReviewBatch).toHaveBeenCalled())
    expect(postReviewBatch).toHaveBeenCalledWith('c1', {
      source: { review: { status: 'submitted' } },
      assets: { assetIds: ['a1'] },
      rules: { ruleIds: ['r1'] },
    })
    await waitFor(() => expect(emitted().refresh).toBeTruthy())
  })

  it('accepts only the submitted rule via Accept All', async () => {
    render()
    await fireEvent.click(await screen.findByRole('button', { name: /Accept All/i }))
    await fireEvent.click(await screen.findByRole('button', { name: /Accept 1 review/i }))
    await waitFor(() => expect(postReviewBatch).toHaveBeenCalledWith('c1', {
      source: { review: { status: 'accepted' } },
      assets: { assetIds: ['a1'] },
      rules: { ruleIds: ['r2'] },
    }))
  })

  it('hides Accept All without canAccept', () => {
    render({ canAccept: false })
    expect(screen.queryByRole('button', { name: /Accept All/i })).not.toBeInTheDocument()
  })

  it('hides bulk buttons when read only', () => {
    render({ accessMode: 'r' })
    expect(screen.queryByRole('button', { name: /Submit All/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Accept All/i })).not.toBeInTheDocument()
  })
})

describe('assetChecklistGrid search', () => {
  it('passes only matching rows to the table and to bulk actions', async () => {
    render()
    expect(screen.getByTestId('grid-table').textContent).toBe('r1,r2,r3')
    await fireEvent.input(screen.getByRole('textbox', { name: 'Search reviews' }), { target: { value: 'r2' } })
    await waitFor(() => expect(screen.getByTestId('grid-table').textContent).toBe('r2'))
    // The saved-complete rule is filtered out, so there is nothing left to submit
    expect(screen.getByRole('button', { name: /Submit All/i })).toBeDisabled()
  })
})

describe('assetChecklistGrid remembered search', () => {
  it('selects the first rule the remembered search shows when the checklist loads', async () => {
    // as the checklist itself would have left it: searching hidden columns by default
    useGridSearch([], [], { stateKey: 'review', searchHidden: true }).term.value = 'r2'
    const selectRule = vi.fn()
    const { rerender } = render({ stateKey: 'review', selectRule, gridData: [], isChecklistLoading: true })
    await rerender({ gridData: [SAVED_COMPLETE, SUBMITTED, ACCEPTED], isChecklistLoading: false })
    expect(selectRule).toHaveBeenLastCalledWith('r2')
  })

  it('moves off a selected rule the search hides when another asset\'s checklist loads', async () => {
    useGridSearch([], [], { stateKey: 'review', searchHidden: true }).term.value = 'r2'
    const selectRule = vi.fn()
    const { rerender } = render({ stateKey: 'review', selectRule, selectedRuleId: 'r1', gridData: [], isChecklistLoading: true })
    await rerender({ gridData: [SAVED_COMPLETE, SUBMITTED, ACCEPTED], isChecklistLoading: false })
    expect(selectRule).toHaveBeenLastCalledWith('r2')
  })

  it('keeps the selection when the search hides every rule', async () => {
    useGridSearch([], [], { stateKey: 'review', searchHidden: true }).term.value = 'no-such-rule'
    const selectRule = vi.fn()
    const { rerender } = render({ stateKey: 'review', selectRule, selectedRuleId: 'r3', gridData: [], isChecklistLoading: true })
    await rerender({ gridData: [SAVED_COMPLETE, SUBMITTED, ACCEPTED], isChecklistLoading: false })
    expect(selectRule).not.toHaveBeenCalled()
  })
})

describe('assetChecklistGrid selection while the checklist reloads', () => {
  // Switching asset empties the grid and loads the new checklist; clearing the
  // selection then would strip ?ruleId from the URL the route just arrived on
  it('keeps the selection while an empty grid is loading', async () => {
    const selectRule = vi.fn()
    const { rerender } = render({ selectRule, selectedRuleId: 'r2' })
    selectRule.mockClear()

    await rerender({ gridData: [], isChecklistLoading: true })
    expect(selectRule).not.toHaveBeenCalled()

    // the new asset's checklist has the rule, so it stays selected
    await rerender({ gridData: [SAVED_COMPLETE, SUBMITTED], isChecklistLoading: false })
    expect(selectRule).not.toHaveBeenCalled()
  })

  it('clears the selection when the checklist finishes loading empty', async () => {
    const selectRule = vi.fn()
    const { rerender } = render({ selectRule, selectedRuleId: 'r2' })
    await rerender({ gridData: [], isChecklistLoading: true })
    selectRule.mockClear()

    await rerender({ isChecklistLoading: false })
    expect(selectRule).toHaveBeenCalledWith(null)
  })

  it('selects the first rule when the loaded checklist lacks the selected one', async () => {
    const selectRule = vi.fn()
    const { rerender } = render({ selectRule, selectedRuleId: 'r2' })
    await rerender({ gridData: [], isChecklistLoading: true })
    await rerender({ gridData: [ACCEPTED], isChecklistLoading: false })
    expect(selectRule).toHaveBeenLastCalledWith('r3')
  })

  it('selects the top row as the table sorts it, not the first in API order', async () => {
    tableSort.reversed = true
    try {
      const selectRule = vi.fn()
      const { rerender } = render({ selectRule, gridData: [], isChecklistLoading: true })
      await rerender({ gridData: [SAVED_COMPLETE, SUBMITTED, ACCEPTED], isChecklistLoading: false })
      expect(selectRule).toHaveBeenLastCalledWith('r3')
    }
    finally {
      tableSort.reversed = false
    }
  })
})

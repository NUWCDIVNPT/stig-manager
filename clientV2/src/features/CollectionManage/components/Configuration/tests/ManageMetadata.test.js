import { userEvent } from '@testing-library/user-event'
import { screen, waitFor } from '@testing-library/vue'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { putCollectionMetadata } from '../../../../../shared/api/collectionsApi.js'
import { renderWithProviders } from '../../../../../testUtils/utils.js'
import { useCollectionResource } from '../../../composables/useCollectionResource.js'
import ManageMetadata from '../ManageMetadata.vue'

vi.mock('../../../../../shared/api/collectionsApi.js', () => ({ putCollectionMetadata: vi.fn() }))
vi.mock('../../../../../shared/composables/useGlobalError.js', () => ({
  useGlobalError: () => ({ triggerError: vi.fn() }),
}))
vi.mock('../../../composables/useCollectionResource.js', () => ({ useCollectionResource: vi.fn() }))

let collection

function renderPanel() {
  collection = ref({ collectionId: '1', metadata: { office: 'HQ', team: 'Blue' } })
  useCollectionResource.mockReturnValue({
    collection,
    isLoading: ref(false),
    setCollection: (data) => { collection.value = data },
  })
  renderWithProviders(ManageMetadata, { props: { collectionId: '1' } })
  return userEvent.setup()
}

const keyInputs = () => screen.getAllByPlaceholderText('Key')
const valueInputs = () => screen.getAllByPlaceholderText('Value')
const rows = () => keyInputs().map((input, i) => [input.value, valueInputs()[i].value])
const lastSaved = () => putCollectionMetadata.mock.lastCall[1]

beforeEach(() => {
  vi.clearAllMocks()
  putCollectionMetadata.mockImplementation(async (_collectionId, metadata) => ({ ...metadata }))
})

describe('manageMetadata', () => {
  it('saves a value to the new key it was typed for, not the row that sorts into its place', async () => {
    const user = renderPanel()

    await user.click(screen.getByTitle('Add metadata key'))
    await user.type(keyInputs()[2], 'admin')
    await user.tab()
    await flushPromises()
    await user.keyboard('Jane')
    await user.tab()
    await flushPromises()

    expect(lastSaved()).toEqual({ admin: 'Jane', office: 'HQ', team: 'Blue' })
    expect(rows()).toEqual([['office', 'HQ'], ['team', 'Blue'], ['admin', 'Jane']])
  })

  it('deletes the row that was clicked when a save finishes while the dialog is open', async () => {
    const user = renderPanel()
    let finishSave
    putCollectionMetadata.mockImplementationOnce((_collectionId, metadata) => new Promise((resolve) => {
      finishSave = () => resolve({ ...metadata })
    }))

    await user.clear(keyInputs()[1])
    await user.type(keyInputs()[1], 'admin')
    await user.click(screen.getAllByTitle('Remove')[1])
    finishSave()
    await flushPromises()
    expect(screen.getByText('Remove the \'admin\' metadata key and its value?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Delete' }))

    await waitFor(() => expect(lastSaved()).toEqual({ office: 'HQ' }))
  })

  it('does not leave the cursor on another row when a failed save resets the rows', async () => {
    const user = renderPanel()
    await user.click(screen.getByTitle('Add metadata key'))
    await user.type(keyInputs()[2], 'admin')
    await user.tab()
    await flushPromises()

    putCollectionMetadata.mockRejectedValueOnce(new Error('HTTP 500'))
    await user.keyboard('Jane')
    await user.click(valueInputs()[1])
    await flushPromises()
    await user.keyboard('X')

    expect(rows()).toEqual([['admin', ''], ['office', 'HQ'], ['team', 'Blue']])
  })

  it('shows the new rows when the Collection changes', async () => {
    renderPanel()
    collection.value = { collectionId: '2', metadata: { site: 'East' } }
    await flushPromises()

    expect(rows()).toEqual([['site', 'East']])
  })
})

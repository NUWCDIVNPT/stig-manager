import { fireEvent, screen } from '@testing-library/vue'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { useGlobalError } from '../../../shared/composables/useGlobalError.js'
import { renderWithProviders } from '../../../testUtils/utils'
import MenuBar from '../components/MenuBar.vue'

vi.mock('vue-router', () => ({ useRoute: () => reactive({ meta: {} }) }))
vi.mock('../composables/useAppBreadcrumb.js', () => ({ useAppBreadcrumb: () => ({ breadcrumbItems: { value: [] } }) }))
vi.mock('../../../shared/stores/useEnv.js', () => ({ useEnv: () => ({}) }))

const stub = { template: '<span />' }
const { error, clearError } = useGlobalError()

function renderMenuBar(logout) {
  return renderWithProviders(MenuBar, {
    worker: { tokenParsed: { preferred_username: 'admin' }, logoutAvailable: true, logout },
    global: { stubs: { BreadcrumbSelect: stub, LabelFilterPills: stub, CollectionFilterPills: stub } },
  })
}

async function signOut() {
  await fireEvent.click(document.querySelector('.pi-user'))
  await fireEvent.click(await screen.findByText('Sign out'))
  await flushPromises()
}

describe('menuBar sign out', () => {
  beforeEach(() => clearError())

  it('reports a failed logout', async () => {
    renderMenuBar(vi.fn().mockRejectedValue(new Error('Logout failed: Logout not available')))

    await signOut()

    expect(error.value?.message).toBe('Logout failed: Logout not available')
  })

  it('reports nothing when logout succeeds', async () => {
    const logout = vi.fn().mockResolvedValue()
    renderMenuBar(logout)

    await signOut()

    expect(logout).toHaveBeenCalledOnce()
    expect(error.value).toBeNull()
  })
})

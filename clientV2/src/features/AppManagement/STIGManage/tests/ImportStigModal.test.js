import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../../../testUtils/utils.js'
import ImportStigModal from '../components/ImportStigModal.vue'
import { useStigImportStore } from '../stores/stigImportStore.js'

vi.mock('../api/stigsAdminApi.js', () => ({
  importStigFile: vi.fn(),
}))

vi.mock('../components/StigImportProgressNotification.vue', () => ({ default: {} }))

const row = (id, size) => ({ id, filename: id, source: '', size, kind: 'xml', depth: 0, status: 'success', action: 'inserted', message: '', detail: '' })

describe('importStigModal total size', () => {
  let store

  beforeEach(() => {
    store = useStigImportStore()
    store.reset()
  })

  async function totalSizeFor(rows) {
    store.state.rows = rows
    renderWithProviders(ImportStigModal, { props: { visible: true } })
    return vi.waitFor(() => {
      const el = document.querySelector('.table-footer__size')
      expect(el).not.toBeNull()
      return el.textContent
    })
  }

  it('adds up the picked files', async () => {
    expect(await totalSizeFor([row('a.xml', 1024), row('b.xml', 512)])).toBe('1.50 KB')
  })

  it('is blank when every row was unpacked from a zip and has no size', async () => {
    expect(await totalSizeFor([row('a.xml', null), row('b.xml', null)])).toBe('')
  })
})

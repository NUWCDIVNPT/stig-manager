import { fireEvent, screen } from '@testing-library/vue'
import { flushPromises, mount } from '@vue/test-utils'
import Button from 'primevue/button'
import PrimeVue from 'primevue/config'
import Select from 'primevue/select'
import Tooltip from 'primevue/tooltip'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { renderWithProviders } from '../../../../../testUtils/utils.js'
import { fetchAssetStigs, fetchCollectionAssets, fetchCollectionLabels, fetchCollectionStigs } from '../../../api/tasksManageApi.js'
import ReviewAgingRuleEditModal from '../ReviewAgingRuleEditModal.vue'

vi.mock('../../../api/tasksManageApi.js', () => ({
  fetchAssetStigs: vi.fn().mockResolvedValue([]),
  fetchCollectionAssets: vi.fn().mockResolvedValue([]),
  fetchCollectionLabels: vi.fn().mockResolvedValue([]),
  fetchCollectionStigs: vi.fn().mockResolvedValue([]),
}))

const rule = {
  title: 'Delete stale reviews',
  enabled: true,
  triggerField: 'ts',
  triggerInterval: 2592000,
  triggerAction: 'delete',
}

async function renderOpen() {
  const utils = renderWithProviders(ReviewAgingRuleEditModal, {
    props: { visible: false, collectionId: '1', rule },
  })
  // The form is populated by the visible watcher, so open after mount.
  await utils.rerender({ visible: true, collectionId: '1', rule })
  await flushPromises()
  return utils
}

describe('reviewAgingRuleEditModal interval validation', () => {
  it('enables Save for a valid interval', async () => {
    await renderOpen()
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled()
  })

  // Clearing the field leaves the InputNumber value null, which used to be
  // saved as triggerInterval: 0 (every review in scope matches).
  it('disables Save and shows an error when the interval is cleared', async () => {
    const { emitted } = await renderOpen()
    const input = screen.getByRole('spinbutton')
    await fireEvent.update(input, '')
    await fireEvent.blur(input)
    await flushPromises()

    const save = screen.getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    expect(screen.getByText('Interval must be a whole number of at least 1')).toBeInTheDocument()
    await fireEvent.click(save)
    expect(emitted().save).toBeUndefined()
  })
})

describe('reviewAgingRuleEditModal target', () => {
  const hostA = { assetId: '1', name: 'host-a', fqdn: 'a.example' }
  const hostB = { assetId: '2', name: 'host-b', fqdn: 'b.example' }
  const web = { labelId: 'l1', name: 'web', color: 'ff0000', uses: 1 }
  const db = { labelId: 'l2', name: 'db', color: '00ff00', uses: 1 }
  const stigs = (...ids) => ids.map(benchmarkId => ({ benchmarkId }))
  const stigsByAsset = { 1: stigs('RHEL_9', 'CHROME'), 2: stigs('RHEL_9') }
  const stigsByLabel = { l1: stigs('RHEL_9', 'CHROME'), l2: stigs('RHEL_9') }
  let wrapper

  beforeEach(() => {
    fetchCollectionAssets.mockResolvedValue([hostA, hostB])
    fetchCollectionLabels.mockResolvedValue([web, db])
    fetchAssetStigs.mockImplementation(async assetId => stigsByAsset[assetId])
    fetchCollectionStigs.mockImplementation(async (_collectionId, labelId) =>
      labelId ? stigsByLabel[labelId] : stigs('RHEL_9', 'CHROME', 'WIN_11'))
  })

  afterEach(() => wrapper.unmount())

  // Leaves the request open until the returned function is called
  function holdRequest(fetcher) {
    let respond
    fetcher.mockReturnValue(new Promise((resolve) => {
      respond = resolve
    }))
    return async (value) => {
      respond(value)
      await flushPromises()
    }
  }

  async function openModal(target) {
    const props = { collectionId: '1', rule: target === undefined ? null : { ...rule, target } }
    wrapper = mount(ReviewAgingRuleEditModal, {
      props: { ...props, visible: false },
      global: { plugins: [PrimeVue], directives: { tooltip: Tooltip } },
    })
    await wrapper.setProps({ visible: true })
    await flushPromises()

    const field = name => wrapper.findAllComponents(Select)[['scope', 'asset', 'label', 'stig'].indexOf(name)]
    return {
      shown: name => field(name).find('[role="combobox"]').text(),
      // Picks a value the way the Select does: model first, then change
      async pick(name, value) {
        field(name).vm.$emit('update:modelValue', value)
        field(name).vm.$emit('change', { value })
        await flushPromises()
      },
      saveButton: () => wrapper.findAllComponents(Button).find(b => b.text() === 'Save'),
      async save() {
        await this.saveButton().trigger('click')
        return wrapper.emitted('save')?.[0][0].target
      },
    }
  }

  it('saves no target for the whole Collection', async () => {
    const modal = await openModal()
    expect(modal.shown('scope')).toBe('Collection')
    expect(await modal.save()).toBeUndefined()
  })

  it('needs a pick before a narrower scope can be saved', async () => {
    const modal = await openModal()
    for (const scope of ['Asset', 'Label', 'STIG']) {
      await modal.pick('scope', scope)
      expect(modal.saveButton().element).toBeDisabled()
    }
  })

  it('saves the picked STIG', async () => {
    const modal = await openModal()
    await modal.pick('scope', 'STIG')
    await modal.pick('stig', 'WIN_11')
    expect(await modal.save()).toEqual({ benchmarkId: 'WIN_11' })
  })

  it.each([
    ['Asset', 'asset', hostA, hostB],
    ['Label', 'label', web, db],
  ])('clears the STIG when the new %s does not have it', async (scope, field, first, second) => {
    const modal = await openModal()
    await modal.pick('scope', scope)
    await modal.pick(field, first)
    await modal.pick('stig', 'CHROME')
    await modal.pick(field, second)
    expect(modal.shown('stig')).toBe('All STIGs')
    expect(await modal.save()).toEqual({ [field]: second, benchmarkId: undefined })
  })

  it('keeps the STIG when the new Asset has it', async () => {
    const modal = await openModal()
    await modal.pick('scope', 'Asset')
    await modal.pick('asset', hostA)
    await modal.pick('stig', 'RHEL_9')
    await modal.pick('asset', hostB)
    expect(modal.shown('stig')).toBe('RHEL_9')
    expect(await modal.save()).toEqual({ asset: hostB, benchmarkId: 'RHEL_9' })
  })

  it('keeps a STIG picked before its Asset', async () => {
    const modal = await openModal()
    await modal.pick('scope', 'Asset')
    await modal.pick('stig', 'CHROME')
    expect(modal.saveButton().element).toBeDisabled() // or it would save as a STIG rule
    await modal.pick('asset', hostA)
    expect(await modal.save()).toEqual({ asset: hostA, benchmarkId: 'CHROME' })
  })

  it('cannot be saved until the new Asset\'s STIGs are known', async () => {
    const modal = await openModal()
    await modal.pick('scope', 'Asset')
    await modal.pick('asset', hostA)
    await modal.pick('stig', 'CHROME')
    const respond = holdRequest(fetchAssetStigs)
    await modal.pick('asset', hostB)
    expect(modal.saveButton().element).toBeDisabled()
    await respond(stigsByAsset[2])
    expect(modal.saveButton().element).toBeEnabled()
  })

  it('does not wait for an Asset\'s STIGs once the scope has changed', async () => {
    const modal = await openModal()
    await modal.pick('scope', 'Asset')
    holdRequest(fetchAssetStigs)
    await modal.pick('asset', hostA)
    await modal.pick('scope', 'Collection')
    expect(modal.saveButton().element).toBeEnabled()
  })

  it('ignores an abandoned Asset\'s STIGs when they arrive late', async () => {
    const modal = await openModal()
    await modal.pick('scope', 'Asset')
    const respond = holdRequest(fetchAssetStigs)
    await modal.pick('asset', hostA)
    await wrapper.setProps({ visible: false })
    await wrapper.setProps({ visible: true, rule: { ...rule, target: { benchmarkId: 'OLD_STIG' } } })
    await respond(stigsByAsset[1])
    expect(modal.shown('stig')).toBe('OLD_STIG')
  })

  it('drops the Asset and STIG when the scope changes', async () => {
    const modal = await openModal({ asset: { assetId: '1', name: 'host-a' }, benchmarkId: 'CHROME' })
    await modal.pick('scope', 'Label')
    expect(modal.shown('stig')).toBe('All STIGs')
    await modal.pick('label', web)
    expect(await modal.save()).toEqual({ label: web, benchmarkId: undefined })
  })

  // The API's rule target carries fewer fields than the lists the pickers load
  it.each([
    ['Asset', { asset: { assetId: '1', name: 'host-a' }, benchmarkId: 'CHROME' }, 'asset', 'host-a', 'CHROME'],
    ['Label', { label: { labelId: 'l1', name: 'web', color: 'ff0000' } }, 'label', 'web', 'All STIGs'],
  ])('shows and keeps the target of a saved %s rule', async (scope, target, field, name, stig) => {
    const modal = await openModal(target)
    expect(modal.shown('scope')).toBe(scope)
    expect(modal.shown(field)).toBe(name)
    expect(modal.shown('stig')).toBe(stig)
    expect(await modal.save()).toEqual(target)
  })

  it('shows the saved Asset when the Asset list fails to load', async () => {
    fetchCollectionAssets.mockRejectedValue(new Error('down'))
    const modal = await openModal({ asset: { assetId: '1', name: 'host-a' } })
    expect(modal.shown('asset')).toBe('host-a')
  })

  it('shows a saved STIG its Asset no longer has, instead of All STIGs', async () => {
    const target = { asset: { assetId: '2', name: 'host-b' }, benchmarkId: 'CHROME' }
    const modal = await openModal(target)
    expect(modal.shown('stig')).toBe('CHROME')
    expect(await modal.save()).toEqual(target)
  })

  it('keeps showing the STIG when the Asset\'s STIGs fail to load', async () => {
    fetchAssetStigs.mockRejectedValue(new Error('down'))
    const target = { asset: { assetId: '1', name: 'host-a' }, benchmarkId: 'CHROME' }
    const modal = await openModal(target)
    expect(modal.shown('stig')).toBe('CHROME')
    expect(await modal.save()).toEqual(target)
  })
})

import { mount } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick } from 'vue'
import AssetPickerPanel from '../components/AssetPickerPanel.vue'

const assets = [
  { assetId: '1', name: 'alpha', labels: [{ labelId: 'l1', name: 'web', color: '4f46e5' }], stigCount: 2, benchmarkIds: ['RHEL_9', 'VPN_SRG'] },
  { assetId: '2', name: 'bravo', labels: [], stigCount: 1, benchmarkIds: ['RHEL_9'] },
  { assetId: '3', name: 'charlie', labels: [{ labelId: 'l2', name: 'db', color: '16a34a' }], stigCount: 1, benchmarkIds: ['VPN_SRG'] },
]

// PrimeVue's VirtualScroller renders no rows in JSDOM, so the table is stubbed:
// one element per row, and a click reports the selection the way single
// selection does (clicking the selected row clears it).
const DataTable = defineComponent({
  props: ['value', 'selection'],
  emits: ['update:selection'],
  setup(props, { slots, emit }) {
    return () => h('div', [
      ...props.value.map(row => h('div', {
        'data-testid': 'row',
        'class': { selected: props.selection === row },
        'onClick': () => emit('update:selection', props.selection === row ? null : row),
      }, row.name)),
      props.value.length ? null : slots.empty?.(),
      slots.footer?.(),
    ])
  },
})

function mountPicker(props = {}) {
  return mount(AssetPickerPanel, {
    props: { assets, ...props },
    global: {
      plugins: [PrimeVue],
      stubs: { DataTable, Column: true, CountColumn: true, GridFilterButton: true },
    },
  })
}

// GridSearch debounces typing into its model, so set the model directly.
const search = (w, term) => w.findComponent({ name: 'GridSearch' }).vm.$emit('update:modelValue', term)
const rows = w => w.findAll('[data-testid="row"]')
const rowNames = w => rows(w).map(r => r.text())

describe('assetPickerPanel', () => {
  it('lists the roster and its count', () => {
    const wrapper = mountPicker()
    expect(rowNames(wrapper)).toEqual(['alpha', 'bravo', 'charlie'])
    expect(wrapper.find('.status-footer').text()).toContain('3')
  })

  it('emits the Asset of a clicked row', async () => {
    const wrapper = mountPicker()
    await rows(wrapper)[1].trigger('click')
    expect(wrapper.emitted('select')).toEqual([['2']])
  })

  it('does not clear the choice when the chosen row is clicked again', async () => {
    const wrapper = mountPicker({ selectedAssetId: '2' })
    await rows(wrapper)[1].trigger('click')
    expect(wrapper.emitted('select')).toBeUndefined()
  })

  it('marks the chosen Asset', () => {
    const wrapper = mountPicker({ selectedAssetId: '3' })
    expect(rows(wrapper).filter(r => r.classes().includes('selected')).map(r => r.text())).toEqual(['charlie'])
  })

  it('searches Asset names and Label names', async () => {
    const wrapper = mountPicker()
    await search(wrapper, 'brav')
    await nextTick()
    expect(rowNames(wrapper)).toEqual(['bravo'])
    await search(wrapper, 'web')
    await nextTick()
    expect(rowNames(wrapper)).toEqual(['alpha'])
    expect(wrapper.find('.status-footer').text()).toMatch(/1\s*of\s*3/)
  })

  it('says so when nothing matches the search', async () => {
    const wrapper = mountPicker()
    await search(wrapper, 'zzz')
    await nextTick()
    expect(wrapper.text()).toContain('No Assets match the search.')
  })
})

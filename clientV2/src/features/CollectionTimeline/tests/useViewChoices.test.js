import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import { h, ref } from 'vue'
import { useChartMode } from '../composables/useChartMode.js'
import { useCustomCharts } from '../composables/useCustomCharts.js'
import { provideViewChoices, useViewChoices } from '../composables/useViewChoices.js'

const METRICS = [{ key: 'accepted', percentOf: 'ruleCount' }, { key: 'saved', percentOf: 'ruleCount' }]

// A view as the Timeline has them: its state comes from useViewChoices.
function makeView(name) {
  return {
    setup(_, { expose }) {
      const { addedKeys, chartMode, shownKeys, hiddenKeys } = useViewChoices(name)
      const charts = useCustomCharts(METRICS, [], addedKeys)
      const modes = useChartMode(chartMode)
      // Nested, so the ref is not unwrapped by the instance proxy.
      expose({ charts, modes, choices: { shownKeys, hiddenKeys } })
      return () => h('div')
    },
  }
}

// The tab: provides the choices and swaps the view out while "loading".
function mountHost(view = 'collection') {
  const collectionId = ref('21')
  const loading = ref(false)
  const View = makeView(view)
  const wrapper = mount({
    setup() {
      provideViewChoices(() => collectionId.value)
      return () => (loading.value ? h('div') : h(View, { ref: 'view' }))
    },
  })
  const current = () => wrapper.vm.$refs.view
  async function reload() {
    loading.value = true
    await wrapper.vm.$nextTick()
    loading.value = false
    await wrapper.vm.$nextTick()
  }
  return { wrapper, collectionId, current, reload }
}

describe('useViewChoices', () => {
  it('keeps the added charts and their modes when the view remounts', async () => {
    const { current, reload } = mountHost()
    current().charts.add('accepted')
    current().modes.setMode(METRICS[0], 'percent')

    await reload()
    expect(current().charts.addedMetrics.value.map(m => m.key)).toEqual(['accepted'])
    expect(current().modes.modeFor(METRICS[0])).toBe('percent')

    current().charts.remove('accepted')
    await reload()
    expect(current().charts.addedMetrics.value).toEqual([])
  })

  it('holds the choices per Collection, with no panel choices until one is made', async () => {
    const { wrapper, collectionId, current } = mountHost('stig')
    expect(current().choices.shownKeys.value).toEqual([])
    expect(current().choices.hiddenKeys.value).toEqual([])
    current().charts.add('saved')
    current().choices.shownKeys.value = ['RHEL_8']
    current().choices.hiddenKeys.value = ['RHEL_9']

    // Another Collection starts with no choices of its own...
    collectionId.value = '22'
    await wrapper.vm.$nextTick()
    expect(current().charts.addedMetrics.value).toEqual([])
    expect(current().choices.shownKeys.value).toEqual([])
    expect(current().choices.hiddenKeys.value).toEqual([])
    // ...and the first Collection's are still there on the way back.
    collectionId.value = '21'
    await wrapper.vm.$nextTick()
    expect(current().charts.addedMetrics.value.map(m => m.key)).toEqual(['saved'])
    expect(current().choices.shownKeys.value).toEqual(['RHEL_8'])
    expect(current().choices.hiddenKeys.value).toEqual(['RHEL_9'])
  })

  it('is local to the caller without a provider', () => {
    const View = makeView('collection')
    const a = mount(View)
    const b = mount(View)
    a.vm.charts.add('accepted')
    expect(b.vm.charts.addedMetrics.value).toEqual([])
  })
})

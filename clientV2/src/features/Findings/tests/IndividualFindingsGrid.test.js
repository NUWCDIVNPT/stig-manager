import { fireEvent, screen } from '@testing-library/vue'
import { flushPromises } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useGridSearch } from '../../../shared/composables/useGridSearch.js'
import { renderWithProviders } from '../../../testUtils/utils.js'
import { assetReviewSearchKey } from '../../AssetReview/lib/assetReviewSearchKey.js'
import IndividualFindingsGrid from '../components/IndividualFindingsGrid.vue'

// The VirtualScroller renders no rows in JSDOM, so render each Column's body slot once per row
vi.mock('primevue/datatable', async () => {
  const { defineComponent, h, provide } = await import('vue')
  const RowScope = defineComponent({
    props: ['row'],
    inheritAttrs: false,
    setup(props, { slots }) {
      provide('mockRow', props.row)
      return () => slots.default?.()
    },
  })
  return {
    default: defineComponent({
      name: 'DataTable',
      props: ['value'],
      setup(props, { slots }) {
        return () => h('div', (props.value ?? []).map((row, i) => h(RowScope, { row, key: i }, () => slots.default?.())))
      },
    }),
  }
})
vi.mock('primevue/column', async () => {
  const { defineComponent, inject } = await import('vue')
  return {
    default: defineComponent({
      name: 'Column',
      inheritAttrs: false,
      setup(_, { slots }) {
        const row = inject('mockRow', null)
        return () => (row && slots.body ? slots.body({ data: row }) : null)
      },
    }),
  }
})

const row = {
  assetId: 'a1',
  assetName: 'web-01',
  ruleId: 'SV-1_rule',
  groupId: 'V-1',
  result: 'fail',
  status: { label: 'submitted' },
  assetLabelIds: [],
  stigs: [{ benchmarkId: 'RHEL_9', revisionStr: 'V2R1' }],
}

const Empty = { template: '<div />' }
const params = { collectionId: 'c1', assetId: 'a1', benchmarkId: 'RHEL_9', revisionStr: 'V2R1' }

describe('individualFindingsGrid Asset Review link', () => {
  let router

  beforeEach(async () => {
    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: Empty },
        { path: '/collection/:collectionId/findings', name: 'collection-findings', component: Empty },
        { path: '/collection/:collectionId/asset/:assetId/stig/:benchmarkId/revision/:revisionStr', name: 'collection-asset-review', component: Empty },
      ],
    })
    await router.push('/')
    await router.isReady()
  })

  // The label filter comes from the URL, as on the real Findings tab
  async function render(props, query = {}) {
    await router.push({ name: 'collection-findings', params: { collectionId: 'c1' }, query })
    renderWithProviders(IndividualFindingsGrid, {
      props: { rows: [row], collectionId: 'c1', selectedAggregated: { groupId: 'V-1' }, ...props },
      global: { plugins: [router] },
    })
    await flushPromises()
    return screen.queryByTitle('Open Asset Review')
  }

  const hrefFor = query => router.resolve({ name: 'collection-asset-review', params, query }).href

  it('links the label filter alongside ruleId', async () => {
    const link = await render({}, { labelName: 'Alpha', labelMatch: 'null' })

    expect(link.getAttribute('href')).toBe(hrefFor({ labelMatch: 'null', labelName: ['Alpha'], ruleId: 'SV-1_rule' }))
  })

  it('links only ruleId when no labels are selected', async () => {
    const link = await render({})

    expect(link.getAttribute('href')).toBe(hrefFor({ ruleId: 'SV-1_rule' }))
  })

  it('opens the review with its remembered search dropped, so the linked rule shows', async () => {
    const stateKey = assetReviewSearchKey(params)
    useGridSearch([], [], { stateKey }).term.value = 'audit'
    const link = await render({})

    await fireEvent.click(link)
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('collection-asset-review')
    expect(useGridSearch([], [], { stateKey }).term.value).toBe('')
  })

  it('keeps the current tab\'s remembered search when Ctrl-clicking the link to open a new tab', async () => {
    const stateKey = assetReviewSearchKey(params)
    useGridSearch([], [], { stateKey }).term.value = 'audit'
    const link = await render({})
    // JSDOM logs an error if an uncancelled <a> click reaches its default navigation handler
    link.addEventListener('click', e => e.preventDefault(), { once: true })

    await fireEvent.click(link, { ctrlKey: true })
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('collection-findings')
    expect(useGridSearch([], [], { stateKey }).term.value).toBe('audit')
  })

  it('renders no link when the row reports no STIG', async () => {
    const link = await render({ rows: [{ ...row, stigs: [] }] })

    expect(link).toBeNull()
  })
})

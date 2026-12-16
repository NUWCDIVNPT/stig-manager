import { screen } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import { fetchOtherReviews, fetchReview } from '../../../shared/api/reviewsApi.js'
import { useReviewEditForm } from '../../../shared/composables/useReviewEditForm.js'
import { TOOLTIPS } from '../../../shared/lib/tooltips.js'
import { renderWithProviders } from '../../../testUtils/utils.js'
import ReviewHistoryTab from '../ReviewResources/ReviewHistoryTab.vue'
import ReviewOtherAssetsTab from '../ReviewResources/ReviewOtherAssetsTab.vue'

vi.mock('../../../shared/api/reviewsApi.js', () => ({
  fetchOtherReviews: vi.fn(),
  fetchReview: vi.fn(),
}))

// The virtual scroller shows no rows in jsdom, so these stubs render the first row's Apply cell
vi.mock('primevue/datatable', () => ({
  default: {
    name: 'DataTable',
    props: ['value'],
    provide() {
      return { firstRow: () => this.value[0] }
    },
    template: '<div v-if="value.length"><slot /></div>',
  },
}))
vi.mock('primevue/column', () => ({
  default: {
    name: 'Column',
    props: ['header'],
    inject: ['firstRow'],
    template: '<div><slot v-if="header === \'Apply\'" name="body" :data="firstRow()" /></div>',
  },
}))

const otherReview = { ruleId: 'SV-1', assetId: 'a2', assetName: 'HOST-02', result: 'fail', detail: 'other', comment: '', status: { label: 'saved' } }

describe.each([
  ['History', ReviewHistoryTab],
  ['Other Assets', ReviewOtherAssetsTab],
])('apply button on the %s tab', (_, tab) => {
  beforeEach(() => {
    fetchReview.mockResolvedValue({ history: [otherReview] })
    fetchOtherReviews.mockResolvedValue([otherReview])
  })

  function renderTab(status) {
    const reviewEditForm = useReviewEditForm({
      rowData: ref({ ruleId: 'SV-1', result: 'pass', detail: 'd', comment: '', status }),
      fieldSettings: ref(null),
      accessMode: ref('rw'),
      canAccept: ref(false),
    })
    renderWithProviders(tab, {
      props: { ruleId: 'SV-1', collectionId: 'c1', assetId: 'a1', accessMode: 'rw' },
      global: { provide: { reviewEditForm } },
    })
  }

  // Checklist rows hold status as a string until the full review is fetched
  it.each([
    ['submitted'],
    ['accepted'],
    [{ label: 'submitted' }],
  ])('is disabled when the status is %j', async (status) => {
    renderTab(status)
    expect(await screen.findByTitle(TOOLTIPS.applyReview.notWhileSubmitted)).toBeDisabled()
  })

  it.each([
    ['saved'],
    [{ label: 'rejected' }],
  ])('is enabled when the status is %j', async (status) => {
    renderTab(status)
    expect(await screen.findByTitle(TOOLTIPS.applyReview.apply)).toBeEnabled()
  })
})

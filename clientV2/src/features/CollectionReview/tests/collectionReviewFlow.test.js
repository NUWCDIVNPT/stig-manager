import { fireEvent, render, screen } from '@testing-library/vue'
import { flushPromises } from '@vue/test-utils'
import PrimeVue from 'primevue/config'
import Tooltip from 'primevue/tooltip'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'
import { fetchCollection } from '../../../shared/api/collectionsApi.js'
import { fetchAssetsByCollectionStig, fetchCollectionChecklist, fetchReviewsByRule, fetchRule, postReviewBatch } from '../api/collectionReviewApi.js'
import CollectionReview from '../components/CollectionReview.vue'

const triggerError = vi.hoisted(() => vi.fn())

vi.mock('../../../shared/api/collectionsApi.js', () => ({ fetchCollection: vi.fn() }))
vi.mock('../api/collectionReviewApi.js', () => ({
  fetchAssetsByCollectionStig: vi.fn(),
  fetchCollectionChecklist: vi.fn(),
  fetchReviewsByRule: vi.fn(),
  fetchRule: vi.fn(),
  postReviewBatch: vi.fn(),
}))
vi.mock('../../../shared/composables/useGlobalError.js', () => ({ useGlobalError: () => ({ triggerError }) }))
vi.mock('../../../shared/composables/useCurrentUser.js', () => ({ useCurrentUser: () => ({ getCollectionRoleId: () => 4 }) }))
vi.mock('../../../shared/composables/useRecentViews.js', () => ({ useTrackRecentView: vi.fn() }))
vi.mock('../../../shared/composables/useStigRevisions.js', () => ({ useStigRevisions: () => ({ revisions: [] }) }))
vi.mock('../../../shared/composables/useTours.js', () => ({ useTours: () => ({ offerTourWhen: vi.fn() }) }))
vi.mock('../../../components/common/ArchiveProgressDialog.vue', () => ({ default: { template: '<i />' } }))

vi.mock('../components/CollectionChecklistGrid.vue', () => ({
  default: {
    props: ['gridData', 'selectedRuleId'],
    emits: ['select-rule', 'refresh'],
    methods: { shownRows() { return this.gridData } },
    template: `<div>
      <button v-for="r in gridData" :key="r.ruleId" :data-selected="r.ruleId === selectedRuleId" @click="$emit('select-rule', r.ruleId)">rule {{ r.ruleId }}</button>
      <button @click="$emit('refresh')">Refresh</button>
    </div>`,
  },
}))
vi.mock('../components/RuleTable.vue', () => ({
  default: {
    props: ['gridData', 'isLoading', 'selection', 'selectedRuleId', 'collectionId'],
    emits: ['update:selection', 'review-saved', 'bulk-action'],
    methods: { blockIfUnsaved: () => false },
    template: `<div data-testid="reviews" :data-loading="String(isLoading)" :data-selected="selection.map(r => r.assetId).join()">
      <span data-testid="rows">{{ gridData.map(r => r.assetName + ':' + (r.result ?? '-')).join(' ') }}</span>
      <button @click="$emit('update:selection', gridData)">Select all</button>
      <button @click="$emit('bulk-action', 'submit')">Submit</button>
      <button @click="$emit('bulk-action', 'reject')">Reject</button>
      <button @click="$emit('bulk-action', 'batchEdit')">Batch Edit</button>
      <button v-for="ruleId in ['a1', 'a2']" :key="ruleId" @click="$emit('review-saved', { assetId: '12', ruleId, result: 'saved' })">Saved {{ ruleId }}</button>
    </div>`,
  },
}))
// Closed dialogs keep their button here, as a real one does while it fades out
vi.mock('../components/RejectReasonModal.vue', () => ({
  default: { props: ['visible'], emits: ['confirm'], template: `<button :data-open="visible" @click="$emit('confirm', 'why')">Confirm Reject</button>` },
}))
vi.mock('../components/BatchEditModal.vue', () => ({
  default: { props: ['visible'], emits: ['confirm'], template: `<button :data-open="visible" @click="$emit('confirm', { result: 'pass' })">Confirm Batch Edit</button>` },
}))
vi.mock('../../../components/common/RuleInfo.vue', () => ({
  default: { props: ['ruleContent', 'isLoading'], template: '<div data-testid="rule-info">{{ isLoading ? "loading" : ruleContent?.ruleId ?? "none" }}</div>' },
}))

// The page on a real router, with every request logged as "kind stig-or-collection rule"
describe('collection review page', () => {
  let router, requests, held, view

  const RULES = { 'stig-a': ['a1', 'a2', 'a3'], 'stig-b': ['b1', 'b2'] }
  const page = (stig, query = '', collection = '1') => `/collection/${collection}/benchmark/${stig}/revision/V1R1${query}`

  // Answers at once, or when the test releases it
  function answer(key, value) {
    requests.push(key)
    return held.has(key) ? new Promise(resolve => held.get(key).push(() => resolve(value))) : Promise.resolve(value)
  }
  const hold = key => held.set(key, [])
  async function release(key) {
    held.get(key).forEach(resolve => resolve())
    held.delete(key)
    await flushPromises()
  }

  beforeEach(async () => {
    localStorage.clear()
    triggerError.mockReset()
    requests = []
    held = new Map()
    fetchCollection.mockResolvedValue({ name: 'C', settings: { status: { canAccept: true, minAcceptGrant: 3 } } })
    fetchCollectionChecklist.mockImplementation((c, stig, rev, labels) =>
      answer(`checklist ${stig}`, labels.labelName?.includes('none') ? [] : RULES[stig].map(ruleId => ({ ruleId }))))
    fetchAssetsByCollectionStig.mockImplementation((c, stig, labels) =>
      answer(`assets ${stig}`, labels.labelName?.includes('none') ? [] : [{ assetId: `${c}1`, name: 'web' }, { assetId: `${c}2`, name: 'db' }]))
    fetchRule.mockImplementation((stig, rev, ruleId) =>
      RULES[stig].includes(ruleId) ? answer(`rule ${stig} ${ruleId}`, { ruleId }) : Promise.reject(new Error('404')))
    // Each rule's first asset has a review named after the rule, the second has none
    fetchReviewsByRule.mockImplementation((c, ruleId) => answer(`reviews ${c} ${ruleId}`, [{ assetId: `${c}1`, ruleId, result: `${c}/${ruleId}` }]))
    postReviewBatch.mockReset().mockImplementation((c, body) => answer(`save ${c}`, { inserted: 0, updated: body.assets.assetIds.length, failedValidation: 0, validationErrors: [] }))

    router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/collection/:collectionId/benchmark/:benchmarkId/revision/:revisionStr', name: 'collection-benchmark-review', component: CollectionReview },
        { path: '/collection/:collectionId/asset/:assetId/benchmark/:benchmarkId/revision/:revisionStr', name: 'asset', component: { template: '<p>Other page</p>' } },
        { path: '/other', name: 'other', component: { template: '<p>Other page</p>' } },
      ],
    })
  })

  async function visit(path) {
    await router.push(path)
    if (!view) {
      view = true
      render({ render: () => h(RouterView) }, { global: { plugins: [PrimeVue, router], directives: { tooltip: Tooltip } } })
    }
    await flushPromises()
  }
  async function back() {
    router.back()
    await vi.waitFor(() => new Promise(resolve => setTimeout(resolve)))
    await flushPromises()
  }
  async function click(name) {
    await fireEvent.click(screen.getByRole('button', { name }))
    await flushPromises()
  }
  async function opened(path) {
    await visit(path)
    requests.length = 0
  }
  beforeEach(() => {
    view = null
  })

  const rows = () => screen.getByTestId('rows').textContent
  const isLoading = () => screen.getByTestId('reviews').dataset.loading === 'true'
  const ruleInfo = () => screen.getByTestId('rule-info').textContent
  const selectedRule = () => router.currentRoute.value.query.ruleId
  const asked = () => [...requests].sort()

  it('opens on the first rule with one request for each part', async () => {
    await visit(page('stig-a'))
    expect(asked()).toEqual(['assets stig-a', 'checklist stig-a', 'reviews 1 a1', 'rule stig-a a1'])
    expect([selectedRule(), ruleInfo(), rows()]).toEqual(['a1', 'a1', 'web:1/a1 db:-'])
  })

  it('opens on the rule in the URL with one request for each part', async () => {
    await visit(page('stig-a', '?ruleId=a2'))
    expect(asked()).toEqual(['assets stig-a', 'checklist stig-a', 'reviews 1 a2', 'rule stig-a a2'])
    expect([selectedRule(), ruleInfo(), rows()]).toEqual(['a2', 'a2', 'web:1/a2 db:-'])
  })

  it.each([
    ['at first', async () => {}],
    ['from another STIG', () => visit(page('stig-b'))],
  ])('ends on the first rule, without an error, when the URL names one the STIG lacks (%s)', async (_name, before) => {
    await before()
    await visit(page('stig-a', '?ruleId=gone'))
    expect([selectedRule(), ruleInfo(), rows(), isLoading()]).toEqual(['a1', 'a1', 'web:1/a1 db:-', false])
    expect(triggerError).not.toHaveBeenCalled()
  })

  it('loads only the rule and its reviews when another rule is picked', async () => {
    await opened(page('stig-a'))
    hold('rule stig-a a2')
    hold('reviews 1 a2')
    await click('rule a2')
    // The last rule stays up until the new one arrives, but its reviews go at once
    expect([ruleInfo(), rows(), isLoading()]).toEqual(['a1', 'web:- db:-', true])

    await release('rule stig-a a2')
    await release('reviews 1 a2')
    expect([ruleInfo(), rows(), isLoading()]).toEqual(['a2', 'web:1/a2 db:-', false])
    expect(asked()).toEqual(['reviews 1 a2', 'rule stig-a a2'])
  })

  it('shows the last rule picked when replies arrive out of order', async () => {
    await opened(page('stig-a'))
    hold('rule stig-a a2')
    hold('reviews 1 a2')
    await click('rule a2')
    await click('rule a3')
    await release('rule stig-a a2')
    await release('reviews 1 a2')
    expect([selectedRule(), ruleInfo(), rows()]).toEqual(['a3', 'a3', 'web:1/a3 db:-'])
  })

  it('refreshes only the checklist, and stays on the rule', async () => {
    await opened(page('stig-a', '?ruleId=a2'))
    await click('Refresh')
    expect(asked()).toEqual(['checklist stig-a'])
    expect([selectedRule(), ruleInfo(), rows()]).toEqual(['a2', 'a2', 'web:1/a2 db:-'])
  })

  it('keeps the rule and its rows up while a label filter reloads the lists and reviews', async () => {
    await opened(page('stig-a', '?ruleId=a2'))
    hold('reviews 1 a2')
    await visit(page('stig-a', '?ruleId=a2&labelName=prod'))
    expect(asked()).toEqual(['assets stig-a', 'checklist stig-a', 'reviews 1 a2'])
    expect([selectedRule(), ruleInfo(), rows()]).toEqual(['a2', 'a2', 'web:1/a2 db:-'])
  })

  it('empties the page for a label filter that matches nothing, whatever arrives late', async () => {
    await opened(page('stig-a'))
    hold('rule stig-a a2')
    hold('reviews 1 a2')
    await click('rule a2')
    await visit(page('stig-a', '?ruleId=a2&labelName=none'))
    await release('rule stig-a a2')
    await release('reviews 1 a2')
    expect([selectedRule(), ruleInfo(), rows()]).toEqual([undefined, 'none', ''])
  })

  it('goes back to the last STIG and its rule with one request for each part', async () => {
    await opened(page('stig-a', '?ruleId=a2'))
    await visit(page('stig-b'))
    expect(asked()).toEqual(['assets stig-b', 'checklist stig-b', 'reviews 1 b1', 'rule stig-b b1'])
    expect([selectedRule(), ruleInfo(), rows()]).toEqual(['b1', 'b1', 'web:1/b1 db:-'])

    requests.length = 0
    await back()
    expect(asked()).toEqual(['assets stig-a', 'checklist stig-a', 'reviews 1 a2', 'rule stig-a a2'])
    expect([selectedRule(), ruleInfo(), rows()]).toEqual(['a2', 'a2', 'web:1/a2 db:-'])
  })

  it('saves a bulk action to the selected rows and rule, then reloads that rule\'s reviews', async () => {
    await opened(page('stig-a', '?ruleId=a2'))
    await click('Select all')
    await click('Submit')
    expect(postReviewBatch).toHaveBeenCalledWith('1', {
      source: { review: { status: 'submitted' } },
      assets: { assetIds: ['11', '12'] },
      rules: { ruleIds: ['a2'] },
    })
    expect(asked()).toEqual(['reviews 1 a2', 'save 1'])
    expect(screen.getByTestId('reviews').dataset.selected).toBe('11,12')
  })

  it('shows a saved review on its own row', async () => {
    await opened(page('stig-a'))
    await click('Saved a1')
    expect(rows()).toBe('web:1/a1 db:saved')
  })

  it('keeps a review that finishes saving late off the next rule', async () => {
    await opened(page('stig-a'))
    await click('rule a2')
    await click('Saved a1')
    expect(rows()).toBe('web:1/a2 db:-')
  })

  // Same rule, so nothing but the reload tells the two apart
  it.each([
    ['a label filter change', () => visit(page('stig-a', '?ruleId=a1&labelName=prod'))],
    ['leaving the rule and coming back', async () => {
      await click('rule a2')
      await click('rule a1')
    }],
  ])('shows a finished save over reviews that were read before it, after %s', async (_name, reload) => {
    await opened(page('stig-a'))
    hold('reviews 1 a1')
    await reload()
    fetchReviewsByRule.mockImplementation(() => answer('reviews again', [{ assetId: '12', ruleId: 'a1', result: 'saved' }]))
    await click('Saved a1')
    await release('reviews 1 a1')
    expect([rows(), isLoading()]).toEqual(['web:- db:saved', false])
  })

  // Browser Back or a link can change the label filter, and with it the rows, under an open dialog
  describe.each(['Reject', 'Batch Edit'])('%s open while its rows change', (dialog) => {
    const isOpen = () => screen.getByRole('button', { name: `Confirm ${dialog}` }).dataset.open === 'true'
    const filtered = page('stig-a', '?ruleId=a1&labelName=prod')
    const web = { assetId: '11', name: 'web' }
    const db = { assetId: '12', name: 'db' }

    async function openOnAllRows() {
      await opened(page('stig-a'))
      await click('Select all')
      await click(dialog)
      expect(isOpen()).toBe(true)
    }

    it.each([
      ['drops one of them', () => fetchAssetsByCollectionStig.mockResolvedValue([web])],
      ['drops them all', () => fetchAssetsByCollectionStig.mockResolvedValue([])],
      ['fails to load their reviews', () => fetchReviewsByRule.mockRejectedValue(new Error('boom'))],
    ])('closes when a label filter %s', async (_name, change) => {
      await openOnAllRows()
      change()
      await visit(filtered)
      expect(isOpen()).toBe(false)
    })

    it('closes when a label filter swaps them for other picked rows', async () => {
      await opened(page('stig-a'))
      await click('Select all')
      fetchAssetsByCollectionStig.mockResolvedValue([web])
      await visit(filtered)
      await click(dialog)
      fetchAssetsByCollectionStig.mockResolvedValue([db])
      await visit(page('stig-a', '?ruleId=a1&labelName=test'))
      expect(isOpen()).toBe(false)
    })

    it('stays open, and saves them, when a label filter keeps them', async () => {
      await openOnAllRows()
      await visit(filtered)
      expect(isOpen()).toBe(true)
      await click(`Confirm ${dialog}`)
      expect(postReviewBatch.mock.calls.map(([, body]) => body.assets.assetIds)).toEqual([['11', '12']])
    })

    it('saves nothing if it is confirmed while closing with no rows left', async () => {
      await openOnAllRows()
      fetchAssetsByCollectionStig.mockResolvedValue([])
      await visit(filtered)
      await click(`Confirm ${dialog}`)
      expect(postReviewBatch).not.toHaveBeenCalled()
    })
  })

  it('drops the selected rows with the rule', async () => {
    await opened(page('stig-a'))
    await click('Select all')
    await click('rule a2')
    expect(screen.getByTestId('reviews').dataset.selected).toBe('')
  })

  it.each([
    ['with the same params', '/collection/1/asset/7/benchmark/stig-b/revision/V1R1'],
    ['without them', '/other'],
  ])('asks for nothing more on the way out to a page %s', async (_name, path) => {
    await opened(page('stig-a', '?ruleId=a2'))
    fetchCollection.mockClear()
    await visit(path)
    expect(screen.getByText('Other page')).toBeInTheDocument()
    expect(asked()).toEqual([])
    expect(fetchCollection).not.toHaveBeenCalled()
  })

  // A row without its review looks unreviewed, and saving it would replace the real one
  describe('before a rule\'s reviews arrive', () => {
    it('loads a rule from the URL without waiting for the checklist', async () => {
      hold('checklist stig-a')
      await visit(page('stig-a', '?ruleId=a2'))
      expect([ruleInfo(), rows(), isLoading()]).toEqual(['a2', 'web:1/a2 db:-', false])
    })

    it('shows the rows as loading while the checklist has no rule to pick yet', async () => {
      hold('checklist stig-a')
      await visit(page('stig-a'))
      expect(isLoading()).toBe(true)

      await release('checklist stig-a')
      expect([rows(), isLoading()]).toEqual(['web:1/a1 db:-', false])
    })

    it('offers no rows when the checklist fails, since there is no rule to review', async () => {
      fetchCollectionChecklist.mockRejectedValue(new Error('boom'))
      await visit(page('stig-a'))
      expect([rows(), isLoading()]).toEqual(['', false])
      expect(triggerError).toHaveBeenCalled()
    })

    it('shows the rows as loading, without the last Collection\'s reviews, on the same rule in another one', async () => {
      await opened(page('stig-a', '?ruleId=a2'))
      hold('checklist stig-a')
      hold('reviews 2 a2')
      await visit(page('stig-a', '?ruleId=a2', '2'))
      expect([rows(), isLoading()]).toEqual(['web:- db:-', true])

      await release('reviews 2 a2')
      expect([rows(), isLoading()]).toEqual(['web:2/a2 db:-', false])
    })
  })
})

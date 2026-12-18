import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { lastQuery } from '../../../router/lastViews.js'
import { linkTo } from '../../../router/links.js'
import { fetchAsset, fetchAssetStigs } from '../../../shared/api/assetsApi.js'
import { fetchCollectionStig, fetchCollectionStigs } from '../../../shared/api/collectionsApi.js'
import { fetchStigRevisions } from '../../../shared/api/stigsApi.js'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { useCurrentUser } from '../../../shared/composables/useCurrentUser.js'
import { useLabelFilterQuery } from '../../../shared/composables/useLabelFilterQuery.js'
import { isRevisionPinnedBy } from '../../../shared/lib/checklistUtils.js'
import { TOOLTIPS } from '../../../shared/lib/tooltips.js'

// STIG picker value for Asset Review's All STIGs option; no STIG ID is empty
const ALL_STIGS = ''

/**
 * Global breadcrumb composable. Watches the active route and builds
 * a breadcrumb model array suitable for rendering in the MenuBar.
 *
 * This system is metadata-driven: breadcrumbs are defined directly on
 * Vue Router definitions in the `meta.breadcrumbs` array.
 *
 * Route Definition Usage (in router/index.js):
 * meta: {
 *   breadcrumbs: [
 *     { label: 'Collections', route: { name: 'collections' } },
 *     // Dynamic labels can be functions that receive (route, getCollectionName, asset)
 *     {
 *       label: (route, getCollectionName) => getCollectionName(route.params.collectionId),
 *       route: (route) => ({ name: 'collection', params: { collectionId: route.params.collectionId } }),
 *       pickerType: 'collection' // Renders an adjacent dropdown chevron for switching siblings
 *     },
 *     // isDropdown renders a BreadcrumbSelect component
 *     { label: (route) => route.params.benchmarkId || 'STIG', isDropdown: true, dropdownType: 'stig' }
 *   ]
 * }
 *
 * Each resolved item object structure:
 * { label: string, route?: object|string, isDropdown?: boolean, dropdownType?: string, pickerType?: string }
 */
export function useAppBreadcrumb() {
  const route = useRoute()
  const router = useRouter()
  // useCurrentUser's computed stays reactive when setUser replaces the user
  // (e.g. after a collection create/clone/rename/delete refreshes grants).
  const { user } = useCurrentUser()

  // Collections list for the collection dropdown (from user grants)
  const collectionOptions = computed(() => {
    if (!user.value?.collectionGrants) {
      return []
    }
    return user.value.collectionGrants.map(g => ({
      collectionId: String(g.collection.collectionId),
      name: g.collection.name,
    }))
  })

  // --- Asset Review: STIG and Revision data for breadcrumb pickers ---
  const collectionId = computed(() => route.params.collectionId)
  const assetId = computed(() => route.params.assetId)
  const benchmarkId = computed(() => route.params.benchmarkId)
  const { selectedLabelNames, labelFilterParams } = useLabelFilterQuery()

  // Breadcrumbs of all the matched routes (handles nested child routes)
  const matchedBreadcrumbs = computed(() => route.matched.flatMap(m => m.meta?.breadcrumbs || []))

  // The STIG picker only renders on routes with a STIG dropdown crumb. Gate the STIG-list fetch
  // on this so plain collection tab routes don't pull /stigs for a hidden dropdown.
  const showsStigPicker = computed(() => matchedBreadcrumbs.value.some(b => b.dropdownType === 'stig'))

  const { state: assetStigOptions, isLoading: isStigOptionsLoading, error: stigOptionsError, execute: loadAssetStigs } = useAsyncState(
    () => {
      if (assetId.value) {
        return fetchAssetStigs(assetId.value)
      }
      if (collectionId.value) {
        // Label-scoped so Collection Review only offers STIGs that filtered assets have
        return fetchCollectionStigs(collectionId.value, labelFilterParams.value)
      }
      return []
    },
    { initialState: [], immediate: false },
  )

  const { state: asset, execute: loadAsset } = useAsyncState(
    () => fetchAsset(assetId.value),
    { initialState: null, immediate: false },
  )

  const { state: stigRevisionOptions, isLoading: isRevisionOptionsLoading, error: revisionOptionsError, execute: loadStigRevisions } = useAsyncState(
    () => fetchStigRevisions(benchmarkId.value),
    { initialState: [], immediate: false },
  )

  // While a picker's options are loading, or failed to load, the current value
  // can't be judged against them, so the pickers suppress their warning.
  const isStigOptionsUnavailable = computed(() => isStigOptionsLoading.value || !!stigOptionsError.value)
  const isRevisionOptionsUnavailable = computed(() => isRevisionOptionsLoading.value || !!revisionOptionsError.value)

  const isStigInOptions = computed(() =>
    assetStigOptions.value.some(s => s.benchmarkId === benchmarkId.value),
  )

  // Whether the Collection has the current STIG at all, probed only when the
  // label-scoped list lacks it, to tell "excluded by the filter" from "not in
  // the Collection". null until known; cached per Collection and STIG.
  const { state: stigInCollection, execute: probeStigInCollection } = useAsyncState(
    async () => (await fetchCollectionStig(collectionId.value, benchmarkId.value)) !== null,
    { initialState: null, immediate: false, onError: null },
  )

  const needsStigInCollection = computed(() =>
    showsStigPicker.value
    && !assetId.value
    && selectedLabelNames.value.length > 0
    && !isStigOptionsUnavailable.value
    && !isStigInOptions.value,
  )

  // Hover text for the warning on a current STIG missing from the STIG picker
  const stigInvalidTooltip = computed(() => {
    if (assetId.value) {
      return TOOLTIPS.breadcrumb.stigNotOnAsset
    }
    if (!selectedLabelNames.value.length) {
      return TOOLTIPS.breadcrumb.stigNotInCollection
    }
    // Until the probe settles, assume the filter is the cause
    return stigInCollection.value === false
      ? TOOLTIPS.breadcrumb.stigNotInCollection
      : TOOLTIPS.collectionReview.stigNotInLabelFilter
  })

  // Load STIGs only when a route that shows the STIG picker becomes active.
  // Watching showsStigPicker (not benchmarkId) means switching STIGs within a
  // review route doesn't refetch the list, and entering a review from the same
  // collection still triggers the fetch even though collectionId is unchanged.
  // selectedLabelNames only changes identity when the filter changes.
  watch([assetId, collectionId, showsStigPicker, selectedLabelNames], () => {
    if (showsStigPicker.value) {
      // Clear first so the dropdown doesn't list a prior collection's/asset's
      // STIGs while the fetch is in flight (the `loading` state, not the empty
      // list, is what keeps the picker from flagging the current STIG meanwhile).
      assetStigOptions.value = []
      loadAssetStigs()
    }
  }, { immediate: true })

  watch([collectionId, benchmarkId], () => {
    stigInCollection.value = null
  })

  // Declared after the STIG-list watch so its immediate run sees that fetch
  // already in flight rather than an empty, not-yet-loading list. A probe
  // superseded by a STIG change is discarded by useAsyncState.
  watch([needsStigInCollection, collectionId, benchmarkId], () => {
    if (needsStigInCollection.value && stigInCollection.value === null) {
      probeStigInCollection()
    }
  }, { immediate: true })

  // Load the asset (for breadcrumb labels) when the asset changes
  watch(assetId, (id) => {
    if (id) {
      loadAsset()
    }
  }, { immediate: true })

  // Load revisions when benchmark changes
  watch(benchmarkId, (id) => {
    if (id) {
      // Clear first so a failed fetch can't leave the previous STIG's revisions
      stigRevisionOptions.value = []
      loadStigRevisions()
    }
  }, { immediate: true })

  // Helper function to resolve dynamic collection names from grants
  const getCollectionName = (id) => {
    const grant = user.value?.collectionGrants?.find(g => String(g.collection.collectionId) === String(id))
    return grant?.collection.name || `Collection ${id}`
  }

  // Build the breadcrumb items from the active route's meta definition
  const breadcrumbItems = computed(() => {
    return matchedBreadcrumbs.value.map((step) => {
      const label = typeof step.label === 'function' ? step.label(route, getCollectionName, asset) : step.label
      const routeLocation = typeof step.route === 'function' ? step.route(route) : step.route

      return {
        ...step,
        label,
        route: routeLocation && linkTo(router, routeLocation),
      }
    })
  })

  // Navigation helper for collection dropdown. Unlike the STIG and revision helpers
  // this does not carry the label filter: label names are collection-scoped, so the
  // new collection starts unfiltered rather than querying with the old collection's
  // names until LabelFilterPicker prunes them. A tab's own selections are dropped
  // for the same reason; a tab whose route sets meta.reopenAsLeft instead reopens
  // as it was last left in the new collection (its defaults on a first visit).
  function navigateToCollection(collectionId) {
    // If we're on a CollectionView child route (flagged in router meta), preserve the tab
    const isCollectionViewChild = route.matched.some(r => r.meta.collectionView)
    if (isCollectionViewChild) {
      const target = { name: route.name, params: { collectionId } }
      const query = route.meta?.reopenAsLeft ? lastQuery(target) : {}
      router.push(Object.keys(query).length ? { ...target, query } : target)
    }
    else {
      // Asset-review and other routes: reset to the base collection view
      router.push({
        name: 'collection',
        params: { collectionId },
      })
    }
  }

  // STIG and revision pickers: same review, one param changed. The view's own keys
  // (ruleId, stig) are dropped because they belong to the old STIG or revision.
  function navigateToStig(newBenchmarkId) {
    if (newBenchmarkId === ALL_STIGS) {
      router.push(linkTo(router, {
        name: 'collection-asset-review-all',
        params: { collectionId: collectionId.value, assetId: assetId.value },
      }))
      return
    }
    if (!newBenchmarkId) {
      return
    }
    const stigData = assetStigOptions.value.find(s => s.benchmarkId === newBenchmarkId)
    // From All STIGs, a STIG opens its own Asset Review
    const name = route.name === 'collection-asset-review-all' ? 'collection-asset-review' : route.name
    // The API always names a revision; the current one is only a fallback so the link can't lack the param
    router.push(linkTo(router, {
      name,
      params: { ...route.params, benchmarkId: newBenchmarkId, revisionStr: stigData?.revisionStr || route.params.revisionStr },
    }))
  }

  // Asset Review's STIG picker starts with All STIGs, unless the asset has only one STIG.
  // All STIGs itself always lists it, as the picker flags a current value missing from its options.
  const stigPickerOptions = computed(() => {
    const stigs = assetStigOptions.value.map(s => ({ ...s, label: s.benchmarkId }))
    const hasAllStigs = assetId.value && (stigs.length !== 1 || !benchmarkId.value)
    return hasAllStigs ? [{ benchmarkId: ALL_STIGS, label: 'All STIGs' }, ...stigs] : stigs
  })
  const stigPickerValue = computed(() => benchmarkId.value ?? ALL_STIGS)

  // Whether a revision option is the route Collection's pinned default
  const isRevisionPinned = option => isRevisionPinnedBy(option, collectionId.value)

  function navigateToRevision(newRevisionStr) {
    if (!newRevisionStr) {
      return
    }
    router.push(linkTo(router, { name: route.name, params: { ...route.params, revisionStr: newRevisionStr } }))
  }

  return {
    breadcrumbItems,
    collectionOptions,
    navigateToCollection,
    stigPickerOptions,
    stigPickerValue,
    isStigOptionsUnavailable,
    stigInvalidTooltip,
    stigRevisionOptions,
    isRevisionOptionsUnavailable,
    navigateToStig,
    navigateToRevision,
    isRevisionPinned,
  }
}

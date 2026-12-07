<script setup>
import Splitter from 'primevue/splitter'
import SplitterPanel from 'primevue/splitterpanel'
import { computed, ref, watch } from 'vue'
import MetricsSummaryGrid from '../../../components/common/MetricsSummaryGrid.vue'
import { useLinkTo } from '../../../router/links.js'
import { fetchCollectionAssetSummary } from '../../../shared/api/collectionsApi.js'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { useQuerySelection } from '../../../shared/composables/useQuerySelection.js'
import { buildLabelFilterParams } from '../../../shared/lib/labelFilters.js'
import { fetchCollectionAssetStigs } from '../api/collectionApi.js'

const props = defineProps({
  collectionId: {
    type: [String, Number],
    required: true,
  },
  selectedLabelNames: {
    type: Array,
    default: () => [],
  },
  // Graph icons that open the Timeline; off when the caller cannot
  // show that tab (CollectionView canViewTimeline).
  showGraph: {
    type: Boolean,
    default: false,
  },
  refreshKey: {
    type: Number,
    default: 0,
  },
  // Gated by CollectionView.collectionReady
  ready: {
    type: Boolean,
    default: true,
  },
})

const linkTo = useLinkTo()

// Queries
const fetchAssets = () => {
  return fetchCollectionAssetSummary(
    props.collectionId,
    buildLabelFilterParams(props.selectedLabelNames),
  )
}

const { state: assets, isLoading: assetsLoading, execute: loadAssets } = useAsyncState(
  fetchAssets,
  { initialState: [], immediate: false },
)

const selectedAssetId = useQuerySelection('asset')
const selectedAssetName = computed(() => assets.value?.find(a => a.assetId === selectedAssetId.value)?.name ?? '')

const { state: selectedAssetStigs, isLoading: selectedAssetStigsLoading, execute: loadSelectedAssetStigs } = useAsyncState(
  () => fetchCollectionAssetStigs(props.collectionId, selectedAssetId.value),
  { initialState: [], immediate: false },
)

// Initial Load
watch([() => props.ready, () => props.collectionId, () => props.selectedLabelNames, () => props.refreshKey], () => {
  if (!props.ready) {
    return
  }
  loadAssets()
}, { immediate: true, deep: true })

// Keep the selected asset (clicked or from the URL) while the grid shows it, else select the top
// row as sorted and filtered (any asset, if the filter hides them all)
const assetsGrid = ref()
watch(assets, (newAssets) => {
  const shown = assetsGrid.value?.shownRows() ?? []
  const candidates = shown.length ? shown : (newAssets ?? [])
  if (candidates.some(a => a.assetId === selectedAssetId.value)) {
    loadSelectedAssetStigs()
  }
  else {
    selectedAssetId.value = candidates[0]?.assetId ?? null
  }
}, { flush: 'post' }) // after the grid renders the new rows, so its sorted order is current

// Load STIGs when asset selection changes
watch(selectedAssetId, (newVal) => {
  if (newVal) {
    loadSelectedAssetStigs()
  }
  else {
    selectedAssetStigs.value = []
  }
})

function handleAssetSelect(assetId) {
  selectedAssetId.value = assetId
}

function assetReviewTo(rowData) {
  if (!selectedAssetId.value) {
    return null
  }
  return linkTo({
    name: 'collection-asset-review',
    params: {
      collectionId: props.collectionId,
      assetId: selectedAssetId.value,
      benchmarkId: rowData.benchmarkId,
      revisionStr: rowData.revisionStr,
    },
  })
}

// Timeline link, Asset x STIG view scoped to this Asset (one line per STIG);
// null (no icon) when the caller cannot view the Timeline.
function assetGraphTo(rowData) {
  if (!props.showGraph) {
    return null
  }
  return linkTo({
    name: 'collection-timeline',
    params: { collectionId: props.collectionId },
    query: { dimension: 'stigAsset', asset: rowData.assetId },
  })
}
</script>

<template>
  <div class="collection-tab-panel">
    <Splitter
      layout="vertical"
      :pt="{
        gutter: { style: 'background: var(--color-border-dark)' },
        root: { style: 'border: none; background: transparent' },
      }"
      style="height: 100%"
    >
      <SplitterPanel :size="50" :min-size="15">
        <div class="panel-content">
          <div class="grid-container">
            <MetricsSummaryGrid
              ref="assetsGrid"
              :api-metrics-summary="assets"
              :state-key="`collection-assets:${collectionId}:assets`"
              agg-type="asset"
              :is-loading="assetsLoading"
              :selected-key="selectedAssetId"
              data-key="assetId"
              :graph-to="assetGraphTo"
              @row-select="(row) => handleAssetSelect(row.assetId)"
              @refresh="loadAssets(); loadSelectedAssetStigs()"
            />
          </div>
        </div>
      </SplitterPanel>

      <SplitterPanel :size="50" :min-size="15">
        <div class="panel-content">
          <div class="grid-container">
            <MetricsSummaryGrid
              title="Checklists"
              :badge="selectedAssetName"
              :api-metrics-summary="selectedAssetStigs"
              :state-key="`collection-assets:${collectionId}:checklists`"
              agg-type="unagg"
              :is-loading="selectedAssetStigsLoading"
              :empty-message="selectedAssetId ? 'No checklists found for this asset.' : 'Select an asset to view its checklists.'"
              parent-agg-type="asset"
              :shield-to="assetReviewTo"
              data-key="benchmarkId"
              @refresh="loadSelectedAssetStigs"
            />
          </div>
        </div>
      </SplitterPanel>
    </Splitter>
  </div>
</template>

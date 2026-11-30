<script setup>
import Splitter from 'primevue/splitter'
import SplitterPanel from 'primevue/splitterpanel'
import { computed, watch } from 'vue'
import MetricsSummaryGrid from '../../../components/common/MetricsSummaryGrid.vue'
import { useLinkTo } from '../../../router/links.js'
import { fetchCollectionAssetSummary } from '../../../shared/api/collectionsApi.js'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { useQuerySelection } from '../../../shared/composables/useQuerySelection.js'
import { buildLabelFilterParams } from '../../../shared/lib/labelFilters.js'
import { fetchCollectionAssetStigs, fetchCollectionLabelSummary } from '../api/collectionApi.js'

const props = defineProps({
  collectionId: {
    type: [String],
    required: true,
  },
  selectedLabelNames: {
    type: Array,
    default: () => [],
  },
  // Gated by CollectionView.collectionReady
  ready: {
    type: Boolean,
    default: true,
  },
})

const linkTo = useLinkTo()

const { state: labels, isLoading: labelsLoading, execute: loadLabels } = useAsyncState(
  () => fetchCollectionLabelSummary(
    props.collectionId,
    buildLabelFilterParams(props.selectedLabelNames),
  ),
  { initialState: [], immediate: false },
)

// ?label holds the label's name (unique in a collection). The unlabeled row has a null name, so the URL
// holds UNLABELED: longer than the 16-character name limit, so no real label can be called that.
const UNLABELED = '(unlabeled-assets)'
const rowLabelName = row => row.name ?? UNLABELED
const selectedLabelName = useQuerySelection('label')
const isLabelSelected = computed(() => selectedLabelName.value !== null)
const selectedLabelId = computed(() => labels.value?.find(l => rowLabelName(l) === selectedLabelName.value)?.labelId ?? null)
const selectedLabelBadge = computed(() => (selectedLabelName.value === UNLABELED ? 'No label' : selectedLabelName.value ?? ''))

const { state: assets, isLoading: assetsLoading, execute: loadAssets } = useAsyncState(
  () => {
    if (selectedLabelName.value === UNLABELED) {
      return fetchCollectionAssetSummary(props.collectionId, { labelMatch: 'null' })
    }
    return fetchCollectionAssetSummary(props.collectionId, { labelName: selectedLabelName.value })
  },
  { initialState: [], immediate: false },
)

const selectedAssetId = useQuerySelection('asset')
const selectedAssetName = computed(() => assets.value?.find(a => a.assetId === selectedAssetId.value)?.name ?? '')

const { state: assetStigs, isLoading: assetStigsLoading, execute: loadAssetStigs } = useAsyncState(
  () => fetchCollectionAssetStigs(props.collectionId, selectedAssetId.value),
  { initialState: [], immediate: false },
)

// first load
watch([() => props.ready, () => props.collectionId, () => props.selectedLabelNames], () => {
  if (!props.ready) {
    return
  }
  loadLabels()
}, { immediate: true, deep: true })

// Keep the selected label (clicked or from the URL) while it is still listed, else clear both levels
watch(labels, (newLabels) => {
  const name = selectedLabelName.value
  if (name !== null && newLabels?.some(l => rowLabelName(l) === name)) {
    loadAssets()
  }
  else {
    selectedLabelName.value = null
    selectedAssetId.value = null
    assets.value = []
  }
})

// Same for the asset under the label; this tab never auto-selects one
watch(assets, (newAssets) => {
  if (selectedAssetId.value === null) {
    return
  }
  if (newAssets?.some(a => a.assetId === selectedAssetId.value)) {
    loadAssetStigs()
  }
  else {
    selectedAssetId.value = null
  }
})

// when an asset is picked
watch(selectedAssetId, (newVal) => {
  if (newVal) {
    loadAssetStigs()
  }
  else {
    assetStigs.value = []
  }
})

// The grid emits its own row shape, so the name comes from the API row with that labelId
function handleLabelSelect(labelId) {
  const label = labels.value?.find(l => l.labelId === labelId)
  selectedLabelName.value = label ? rowLabelName(label) : null
  selectedAssetId.value = null
  loadAssets()
}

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
</script>

<template>
  <div class="collection-tab-panel">
    <Splitter
      layout="vertical"
      class="clear border-none"
      :pt="{
        gutter: { style: 'background: var(--color-border-dark)' },
        root: { style: 'border: none; background: transparent' },
      }"
      style="height: 100%"
    >
      <SplitterPanel :size="33" :min-size="10">
        <div class="panel-content">
          <div class="grid-container">
            <MetricsSummaryGrid
              :api-metrics-summary="labels"
              :state-key="`collection-labels:${collectionId}:labels`"
              agg-type="label"
              :is-loading="labelsLoading"
              data-key="labelId"
              :selected-key="selectedLabelId"
              @row-select="(row) => handleLabelSelect(row.labelId)"
              @refresh="loadLabels"
            />
          </div>
        </div>
      </SplitterPanel>

      <SplitterPanel :size="33" :min-size="10">
        <div class="panel-content">
          <div class="grid-container">
            <MetricsSummaryGrid
              title="Assets"
              :badge="selectedLabelBadge"
              :api-metrics-summary="assets"
              :state-key="`collection-labels:${collectionId}:assets`"
              agg-type="asset"
              :is-loading="assetsLoading"
              :empty-message="isLabelSelected ? 'No assets found for this label. Try refresh.' : 'Select a label to view associated assets.'"
              data-key="assetId"
              :selected-key="selectedAssetId"
              @row-select="(row) => handleAssetSelect(row.assetId)"
              @refresh="loadAssets"
            />
          </div>
        </div>
      </SplitterPanel>

      <SplitterPanel :size="34" :min-size="10">
        <div class="panel-content">
          <div class="grid-container">
            <MetricsSummaryGrid
              title="Checklists"
              :badge="selectedAssetName"
              :api-metrics-summary="assetStigs"
              :state-key="`collection-labels:${collectionId}:checklists`"
              agg-type="unagg"
              :is-loading="assetStigsLoading"
              :empty-message="selectedAssetId ? 'No checklists associated with this asset. Try refresh.' : 'Select an asset to view its checklists.'"
              parent-agg-type="asset"
              :shield-to="assetReviewTo"
              data-key="benchmarkId"
              @refresh="loadAssetStigs"
            />
          </div>
        </div>
      </SplitterPanel>
    </Splitter>
  </div>
</template>

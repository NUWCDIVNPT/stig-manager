<script setup>
import Splitter from 'primevue/splitter'
import SplitterPanel from 'primevue/splitterpanel'
import { ref, watch } from 'vue'
import MetricsSummaryGrid from '../../../components/common/MetricsSummaryGrid.vue'
import { useLinkTo } from '../../../router/links.js'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { useQuerySelection } from '../../../shared/composables/useQuerySelection.js'
import { buildLabelFilterParams } from '../../../shared/lib/labelFilters.js'
import { fetchCollectionChecklistAssets, fetchCollectionStigSummary } from '../api/collectionApi.js'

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
const fetchStigs = () => {
  return fetchCollectionStigSummary(
    props.collectionId,
    buildLabelFilterParams(props.selectedLabelNames),
  )
}

const { state: stigs, isLoading: stigsLoading, execute: loadStigs } = useAsyncState(
  fetchStigs,
  { initialState: [], immediate: false },
)

const selectedBenchmarkId = useQuerySelection('stig')

const { state: checklistAssets, isLoading: checklistAssetsLoading, execute: loadChecklistAssets } = useAsyncState(
  () => {
    if (!selectedBenchmarkId.value) {
      return []
    }
    return fetchCollectionChecklistAssets(
      props.collectionId,
      selectedBenchmarkId.value,
      buildLabelFilterParams(props.selectedLabelNames),
    )
  },
  { initialState: [], immediate: false },
)

// Initial Load
watch([() => props.ready, () => props.collectionId, () => props.selectedLabelNames, () => props.refreshKey], () => {
  if (!props.ready) {
    return
  }
  loadStigs()
}, { immediate: true, deep: true })

// Keep the selected STIG (clicked or from the URL) while the grid shows it, else select the top
// row as sorted and filtered (any STIG, if the filter hides them all)
const stigsGrid = ref()
watch(stigs, (newStigs) => {
  const shown = stigsGrid.value?.shownRows() ?? []
  const candidates = shown.length ? shown : (newStigs ?? [])
  if (candidates.some(s => s.benchmarkId === selectedBenchmarkId.value)) {
    loadChecklistAssets()
  }
  else {
    selectedBenchmarkId.value = candidates[0]?.benchmarkId ?? null
  }
}, { flush: 'post' }) // after the grid renders the new rows, so its sorted order is current

// Load checklists when selection changes
watch(selectedBenchmarkId, (newVal) => {
  if (newVal) {
    loadChecklistAssets()
  }
  else {
    checklistAssets.value = []
  }
})

function handleStigSelect(benchmarkId) {
  selectedBenchmarkId.value = benchmarkId
}

function checklistAssetTo(rowData) {
  if (!selectedBenchmarkId.value) {
    return null
  }
  return linkTo({
    name: 'collection-asset-review',
    params: {
      collectionId: props.collectionId,
      assetId: rowData.assetId,
      benchmarkId: selectedBenchmarkId.value,
      revisionStr: rowData.revisionStr,
    },
  })
}

// Carries the dashboard label filter along so Collection Review opens scoped
// to the same Assets the grid was showing.
function stigReviewTo(rowData) {
  return linkTo({
    name: 'collection-benchmark-review',
    params: {
      collectionId: props.collectionId,
      benchmarkId: rowData.benchmarkId,
      revisionStr: rowData.revisionStr,
    },
  })
}

// Timeline link, per-STIG view with this STIG isolated in the legend; null
// (no icon) when the caller cannot view the Timeline.
function stigGraphTo(rowData) {
  if (!props.showGraph) {
    return null
  }
  return linkTo({
    name: 'collection-timeline',
    params: { collectionId: props.collectionId },
    query: { dimension: 'stig', stig: rowData.benchmarkId },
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
              ref="stigsGrid"
              :api-metrics-summary="stigs"
              :state-key="`collection-stigs:${collectionId}:stigs`"
              agg-type="stig"
              :is-loading="stigsLoading"
              :selected-key="selectedBenchmarkId"
              data-key="benchmarkId"
              :shield-to="stigReviewTo"
              :graph-to="stigGraphTo"
              @row-select="(row) => handleStigSelect(row.benchmarkId)"
              @refresh="loadStigs(); loadChecklistAssets()"
            />
          </div>
        </div>
      </SplitterPanel>

      <SplitterPanel :size="50" :min-size="15">
        <div class="panel-content">
          <div class="grid-container">
            <MetricsSummaryGrid
              title="Checklists"
              :badge="selectedBenchmarkId"
              :api-metrics-summary="checklistAssets"
              :state-key="`collection-stigs:${collectionId}:checklists`"
              agg-type="unagg"
              :is-loading="checklistAssetsLoading"
              :empty-message="selectedBenchmarkId ? 'No checklists found for this STIG. Try refresh.' : 'Select a STIG to view checklists.'"
              parent-agg-type="stig"
              :shield-to="checklistAssetTo"
              data-key="assetId"
              @refresh="loadChecklistAssets"
            />
          </div>
        </div>
      </SplitterPanel>
    </Splitter>
  </div>
</template>

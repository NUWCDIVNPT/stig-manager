<script setup>
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import { computed, watch } from 'vue'
import { useCurrentUser } from '../../../shared/composables/useCurrentUser.js'
import { useQuerySelection } from '../../../shared/composables/useQuerySelection.js'
import { buildLabelFilterParams } from '../../../shared/lib/labelFilters.js'
import { useAssetRoster } from '../composables/useAssetRoster.js'
import { useSnapshotIndex } from '../composables/useSnapshotIndex.js'
import { useSnapshotSeries } from '../composables/useSnapshotSeries.js'
import { provideViewChoices } from '../composables/useViewChoices.js'
import { clampCustomRange, DEFAULT_FILTERS, normalizeDimension } from '../lib/timelineFilters.js'
import ExportSeriesCsvButton from './ExportSeriesCsvButton.vue'
import StigSeriesCharts from './StigSeriesCharts.vue'
import TimelineCollectionView from './TimelineCollectionView.vue'
import TimelineStigAssetView from './TimelineStigAssetView.vue'
import TimelineToolbar from './TimelineToolbar.vue'

const props = defineProps({
  collectionId: { type: String, required: true },
  // The Collection Label filter (route-held, see useLabelFilterQuery; shared by
  // every tab). Label names, with null meaning "no label". Not one of the
  // filters below: like the other tabs, the Timeline follows the shared filter
  // rather than carrying its own copy.
  selectedLabelNames: { type: Array, default: () => [] },
})

// --- Filters, held in the URL ------------------------------------------------
// Each toolbar filter is one query key (see useQuerySelection), so Back, reload,
// tab memory and links restore the view. A key is left out at its default.
// The view and its scope are linkable: the graph icons on the STIGs and Assets
// tabs open the Timeline with them set.
const dimensionParam = useQuerySelection('dimension', { linkable: true })
const assetParam = useQuerySelection('asset', { linkable: true })
const stigParam = useQuerySelection('stig', { linkable: true })
const resolutionParam = useQuerySelection('resolution')
const rangeParam = useQuerySelection('range')
const fromParam = useQuerySelection('from')
const toParam = useQuerySelection('to')

function toIso(d) {
  const t = d ? new Date(d) : null
  return t && !Number.isNaN(t.getTime()) ? t.toISOString() : null
}
const toDate = v => (toIso(v) ? new Date(v) : null)
const nonDefault = (key, value) => (value && value !== DEFAULT_FILTERS[key] ? value : null)

const filters = computed({
  get: () => {
    // A hand-edited URL may carry a window over the API cap.
    const { start: customFrom, end: customTo } = clampCustomRange(toDate(fromParam.value), toDate(toParam.value))
    return {
      range: rangeParam.value || DEFAULT_FILTERS.range,
      customFrom,
      customTo,
      dimension: normalizeDimension(dimensionParam.value),
      resolution: resolutionParam.value || DEFAULT_FILTERS.resolution,
      assetId: assetParam.value,
      focus: stigParam.value,
    }
  },
  set: (f) => {
    dimensionParam.value = nonDefault('dimension', f.dimension)
    resolutionParam.value = nonDefault('resolution', f.resolution)
    rangeParam.value = nonDefault('range', f.range)
    fromParam.value = f.range === 'custom' ? toIso(f.customFrom) : null
    toParam.value = f.range === 'custom' ? toIso(f.customTo) : null
    assetParam.value = f.assetId ?? null
    stigParam.value = f.focus || null
  },
})

// The Label cohort params for the series requests: {} when no filter is set.
const labelParams = computed(() => buildLabelFilterParams(props.selectedLabelNames))
const labelFilterActive = computed(() => props.selectedLabelNames.length > 0)

// The request the series fetcher watches: the fetch params only (the range is
// resolved to from/to at fetch time, so a preset stays anchored to now), never
// display-only keys such as `focus`, so those never trigger a refetch.
const apiFilters = computed(() => ({
  dimension: filters.value.dimension,
  resolution: filters.value.resolution,
  range: filters.value.range,
  customFrom: toIso(filters.value.customFrom),
  customTo: toIso(filters.value.customTo),
  assetId: filters.value.assetId,
  label: labelParams.value,
}))

const { index, isLoading: idxLoading, error: idxError, load: loadIndex } = useSnapshotIndex(() => props.collectionId)
const { series, isLoading: loading, error: seriesError, load: loadSeries } = useSnapshotSeries(() => props.collectionId, apiFilters)

// Started during setup, not onMounted, so the first render already shows the
// loading skeleton. Rendering the charts first and swapping them out a tick
// later unmounts them while PrimeVue Chart is still importing chart.js, and its
// import callback then builds a chart on a canvas that is gone.
loadIndex()
loadSeries()
watch(() => props.collectionId, () => {
  loadIndex()
  loadSeries()
})

// The Asset picker's roster follows the Label filter, so it lists only the
// cohort being charted. A chosen Asset that is not in it (Label filter changed,
// or a link to an Asset outside the cohort) is dropped so the view prompts for one.
const isAssetView = computed(() => filters.value.dimension === 'stigAsset')
const { assets: assetRoster, isLoading: rosterLoading } = useAssetRoster(() => props.collectionId, labelParams, isAssetView)
// Named in the CSV export, whose rows do not say which Asset they are for.
const chartedAssetName = computed(() => {
  const { assetId } = filters.value
  if (!isAssetView.value || assetId == null) {
    return ''
  }
  return assetRoster.value?.find(a => a.assetId === assetId)?.name ?? ''
})
watch([assetRoster, () => filters.value.assetId], ([roster, chosen]) => {
  if (roster && chosen != null && !roster.some(a => a.assetId === chosen)) {
    filters.value = { ...filters.value, assetId: null }
  }
})

const { getCollectionGrant, isAdmin } = useCurrentUser()
// Series rows carry only their own dimension identity, so the CSV filename
// takes the Collection name from the grant context instead.
const collectionName = computed(() => getCollectionGrant(props.collectionId)?.collection?.name || '')

// Captures on record for the Collection; null until the index has loaded.
const snapshotCount = computed(() =>
  idxLoading.value || idxError.value || !index.value ? null : Number(index.value.snapshotCount || 0),
)
const noSnapshotsEver = computed(() => snapshotCount.value === 0)
const noSnapshotsInRange = computed(() =>
  snapshotCount.value > 0
  && !loading.value && !seriesError.value && (series.value?.length ?? 0) === 0
  // The Asset view handles its own empty state.
  && !isAssetView.value,
)
const showError = computed(() => idxError.value || seriesError.value)

// The STIG and Asset views lay out their own panes (TimelinePaneLayout: the
// charts scroll in their own column beside a held side panel). Everything else
// scrolls as one column.
const showsPanes = computed(() => {
  if (noSnapshotsEver.value || noSnapshotsInRange.value || seriesError.value) {
    return false
  }
  return isAssetView.value || (filters.value.dimension === 'stig' && !loading.value)
})

// Either request may be the one that failed.
function retry() {
  loadIndex()
  loadSeries()
}

function resetRangeToYear() {
  filters.value = { ...filters.value, range: '1y' }
}

// Added charts, Count / % modes and the STIG panel selection, held here for
// the views (which remount on every series reload and dimension change).
provideViewChoices(() => props.collectionId)

// A graph-icon focus (the `stig` key) isolates one STIG. Once the user changes
// the panel selection the view is no longer that, so the key leaves the URL and
// the remounted view restores the selection instead of isolating again.
function clearStigFocus() {
  if (filters.value.focus) {
    filters.value = { ...filters.value, focus: null }
  }
}

// The Asset view's picker reports the chosen Asset; route it into the filters.
function onSelectAsset(assetId) {
  filters.value = { ...filters.value, assetId }
}
</script>

<template>
  <div class="timeline-tab">
    <TimelineToolbar
      :filters="filters"
      :index="idxError ? null : index"
      @update:filters="v => filters = v"
    >
      <template v-if="!noSnapshotsEver && !showError" #actions>
        <ExportSeriesCsvButton
          :rows="series"
          :dimension="filters.dimension"
          :collection-id="props.collectionId"
          :collection-name="collectionName"
          :asset-name="chartedAssetName"
          :loading="loading"
        />
      </template>
    </TimelineToolbar>

    <Message v-if="showError" class="timeline-error" severity="error" :closable="false">
      Could not load Timeline data.
      <button class="retry-btn" @click="retry">
        Retry
      </button>
    </Message>

    <div class="timeline-body" :class="showsPanes ? 'timeline-body--panes' : 'sm-scrollbar-thin'">
      <template v-if="noSnapshotsEver">
        <div class="metric-card empty-card">
          <h2 class="metric-title">
            No snapshots captured yet.
          </h2>
          <p>
            The Metrics Snapshots Job captures one each time it runs (nightly by default).
          </p>
          <p v-if="isAdmin">
            Its schedule is managed in
            <router-link :to="{ name: 'admin-service-jobs' }">
              Service Jobs
            </router-link>.
          </p>
        </div>
      </template>

      <template v-else-if="noSnapshotsInRange">
        <div class="metric-card empty-card">
          <h2 class="metric-title">
            No snapshots in this range{{ labelFilterActive ? ' for the selected Labels' : '' }}.
          </h2>
          <p>
            Earliest snapshot available:
            <strong>{{ index?.earliestSnapshotAt ? new Date(index.earliestSnapshotAt).toLocaleDateString() : '—' }}</strong>
          </p>
          <button class="retry-btn" @click="resetRangeToYear">
            Show last year
          </button>
        </div>
      </template>

      <!-- The Asset view keeps its picker mounted and shows its own chart-area
           skeleton, so it is excluded from the full-view loading skeleton here. -->
      <template v-else-if="loading && !isAssetView">
        <div v-for="i in 4" :key="i" class="metric-card chart-card skeleton-card">
          <Skeleton height="200px" />
        </div>
      </template>

      <!-- After a failed request `series` still holds the previous request's rows,
           possibly of another view or Collection, so only the error is shown. -->
      <template v-else-if="!seriesError">
        <TimelineCollectionView v-if="filters.dimension === 'collection'" :series="series" />
        <!-- Keyed by Collection: each Collection gets a view of its own, which applies a focus once. -->
        <StigSeriesCharts
          v-else-if="filters.dimension === 'stig'"
          :key="props.collectionId"
          :series="series"
          :focus-key="filters.focus"
          @clear-focus="clearStigFocus"
        />
        <TimelineStigAssetView
          v-else
          :series="series"
          :asset-id="filters.assetId"
          :assets="assetRoster || []"
          :assets-loading="rosterLoading"
          :loading="loading"
          @select-asset="onSelectAsset"
        />
      </template>
    </div>
  </div>
</template>

<style scoped>
@import '../../CollectionMetrics/components/metrics.css';

/* The tab fills its TabPanel: the toolbar stays at the top and the body below
   it is the scroll area. */
.timeline-tab {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.timeline-error {
  flex-shrink: 0;
  margin: 0 0.5rem 12px 20px;
}
/* A one-column grid: content-height rows for the scrolling views, one
   full-height row for the pane views. */
.timeline-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  /* The right edge sits as close to the tab's edge as the other tabs' grids do. */
  padding: 0 0.5rem 20px 20px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 20px;
}
/* The pane views take the whole height and scroll their charts column themselves. */
.timeline-body--panes {
  grid-template-rows: minmax(0, 1fr);
  overflow: hidden;
  padding-bottom: 0;
}
.empty-card {
  text-align: center;
  padding: 32px;
}
.empty-card .metric-title { margin-bottom: 8px; }
.empty-card p { color: var(--color-text-dim); margin: 0 0 12px 0; }
.skeleton-card { min-height: 240px; }
.retry-btn {
  background: var(--color-background-light);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border-default);
  border-radius: 6px;
  padding: 6px 12px;
  cursor: pointer;
  font-family: inherit;
  font-size: var(--text-md);
}
.retry-btn:hover { background: var(--color-bg-hover-light, var(--color-background-subtle)); }

/* Narrow: the pane views stack (TimelinePaneLayout), so the body scrolls again. */
@media (max-width: 900px) {
  .timeline-body--panes {
    grid-template-rows: auto;
    overflow-y: auto;
    padding-bottom: 20px;
  }
}
</style>

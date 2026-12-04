<script setup>
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import { computed, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import bot2 from '../../../assets/bot2.svg'
import shieldGreenCheck from '../../../assets/shield-green-check.svg'
import LabelsRow from '../../../components/columns/LabelsRow.vue'
import ColumnToggle from '../../../components/common/ColumnToggle.vue'
import DensityControls from '../../../components/common/DensityControls.vue'
import EngineBadge from '../../../components/common/EngineBadge.vue'
import EngineIconCell from '../../../components/common/EngineIconCell.vue'
import GridFilterButton from '../../../components/common/GridFilterButton.vue'
import GridSearch from '../../../components/common/GridSearch.vue'
import GridToolbar from '../../../components/common/GridToolbar.vue'
import HighlightText from '../../../components/common/HighlightText.vue'
import ManualBadge from '../../../components/common/ManualBadge.vue'
import OverrideBadge from '../../../components/common/OverrideBadge.vue'
import { REVIEW_FILTER_OPTIONS } from '../../../components/common/reviewFilterOptions.js'
import ReviewTextCell from '../../../components/common/ReviewTextCell.vue'
import StatusBadge from '../../../components/common/StatusBadge.vue'
import StatusFooter from '../../../components/common/StatusFooter.vue'
import { useLinkTo } from '../../../router/links.js'
import { useColumnVisibility } from '../../../shared/composables/useColumnVisibility.js'
import { useGridDensity } from '../../../shared/composables/useGridDensity.js'
import { forgetGridSearch, useGridSearch } from '../../../shared/composables/useGridSearch.js'
import { useGridSort } from '../../../shared/composables/useGridSort.js'
import { durationToNow } from '../../../shared/lib.js'
import { getEngineDisplay } from '../../../shared/lib/checklistUtils.js'
import { compactTablePt } from '../../../shared/lib/dataTablePt.js'
import { capitalize, statusText } from '../../../shared/lib/exportCells.js'
import { statusSortValue, stigsSortValue } from '../../../shared/lib/gridSorts.js'
import { formatReviewDate } from '../../../shared/lib/reviewFormUtils.js'
import { rowHeightPx } from '../../../shared/lib/rowHeights.js'
import { assetReviewSearchKey } from '../../AssetReview/lib/assetReviewSearchKey.js'

const props = defineProps({
  rows: { type: Array, default: () => [] },
  isLoading: { type: Boolean, default: false },
  error: { type: [Object, null], default: null },
  selectedAggregated: { type: Object, default: null },
  statusCounts: {
    type: Object,
    default: () => ({ saved: 0, submitted: 0, rejected: 0, accepted: 0, manual: 0, engine: 0, override: 0 }),
  },
  // Map<labelId, { labelId, name, color }> from /collections/{id}/labels. Used to
  // decorate review rows (the reviews endpoint only returns assetLabelIds).
  labelMap: { type: Map, default: () => new Map() },
  collectionId: { type: [String, Number, null], default: null },
  // Used to disambiguate when a row's stigs[] has more than one entry — happens
  // under the cci aggregator in "All STIGs" mode where one CCI maps to rules
  // across multiple STIGs.
  selectedBenchmarkId: { type: [String, null], default: null },
})

const emit = defineEmits(['retry'])

const linkTo = useLinkTo()

const dataTableRef = ref(null)
// Highlights the clicked row; nothing else reads it
const selectedRow = ref(null)

// Row geometry lives in useGridDensity's table (same model as
// AggregatedFindingsGrid). lineClamp both sets the row height and drives the
// Detail/Comment -webkit-line-clamp, so the two can't drift.
const { itemSize: densityItemSize, gridStyle } = useGridDensity('findings-individual')

// Decorate each row with:
//   - labels: resolved {labelId,name,color} objects for LabelsRow (review payload
//             carries assetLabelIds only)
//   - _engineDisplay: precomputed manual/engine/override classification
//   - _statusLabel / _durationLabel / _tsFormatted: precomputed so per-row
//     template helpers don't recalculate on every virtual-scroll render
//   - _rowKey: composite — assetId alone isn't unique under the cci aggregator
//     because one CCI can map to multiple rules in different STIGs
const decoratedRows = computed(() => {
  return (props.rows ?? []).map((r) => {
    const ids = r.assetLabelIds ?? []
    const labels = ids.map(id => props.labelMap.get(id)).filter(Boolean)
    return {
      ...r,
      labels,
      _engineDisplay: getEngineDisplay(r),
      _statusLabel: (r.status?.label ?? r.status ?? '').toLowerCase(),
      _durationLabel: durationToNow(r.ts),
      _tsFormatted: formatReviewDate(r.ts),
      _rowKey: `${r.assetId}::${r.ruleId}`,
    }
  })
})

const TOGGLE_COLUMNS = [
  { field: 'assetName', header: 'Asset', locked: true },
  { field: 'ts', header: 'Last changed' },
  { field: 'stigs', header: 'STIGs' },
  { field: 'detail', header: 'Detail' },
  { field: 'comment', header: 'Comment' },
  { field: 'resultEngine', header: 'Engine' },
  { field: 'status', header: 'Status' },
  { field: 'username', header: 'Reviewer' },
]
const { toggleableColumns, selectedColumns, visibleFields } = useColumnVisibility(TOGGLE_COLUMNS, 'findingsIndividual.columns')

const stigIds = r => (r.stigs ?? []).map(s => s.benchmarkId)
// Search, Filter rules and sort are remembered for the session under this key
const stateKey = () => (props.collectionId ? `collection-findings:${props.collectionId}:reviews` : null)
// Labels show inside the asset cell, so they search whenever Asset is visible
const { term: searchTerm, hiddenSearch, filters: gridFilters, filteredRows, isFiltered, filterColumns, valueOptions, highlightTerm } = useGridSearch(decoratedRows, [
  { field: 'assetName', header: 'Asset' },
  { field: 'labels', header: 'Labels', filterValues: r => r.labels, multiple: true, shownWith: 'assetName' },
  { field: 'stigs', header: 'STIGs', filterValues: stigIds, multiple: true },
  { field: 'detail', header: 'Detail' },
  { field: 'comment', header: 'Comment' },
  { field: 'resultEngine', header: 'Engine', filterValues: r => capitalize(r._engineDisplay), optionComponent: REVIEW_FILTER_OPTIONS.engine },
  { field: 'status', header: 'Status', filterValues: r => statusText(r.status), optionComponent: REVIEW_FILTER_OPTIONS.status },
  { field: 'username', header: 'Reviewer', filterValues: r => r.username },
], { visibleFields, stateKey })
// Sorted by asset until the user sorts, as in the legacy client
const { sortField, sortOrder } = useGridSort(stateKey, { field: 'assetName' })

// itemSize must cover the tallest cell: a <tr>'s height is a minimum, so an
// over-tall cell grows the row past itemSize and drifts the virtual scroller's
// n × itemSize positioning. Text cells scale with lineClamp, but a labeled
// asset cell has a fixed need (2.2rem shield row + 0.15rem gap + labels row +
// cell padding), so floor the row height when labels are present. Label-free
// result sets keep the denser geometry floor.
const LABELED_ROW_MIN_PX = rowHeightPx('twoLine')
const itemSize = computed(() => {
  const hasLabels = decoratedRows.value.some(r => r.labels.length)
  return hasLabels ? Math.max(densityItemSize.value, LABELED_ROW_MIN_PX) : densityItemSize.value
})

// Prefer the STIG currently scoped in the parent; otherwise the first one the
// row reports. Multi-entry rows happen under the cci aggregator + "All STIGs".
function pickStigForRow(row) {
  const stigs = row.stigs ?? []
  if (props.selectedBenchmarkId) {
    const match = stigs.find(s => s.benchmarkId === props.selectedBenchmarkId)
    if (match) {
      return match
    }
  }
  return stigs[0] ?? null
}

function assetReviewTo(row) {
  const stig = pickStigForRow(row)
  if (!stig?.benchmarkId || !stig?.revisionStr || !props.collectionId) {
    return null
  }
  return linkTo({
    name: 'collection-asset-review',
    params: {
      collectionId: props.collectionId,
      assetId: row.assetId,
      benchmarkId: stig.benchmarkId,
      revisionStr: stig.revisionStr,
    },
    query: { ruleId: row.ruleId },
  })
}

// A finding opens Asset Review unfiltered, so the linked rule shows. navigate() cancels the click
// only when it navigates here, so a Ctrl-click (new tab) keeps this tab's filter.
function openReview(event, navigate, to) {
  navigate(event)
  if (event.defaultPrevented) {
    forgetGridSearch(assetReviewSearchKey(to.params))
  }
}

// Double-clicking a row opens the same Asset Review as its shield
const router = useRouter()

function onRowDblclick(event) {
  const to = assetReviewTo(event.data)
  if (to) {
    forgetGridSearch(assetReviewSearchKey(to.params))
    router.push(to)
  }
}

// Standard app table PT (compactTablePt) with two density-specific additions:
// rows are pinned to the density-driven height, and body cells are top-aligned
// with tight padding so short cells line up with multi-line Detail/Comment and
// the row-height math stays honest. The bodyCell override keeps compactTablePt's
// font size (later padding wins over the base's).
const baseTablePt = compactTablePt({ headerPadding: '0.4rem 0.5rem' })
const tablePt = {
  ...baseTablePt,
  tableContainer: { style: 'background: var(--p-datatable-row-background); height: 100%;' },
  table: { style: { tableLayout: 'fixed', width: '100%' } },
  bodyRow: { style: { height: 'var(--item-size)', overflow: 'hidden' } },
  column: {
    ...baseTablePt.column,
    // overflow: hidden clips over-tall cells at the cell level — a <tr> cannot
    // clip, and rows that outgrow itemSize desync the virtual scroller.
    bodyCell: { style: `${baseTablePt.column.bodyCell.style} padding: 0.15rem 0.5rem; vertical-align: top; overflow: hidden;` },
  },
}

// The one per-column PT every table in the app uses: a header border-right.
const borderPt = { headerCell: { style: 'border-right: 1px solid var(--color-border-default)' } }
const centerBorderPt = { ...borderPt, columnHeaderContent: { style: 'justify-content: center;' } }
</script>

<template>
  <div class="ind-grid-panel" :style="{ ...gridStyle, '--item-size': `${itemSize}px` }">
    <!-- Everything scrolls together: below __inner's min-width the whole stack
         (header, table, footer) scrolls horizontally as one unit. -->
    <div class="ind-grid-panel__inner">
      <header class="ind-grid-panel__header">
        <div class="ind-grid-panel__header-left">
          <span class="ind-grid-panel__title">
            <i class="pi pi-list-check ind-grid-panel__title-icon" />
            Individual Findings
          </span>
          <span v-if="selectedAggregated" class="ind-grid-panel__context">
            for {{ selectedAggregated.groupId ?? selectedAggregated.ruleId ?? selectedAggregated.cci }}
          </span>
        </div>
        <DensityControls grid-key="findings-individual" />
      </header>
      <GridToolbar v-if="selectedAggregated && !error">
        <GridSearch v-model="searchTerm" v-bind="hiddenSearch" label="Search reviews" placeholder="Search reviews..." />
        <template #end>
          <GridFilterButton v-model="gridFilters" :columns="filterColumns" :value-options="valueOptions" />
          <ColumnToggle v-model="selectedColumns" :columns="toggleableColumns" />
        </template>
      </GridToolbar>

      <div v-if="error" class="ind-grid-panel__error">
        <p>Couldn't load reviews.</p>
        <button type="button" class="ind-grid-panel__retry" @click="emit('retry')">
          Retry
        </button>
      </div>

      <div v-else-if="!selectedAggregated" class="ind-grid-empty">
        <i class="pi pi-arrow-left ind-grid-empty__hint-icon" />
        <span>Select a finding to view assets</span>
      </div>

      <div v-else class="table-container">
        <DataTable
          ref="dataTableRef"
          v-model:selection="selectedRow"
          v-model:sort-field="sortField"
          v-model:sort-order="sortOrder"
          selection-mode="single"
          meta-key-selection
          :value="filteredRows"
          :loading="isLoading"
          data-key="_rowKey"
          export-filename="Finding Details"
          scrollable
          scroll-height="flex"
          resizable-columns
          column-resize-mode="fit"
          :virtual-scroller-options="{ itemSize }"
          striped-rows
          class="ind-grid-panel__table"
          :pt="tablePt"
          @row-dblclick="onRowDblclick"
        >
          <Column field="assetName" header="Asset" sortable :style="{ width: '18rem', minWidth: '12rem' }" :pt="borderPt">
            <template #body="{ data }">
              <div class="asset-cell">
                <div class="asset-cell__name-row">
                  <div class="asset-cell__name" :title="data.assetName">
                    <HighlightText :text="data.assetName" :term="highlightTerm('assetName')" />
                  </div>
                  <RouterLink v-if="assetReviewTo(data)" v-slot="{ href, navigate, route }" :to="assetReviewTo(data)" custom>
                    <a :href="href" class="shield-action" title="Open Asset Review" @click.stop="openReview($event, navigate, route)">
                      <img :src="shieldGreenCheck" width="14" height="14" alt="Review">
                    </a>
                  </RouterLink>
                </div>
                <LabelsRow v-if="data.labels?.length" :labels="data.labels" :search-term="highlightTerm('labels')" compact />
              </div>
            </template>
          </Column>
          <!-- Export-only columns: labels render inside the Asset cell, and the rule
               varies per row under the CCI aggregator. -->
          <Column field="labels" header="Labels" hidden />
          <Column field="ruleId" header="Rule" hidden />
          <Column v-if="visibleFields.has('ts')" field="ts" export-header="Last changed" sortable :style="{ width: '4.5rem', minWidth: '4.5rem', textAlign: 'center' }" :pt="centerBorderPt">
            <template #header>
              <i class="pi pi-clock" title="Last action" />
            </template>
            <template #body="{ data }">
              <span class="dim-value" :title="data._tsFormatted">{{ data._durationLabel }}</span>
            </template>
          </Column>
          <Column v-if="visibleFields.has('stigs')" header="STIGs" field="stigs" sortable :sort-field="stigsSortValue" :style="{ width: '14rem', minWidth: '11rem' }" :pt="borderPt">
            <template #body="{ data }">
              <span class="cell-text cell-text--clamped" :title="(data.stigs ?? []).map(s => s.benchmarkId).join(', ')"><HighlightText :text="(data.stigs ?? []).map(s => s.benchmarkId).join(', ') || '—'" :term="highlightTerm('stigs')" /></span>
            </template>
          </Column>
          <Column v-if="visibleFields.has('detail')" field="detail" header="Detail" sortable :style="{ minWidth: '12rem' }" :pt="borderPt">
            <template #body="{ data }">
              <ReviewTextCell :text="data.detail" :term="highlightTerm('detail')" placeholder="—" />
            </template>
          </Column>
          <Column v-if="visibleFields.has('comment')" field="comment" header="Comment" sortable :style="{ minWidth: '12rem' }" :pt="borderPt">
            <template #body="{ data }">
              <ReviewTextCell :text="data.comment" :term="highlightTerm('comment')" placeholder="—" />
            </template>
          </Column>
          <Column v-if="visibleFields.has('resultEngine')" field="resultEngine" export-header="Engine" sort-field="resultEngine.product" sortable :pt="centerBorderPt" :style="{ width: '2.8rem', minWidth: '2.8rem', textAlign: 'center' }">
            <template #header>
              <img :src="bot2" alt="" class="engine-header-icon" title="Result engine">
            </template>
            <template #body="{ data }">
              <EngineIconCell :display="data._engineDisplay" />
            </template>
          </Column>
          <Column v-if="visibleFields.has('status')" header="Status" field="status" sortable :sort-field="statusSortValue" :style="{ width: '5.5rem', minWidth: '5.5rem', textAlign: 'center' }" :pt="centerBorderPt">
            <template #body="{ data }">
              <StatusBadge :status="data._statusLabel" />
            </template>
          </Column>
          <Column v-if="visibleFields.has('username')" field="username" header="Reviewer" sortable :style="{ width: '8rem', minWidth: '7rem' }" :pt="borderPt">
            <template #body="{ data }">
              <span :title="data.username"><HighlightText :text="data.username || '—'" :term="highlightTerm('username')" /></span>
            </template>
          </Column>

          <template #empty>
            <div v-if="isFiltered && rows.length" class="ind-grid-no-match">
              No reviews match the current search and filters.
            </div>
          </template>

          <template #footer>
            <StatusFooter
              :dt="dataTableRef"
              :metrics="[]"
              :total-count="rows.length"
              :filtered-count="isFiltered ? filteredRows.length : null"
              total-label="reviews"
              :show-refresh="true"
              :show-export="true"
              @refresh="emit('retry')"
            >
              <template #right-extra>
                <span class="status-cluster">
                  <span class="status-cluster__group" title="Engine attribution">
                    <ManualBadge :count="statusCounts.manual" />
                    <EngineBadge :count="statusCounts.engine" />
                    <OverrideBadge :count="statusCounts.override" />
                  </span>
                  <span class="status-cluster__divider">|</span>
                  <span class="status-cluster__group" title="Submission status">
                    <StatusBadge status="saved" :count="statusCounts.saved" />
                    <StatusBadge status="submitted" :count="statusCounts.submitted" />
                    <StatusBadge status="rejected" :count="statusCounts.rejected" />
                    <StatusBadge status="accepted" :count="statusCounts.accepted" />
                  </span>
                </span>
              </template>
            </StatusFooter>
          </template>
        </DataTable>
      </div>
    </div>
  </div>
</template>

<style scoped>
.ind-grid-panel {
  height: 100%;
  overflow-x: auto;
  overflow-y: hidden;
  background: var(--color-background-dark);
  border: 1px solid var(--color-border-default);
  border-radius: 6px;
}

/* The scrollable content. It never shrinks below min-width; once the panel is
   narrower, the panel's overflow-x scrolls this whole stack — header, table,
   and footer — together as one unit. The floor has two jobs under the table's
   fixed layout: stay above the fixed-width columns' 52.8rem sum so the table
   can never overflow into its own horizontal scrollbar, and reserve ~7rem each
   for Detail and Comment — fixed layout ignores cell min-width (the columns'
   minWidths are column-resize floors only), so this is what keeps them from
   collapsing to slivers. */
.ind-grid-panel__inner {
  height: 100%;
  min-width: 67rem;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.ind-grid-panel__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.5rem 0.75rem;
  padding: 0.5rem 0.75rem;
  background: var(--color-background-dark);
  border-bottom: 1px solid var(--color-border-default);
  flex-shrink: 0;
}

.ind-grid-panel__header-left {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.ind-grid-panel__title {
  display: inline-flex;
  align-items: center;
  margin: 0;
  font-size: var(--text-lg);
  font-weight: 700;
  color: var(--color-text-bright);
  letter-spacing: 0.02em;
  white-space: nowrap;
}

.ind-grid-panel__title-icon {
  color: var(--color-primary-highlight);
  margin-right: 0.35rem;
}

.ind-grid-panel__context {
  font-size: var(--text-lg);
  color: var(--color-text-dim);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.table-container {
  flex: 1;
  min-height: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  user-select: none;
}

.ind-grid-panel__error {
  padding: 1rem;
  text-align: center;
  color: var(--color-text-error);
  font-size: var(--text-md);
}

.ind-grid-panel__retry {
  margin-top: 0.5rem;
  background: var(--color-background-light);
  color: var(--color-text-primary);
  border: 1px solid var(--color-border-default);
  border-radius: 3px;
  padding: 0.2rem 0.6rem;
  cursor: pointer;
}

.ind-grid-panel__table {
  flex: 1;
  min-height: 0;
}

.ind-grid-no-match {
  padding: 3rem;
  text-align: center;
  color: var(--color-text-dim);
}

.ind-grid-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.5rem;
  color: var(--color-text-dim);
  font-size: var(--text-md);
  padding: 2rem;
}

.ind-grid-empty__hint-icon {
  color: var(--color-primary-highlight);
}

.dim-value {
  color: var(--color-text-dim);
}

/* Size and line height come from the grid geometry (useGridDensity textSize),
   so N clamped lines fill exactly N rows. */
.cell-text {
  font-size: var(--cell-font-size);
  line-height: var(--cell-line-height, 1.3);
  color: var(--color-text-primary);
}

.cell-text--clamped {
  display: -webkit-box;
  line-clamp: var(--line-clamp, 1);
  -webkit-line-clamp: var(--line-clamp, 1);
  -webkit-box-orient: vertical;
  overflow: hidden;
  width: 100%;
  min-width: 0;
  white-space: normal;
  overflow-wrap: anywhere;
  word-break: break-word;
}

.asset-cell {
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
  min-width: 0;
}

.asset-cell__name-row {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  min-width: 0;
}

.asset-cell__name {
  flex: 1;
  min-width: 0;
  color: var(--color-text-bright);
  font-weight: 500;
  font-size: var(--text-md);
  /* Pin to 1 line so the asset cell is constant-height regardless of density.
     Detail / Comment are the only growth driver — keeps the linear itemSize
     math honest. Long names truncate; full name in the title attribute. */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.shield-action {
  width: 2.2rem;
  height: 2.2rem;
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 4px;
  cursor: pointer;
  text-decoration: none;
  opacity: 0.5;
  transition: opacity 0.15s, transform 0.15s, background-color 0.15s;
}

.shield-action:hover {
  opacity: 1;
  transform: scale(1.2);
  background-color: var(--color-button-hover-bg);
}

.shield-action img {
  pointer-events: none;
}

/* Sizes the <img> root of <EngineIconCell> in the engine column. EngineIconCell
   has no styles of its own — Vue scoped-CSS data-attr propagation makes this
   rule apply to the child component's root <img>. */
.engine-icon {
  width: 1.1rem;
  height: 1.1rem;
  display: inline-block;
  vertical-align: middle;
}

.engine-header-icon {
  width: 1.1rem;
  height: 1.1rem;
  display: inline-block;
  vertical-align: middle;
  opacity: 0.85;
}

.status-cluster {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.status-cluster__group {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.status-cluster__divider {
  color: var(--color-border-default);
}
</style>

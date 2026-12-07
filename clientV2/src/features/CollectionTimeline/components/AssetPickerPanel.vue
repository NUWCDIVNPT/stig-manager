<script setup>
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import { computed } from 'vue'
import CountColumn from '../../../components/columns/CountColumn.vue'
import LabelsRow from '../../../components/columns/LabelsRow.vue'
import GridFilterButton from '../../../components/common/GridFilterButton.vue'
import GridSearch from '../../../components/common/GridSearch.vue'
import GridToolbar from '../../../components/common/GridToolbar.vue'
import HighlightText from '../../../components/common/HighlightText.vue'
import StatusFooter from '../../../components/common/StatusFooter.vue'
import { useGridSearch } from '../../../shared/composables/useGridSearch.js'
import { rowHeightPx } from '../../../shared/lib/rowHeights.js'

const props = defineProps({
  // The Asset roster (useAssetRoster):
  // [{ assetId, name, labels: [{ labelId, name, color }], stigCount, benchmarkIds }].
  assets: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
  selectedAssetId: { type: String, default: null },
})
const emit = defineEmits(['select'])

const ROW_HEIGHT = rowHeightPx('dense')

const {
  term: searchTerm,
  filters: gridFilters,
  filteredRows,
  isFiltered,
  filterColumns,
  valueOptions,
  highlightTerm,
} = useGridSearch(() => props.assets, [
  { field: 'name', header: 'Asset' },
  { field: 'labels', header: 'Labels', filterValues: r => r.labels, multiple: true },
  { field: 'benchmarkIds', header: 'STIG', filterValues: r => r.benchmarkIds, multiple: true, quickSearch: false, shownWith: 'stigCount' },
])

// The chosen Asset's row. Looked up in the whole roster, so the choice
// outlives a filter that hides its row.
const selectedRow = computed(() =>
  props.selectedAssetId == null
    ? null
    : props.assets.find(a => a.assetId === props.selectedAssetId) ?? null,
)

// One Asset is always charted once chosen, so a click picks a row and never
// clears the choice.
function onSelection(row) {
  if (row) {
    emit('select', row.assetId)
  }
}

const borderPt = { headerCell: { style: 'border-right: 1px solid var(--color-border-default)' } }
const tablePt = { footer: { style: 'padding: 0; border: none;' } }
const cellStyle = 'height: var(--item-size); padding: 0 0.5rem; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;'
</script>

<template>
  <aside class="asset-picker">
    <GridToolbar>
      <GridSearch v-model="searchTerm" label="Search Assets" placeholder="Search Assets..." />
      <template #end>
        <GridFilterButton v-model="gridFilters" :columns="filterColumns" :value-options="valueOptions" />
      </template>
    </GridToolbar>

    <DataTable
      :selection="selectedRow"
      :value="filteredRows"
      data-key="assetId"
      selection-mode="single"
      :loading="loading"
      scrollable
      scroll-height="flex"
      resizable-columns
      column-resize-mode="fit"
      :virtual-scroller-options="{ itemSize: ROW_HEIGHT, delay: 0 }"
      :style="{ '--item-size': `${ROW_HEIGHT}px` }"
      class="asset-picker-table"
      :table-style="{ 'table-layout': 'fixed' }"
      :pt="tablePt"
      @update:selection="onSelection"
    >
      <template #empty>
        {{ isFiltered && assets.length ? 'No Assets match the search.' : 'No Assets with STIGs assigned.' }}
      </template>

      <Column field="name" header="Asset" sortable :pt="borderPt" :style="`width: 12rem; ${cellStyle}`">
        <template #body="{ data }">
          <HighlightText :text="data.name" :term="highlightTerm('name')" />
        </template>
      </Column>

      <Column field="labels" header="Labels" sortable :pt="borderPt" :style="`width: 14rem; ${cellStyle}`">
        <template #body="{ data }">
          <LabelsRow :labels="data.labels" :search-term="highlightTerm('labels')" compact />
        </template>
      </Column>

      <CountColumn
        key="stigCount"
        field="stigCount"
        header="STIGs"
        :tooltip-values="r => r.benchmarkIds"
        sortable
        header-class="metric-col"
        body-class="metric-col"
        :style="`width: 4rem; ${cellStyle}`"
      />

      <template #footer>
        <StatusFooter
          :show-refresh="false"
          :show-export="false"
          :total-count="assets.length"
          :filtered-count="isFiltered ? filteredRows.length : null"
          total-label="Assets"
        />
      </template>
    </DataTable>
  </aside>
</template>

<style scoped>
.asset-picker {
  width: 36rem;
  /* Fills the side column of TimelinePaneLayout. */
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--color-border-default);
  border-radius: 4px;
  overflow: hidden;
}

.asset-picker-table {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
}

/* A click anywhere on a row picks that Asset. */
.asset-picker-table :deep(.p-datatable-tbody > tr) {
  cursor: pointer;
}

:deep(th.metric-col .p-datatable-column-header-content) {
  justify-content: center;
}

:deep(td.metric-col) {
  text-align: center;
}

@media (max-width: 900px) {
  .asset-picker {
    width: 100%;
    flex: none;
    height: 30rem;
  }
}
</style>

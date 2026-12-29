<script setup>
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import { computed, ref, watch } from 'vue'
import GridFilterButton from '../../../../components/common/GridFilterButton.vue'
import StatusFooter from '../../../../components/common/StatusFooter.vue'
import { useGridSearch } from '../../../../shared/composables/useGridSearch.js'
import { formatBytes } from '../../../../shared/lib.js'
import { compactTablePt } from '../../../../shared/lib/dataTablePt.js'
import { rowHeightPx } from '../../../../shared/lib/rowHeights.js'
import { useFollowRow } from '../composables/useFollowRow.js'
import { ROW_STATUS } from '../lib/stigImportStatus.js'
import { useStigImportStore } from '../stores/stigImportStore.js'

const ROW_HEIGHT = rowHeightPx('compact')

const { state, isActive, removeFile, clearFiles } = useStigImportStore()

const { filters, filteredRows, isFiltered, filterColumns, valueOptions } = useGridSearch(() => state.rows, [
  { field: 'status', header: 'Status', filterValues: row => ROW_STATUS[row.status].label },
  { field: 'filename', header: 'File' },
  { field: 'source', header: 'Source', filterValues: row => row.source },
  { field: 'message', header: 'Result' },
])

// Picked files only: XMLs unpacked from a zip carry no size
const totalSize = computed(() => {
  const bytes = state.rows.reduce((sum, row) => sum + (row.size ?? 0), 0)
  return bytes ? formatBytes(bytes) : ''
})

// ── Keep the file being processed in view ────────────────────────────────────
const dataTableRef = ref(null)
const { followRow } = useFollowRow(
  () => dataTableRef.value?.getVirtualScrollerRef?.()?.$el ?? null,
  { itemSize: ROW_HEIGHT },
)

// Files are processed top to bottom, so the last one started is the current one
const currentIndex = computed(() => Math.max(0, filteredRows.value.findLastIndex(row => row.status !== 'pending')))

watch([currentIndex, () => filteredRows.value.length], () => {
  if (isActive.value) {
    followRow(currentIndex.value)
  }
})

const tablePt = compactTablePt()
const borderPt = { headerCell: { style: 'border-right: 1px solid var(--color-border-default)' } }
</script>

<template>
  <div class="table-container">
    <div class="table-toolbar">
      <span class="table-toolbar__title">Files</span>
      <span class="table-toolbar__end">
        <GridFilterButton v-model="filters" :columns="filterColumns" :value-options="valueOptions" />
        <button v-if="state.phase === 'pick'" class="table-toolbar__clear" type="button" @click="clearFiles">
          Clear all
        </button>
      </span>
    </div>
    <DataTable
      ref="dataTableRef"
      :value="filteredRows"
      data-key="id"
      scrollable
      scroll-height="flex"
      :virtual-scroller-options="{ itemSize: ROW_HEIGHT }"
      class="flex-fill"
      :pt="tablePt"
    >
      <template #empty>
        No matching files.
      </template>

      <Column field="status" header="Status" :pt="borderPt" style="width: 15%; white-space: nowrap;">
        <template #body="{ data }">
          <span class="status-cell" :style="{ color: ROW_STATUS[data.status].color }">
            <i :class="ROW_STATUS[data.status].icon" />
            {{ ROW_STATUS[data.status].label }}
          </span>
        </template>
      </Column>

      <Column field="filename" header="File" :pt="borderPt" style="width: 32%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;">
        <template #body="{ data }">
          <span :title="data.filename">{{ data.filename }}</span>
        </template>
      </Column>

      <Column field="source" header="Source" :pt="borderPt" style="width: 20%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;">
        <template #body="{ data }">
          <span class="dim-value" :title="data.source">{{ data.source || '—' }}</span>
        </template>
      </Column>

      <Column field="message" header="Result" :pt="borderPt" style="width: 28%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;">
        <template #body="{ data }">
          <span
            :class="data.status === 'failed' ? 'result-error' : 'dim-value'"
            :title="data.detail || data.message"
          >{{ data.message || '—' }}</span>
        </template>
      </Column>

      <Column v-if="state.phase === 'pick'" :exportable="false" style="width: 5%; text-align: center;">
        <template #body="{ data }">
          <button class="row-remove" type="button" title="Remove file" @click="removeFile(data.id)">
            <i class="pi pi-times" />
          </button>
        </template>
      </Column>

      <template #footer>
        <StatusFooter
          :dt="dataTableRef"
          :show-refresh="false"
          :show-export="false"
          :total-count="state.rows.length"
          :filtered-count="isFiltered ? filteredRows.length : null"
          total-label="files"
          total-icon="pi pi-file"
        >
          <template #right-extra>
            <span class="table-footer__size" title="Total size of the picked files">{{ totalSize }}</span>
          </template>
        </StatusFooter>
      </template>
    </DataTable>
  </div>
</template>

<style scoped>
.table-container {
  flex: 1;
  min-height: 0;
  border: 1px solid var(--color-border-default);
  border-radius: 4px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.flex-fill {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  display: flex;
  flex-direction: column;
}

.table-toolbar {
  --checklist-control-height: 1.9rem;
  display: flex;
  align-items: center;
  gap: 0.6rem;
  padding: 0.35rem 0.5rem 0.35rem 1rem;
  background: var(--color-background-subtle);
  border-bottom: 1px solid var(--color-border-default);
  flex-shrink: 0;
}

.table-toolbar__title {
  font-size: var(--text-md);
  font-weight: 700;
  color: var(--color-text-bright);
}

.table-footer__size {
  font-size: var(--text-md);
  color: var(--color-text-dim);
  white-space: nowrap;
}

.table-toolbar__end {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.table-toolbar__clear {
  background: none;
  border: none;
  cursor: pointer;
  padding: 0.15rem 0.4rem;
  font-size: var(--text-md);
  color: var(--color-text-dim);
  border-radius: 4px;
  transition: color 0.1s, background 0.1s;
}

.table-toolbar__clear:hover {
  color: var(--color-action-red);
  background: color-mix(in srgb, var(--color-action-red) 10%, transparent);
}

.status-cell {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  white-space: nowrap;
}

.dim-value {
  color: var(--color-text-dim);
}

.result-error {
  color: color-mix(in srgb, var(--color-action-red) 80%, var(--color-text-primary));
}

.row-remove {
  background: none;
  border: none;
  cursor: pointer;
  padding: 0.15rem;
  color: var(--color-text-dim);
  border-radius: 4px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: color 0.1s, background 0.1s;
}

.row-remove:hover {
  color: var(--color-action-red);
  background: color-mix(in srgb, var(--color-action-red) 10%, transparent);
}
</style>

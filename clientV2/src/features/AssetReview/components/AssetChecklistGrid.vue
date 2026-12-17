<script setup>
import { computed, ref, toRefs, watch } from 'vue'
import { useRoute } from 'vue-router'

import ReviewEditPopover from '../../../components/common/ReviewEditPopover.vue'
import { REVIEW_FILTER_OPTIONS } from '../../../components/common/reviewFilterOptions.js'
import { fetchReview, patchReview, putReview } from '../../../shared/api/reviewsApi.js'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { useColumnVisibility } from '../../../shared/composables/useColumnVisibility.js'
import { useGridDensity } from '../../../shared/composables/useGridDensity.js'
import { useGridSearch } from '../../../shared/composables/useGridSearch.js'
import { getEngineDisplay, getResultDisplay } from '../../../shared/lib/checklistUtils.js'
import { capitalize, catLabel, statusText } from '../../../shared/lib/exportCells.js'
import { statusPayloadForAction } from '../../../shared/lib/reviewFormUtils.js'
import { useBulkReviewStatus } from '../composables/useBulkReviewStatus.js'
import { checklistRowKey } from '../lib/checklistRowKey.js'
import AssetChecklistGridHeader from './AssetChecklistGridHeader.vue'
import AssetChecklistGridTable from './AssetChecklistGridTable.vue'
import BulkStatusConfirmModal from './BulkStatusConfirmModal.vue'

const props = defineProps({
  gridData: {
    type: Array,
    default: () => [],
  },
  isChecklistLoading: {
    type: Boolean,
    default: false,
  },
  selectedRow: {
    type: Object,
    default: null,
  },
  asset: {
    type: Object,
    default: null,
  },
  revisionInfo: {
    type: Object,
    default: null,
  },
  accessMode: {
    type: String,
    default: 'r',
  },
  // Takes a row, or null to clear
  selectRow: {
    type: Function,
    required: true,
  },
  ruleLookupMap: {
    type: Object,
    default: () => new Map(),
  },
  fieldSettings: {
    type: Object,
    default: null,
  },
  canAccept: {
    type: Boolean,
    default: false,
  },
  collectionId: {
    type: String,
    default: null,
  },
  assetId: {
    type: [String, Number],
    default: null,
  },
  // Remembers the search, Filter rules and sort for the session under this key (useGridSearch stateKey)
  stateKey: {
    type: String,
    default: null,
  },
  // Rows from every STIG on the asset, each with its own benchmarkId, revisionStr and access
  allStigs: {
    type: Boolean,
    default: false,
  },
})

const emit = defineEmits(['review-saved', 'review-loaded', 'refresh'])

const { selectRow } = props

const {
  gridData,
  isChecklistLoading: isLoading,
  selectedRow,
  asset,
  revisionInfo,
  accessMode,
  ruleLookupMap,
  fieldSettings,
  canAccept,
  collectionId,
  assetId,
} = toRefs(props)

const {
  visibleRows,
  submitPlan,
  acceptPlan,
  isApplying,
  applySubmit,
  applyAccept,
} = useBulkReviewStatus({
  collectionId,
  assetId,
  fieldSettings,
  onApplied: () => emit('refresh'),
})

const TOGGLEABLE_COLUMNS = [
  { field: 'groupId', header: 'Group' },
  { field: 'ruleId', header: 'Rule Id', defaultHidden: true },
  { field: 'ruleTitle', header: 'Rule Title' },
  { field: 'groupTitle', header: 'Group Title', defaultHidden: true },
  { field: 'detail', header: 'Detail' },
  { field: 'comment', header: 'Comment' },
  { field: 'touchTs', icon: 'pi pi-clock' },
]

// Group/Rule Display menu presets; each sets only these four columns
const DISPLAY_PRESETS = {
  groupRule: { groupId: true, ruleId: false, ruleTitle: true, groupTitle: false },
  groupGroup: { groupId: true, ruleId: false, ruleTitle: false, groupTitle: true },
  ruleRule: { groupId: false, ruleId: true, ruleTitle: true, groupTitle: false },
}

// All STIGs hides Group by default to make room for its STIG column, so its choices are saved apart
const toggleableColumns = computed(() => props.allStigs
  ? TOGGLEABLE_COLUMNS.map(c => c.field === 'groupId' ? { ...c, defaultHidden: true } : c)
  : TOGGLEABLE_COLUMNS)

const { selectedColumns, visibleFields: shownFields, setShown } = useColumnVisibility(
  toggleableColumns,
  () => props.allStigs ? 'assetChecklistGrid.allStigs.columns' : 'assetChecklistGrid.columns',
)

const activePreset = computed(() => Object.keys(DISPLAY_PRESETS).find(key =>
  Object.entries(DISPLAY_PRESETS[key]).every(([field, shown]) => shownFields.value.has(field) === shown),
) ?? null)

const visibleFields = computed(() => new Set([
  ...(props.allStigs ? ['benchmarkId'] : []),
  'severity',
  'result',
  'resultEngine',
  'status',
  ...shownFields.value,
]))

// Quick search starts out covering the text columns whether shown or not.
// Listed in grid column order, which is the order of the Filter button's menu.
const { term: searchFilter, hiddenSearch, filters: gridFilters, filteredRows, isFiltered, filterColumns, valueOptions, highlightTerm } = useGridSearch(() => props.gridData, () => [
  ...(props.allStigs ? [{ field: 'benchmarkId', header: 'STIG', filterValues: r => r.benchmarkId }] : []),
  { field: 'severity', header: 'CAT', filterValues: r => catLabel(r.severity), quickSearch: false, optionComponent: REVIEW_FILTER_OPTIONS.cat },
  { field: 'groupId', header: 'Group' },
  { field: 'ruleId', header: 'Rule Id' },
  { field: 'ruleTitle', header: 'Rule Title' },
  { field: 'groupTitle', header: 'Group Title' },
  { field: 'result', header: 'Result', filterValues: r => getResultDisplay(r.result), quickSearch: false, optionComponent: REVIEW_FILTER_OPTIONS.result },
  { field: 'detail', header: 'Detail' },
  { field: 'comment', header: 'Comment' },
  { field: 'resultEngine', header: 'Engine', filterValues: r => capitalize(getEngineDisplay(r)), quickSearch: false, optionComponent: REVIEW_FILTER_OPTIONS.engine },
  { field: 'engineInfo', header: 'Engine product', shownWith: 'resultEngine', filterValues: r => r.resultEngine?.product, searchText: r => [r.resultEngine?.product, r.resultEngine?.type, r.resultEngine?.version].filter(Boolean).join(' ') },
  { field: 'status', header: 'Status', filterValues: r => statusText(r.status), quickSearch: false, optionComponent: REVIEW_FILTER_OPTIONS.status },
], { visibleFields, searchHidden: true, stateKey: () => props.stateKey })

// Bulk submit/accept act on the rows left after search and filters
watch(filteredRows, (rows) => {
  visibleRows.value = rows
}, { immediate: true })

const pendingAction = ref(null)

const confirmVisible = computed({
  get: () => pendingAction.value !== null,
  set: (open) => {
    if (!open) {
      pendingAction.value = null
    }
  },
})

const activePlan = computed(() => {
  if (pendingAction.value === 'submit') {
    return submitPlan.value
  }
  if (pendingAction.value === 'accept') {
    return acceptPlan.value
  }
  return null
})

const activeSkipLines = computed(() => activePlan.value?.skipLines ?? [])

// The batch ends in a checklist reload, as Refresh does (see onRefresh).
function onBulkAction(action) {
  if (blockIfUnsaved()) {
    return
  }
  pendingAction.value = action
}

async function onConfirmBulk() {
  const action = pendingAction.value
  if (action === 'submit') {
    await applySubmit()
  }
  else if (action === 'accept') {
    await applyAccept()
  }
  pendingAction.value = null
}

// What the header's access badge describes: each STIG left after search and filters on All STIGs, else the one STIG.
// Empty while loading, on an asset with no STIGs, or when All STIGs' search matches nothing.
// All STIGs also lists these in the jump menu, so they run A to Z, as the STIG column sorts ascending.
const stigAccess = computed(() => {
  if (props.allStigs) {
    return [...new Map(filteredRows.value.map(row => [row.benchmarkId, row])).values()]
      .sort((a, b) => a.benchmarkId.localeCompare(b.benchmarkId, undefined, { numeric: true }))
  }
  return gridData.value.length ? [{ access: accessMode.value }] : []
})

// Counts every loaded STIG, so the header's count holds still while searching and filtering
const stigCount = computed(() => props.allStigs ? new Set(gridData.value.map(row => row.benchmarkId)).size : 0)

const isSameRow = (a, b) => !!a && !!b && checklistRowKey(a) === checklistRowKey(b)

const reviewEditPopover = ref()
const gridTable = ref()
const editingRow = ref(null)

const currentReview = computed(() => (editingRow.value && ruleLookupMap.value.get(checklistRowKey(editingRow.value))) ?? null)

const { isLoading: isSavingReview, error: saveError, execute: executeSaveReview } = useAsyncState(
  async ({ ruleId, result, detail, comment, status }) => {
    const row = gridData.value.find(r => r.ruleId === ruleId)
    const resultChanged = row ? result !== row.result : true
    const body = {
      result,
      detail: detail ?? '',
      comment: comment ?? '',
      resultEngine: resultChanged ? null : (row?.resultEngine ?? null),
      status: status || 'saved',
    }
    const saved = await putReview(collectionId.value, assetId.value, ruleId, body)
    emit('review-saved', { ...saved, ruleId })
    return saved
  },
  // The popover stays open and shows a failed save inline.
  { immediate: false, onError: null },
)

const { isLoading: isSavingStatus, execute: executeSaveStatus } = useAsyncState(
  async ({ ruleId, actionType }) => {
    const status = statusPayloadForAction(actionType)
    if (status === null) { return null }
    const saved = await patchReview(collectionId.value, assetId.value, ruleId, { status })
    emit('review-saved', { ...saved, ruleId })
    return saved
  },
  { immediate: false },
)

const isSaving = computed(() => isSavingReview.value || isSavingStatus.value)

function onPopoverSave(payload) {
  if (!editingRow.value) { return }
  executeSaveReview({
    ruleId: payload.ruleId,
    result: payload.result,
    detail: payload.detail,
    comment: payload.comment,
    status: payload.status,
  })
}

function onPopoverStatusAction(payload) {
  if (!editingRow.value) { return }
  executeSaveStatus({ ruleId: payload.ruleId, actionType: payload.actionType })
}

const route = useRoute()

// CSV export basename, matching the legacy client's `${assetName}-${benchmarkId}`.
const exportFilename = computed(() =>
  `${props.asset?.name ?? 'asset'}-${props.allStigs ? 'all-stigs' : route.params.benchmarkId}`,
)

const { itemSize, gridStyle } = useGridDensity('asset-review-checklist')

watch([
  () => route.params.collectionId,
  () => route.params.assetId,
  () => route.params.benchmarkId,
  () => route.params.revisionStr,
], () => {
  // The router reuses this component across assets, so an open row editor
  // (and any unsaved edits in it) would otherwise carry over to the new asset.
  if (editingRow.value) {
    reviewEditPopover.value?.hide()
    editingRow.value = null
  }
})

// The checklist endpoint carries no reviewer or status user, so the first time
// a reviewed row is opened, fetch the full review and merge it into the row.
async function hydrateReview(rowData) {
  if (!rowData.result || rowData.username) {
    return
  }
  try {
    const review = await fetchReview(collectionId.value, assetId.value, rowData.ruleId)
    emit('review-loaded', { ...review, ruleId: rowData.ruleId })
  }
  catch {
    // Attribution is informational; the popover still works from checklist data.
  }
}

function openRowEditor(event, rowData) {
  const sameRow = isSameRow(editingRow.value, rowData)
  editingRow.value = rowData
  if (!sameRow) {
    hydrateReview(rowData)
  }
  reviewEditPopover.value.openForRow(event, sameRow)
}

const scrollLocked = computed(() => !!editingRow.value && (!!reviewEditPopover.value?.isDirty || isSaving.value))

// True when the open review must not be left yet: a save is in flight, or the
// form has unsaved edits, which also raises the popover's warning. Submit and
// Accept close the popover first, so moving on doesn't wait for them.
function blockIfUnsaved() {
  if (editingRow.value && isSaving.value) {
    return true
  }
  if (reviewEditPopover.value?.isDirty) {
    reviewEditPopover.value.triggerUnsavedWarning()
    return true
  }
  return false
}

defineExpose({ blockIfUnsaved })

function onGridWheel(event) {
  if (scrollLocked.value) {
    event.preventDefault()
  }
}

// A failed reload replaces the grid with an error, taking the open editor with it.
function onRefresh() {
  if (!blockIfUnsaved()) {
    emit('refresh')
  }
}

function onGridScroll() {
  if (!editingRow.value || blockIfUnsaved()) {
    return
  }
  reviewEditPopover.value?.hide()
}

watch([() => gridData.value, () => isLoading.value], ([data, loading]) => {
  if (!data?.length) {
    // An empty grid while a checklist loads (e.g. switching asset) keeps the selection, so ?ruleId survives
    if (!loading) {
      selectRow(null)
    }
    return
  }

  // Only a rule the search and filters show stays selected (any rule, if they hide all), so a
  // filter carried over from the asset's other STIGs isn't hiding the selection. Else the top row as sorted.
  const shown = filteredRows.value.length ? filteredRows.value : data
  if (!shown.some(r => isSameRow(r, selectedRow.value))) {
    selectRow(gridTable.value?.shownRows()[0] ?? shown[0])
  }

  if (currentReview.value) {
    editingRow.value = currentReview.value
  }
}, { flush: 'post' }) // after the table renders the new rows, so its sorted order is current

function guardUnsaved(targetRow) {
  return isSameRow(editingRow.value, targetRow) || !blockIfUnsaved()
}

function onSelectionChange(newRow) {
  if (!newRow) {
    return
  }
  if (!guardUnsaved(newRow)) {
    return
  }
  selectRow(newRow)
}

// Defined here because an inline arrow in the template would re-render the header whenever the grid renders
const stigInView = () => gridTable.value.stigInView()

async function onJumpToStig(benchmarkId) {
  if (blockIfUnsaved()) {
    return
  }
  reviewEditPopover.value?.hide()
  const row = await gridTable.value.jumpToStig(benchmarkId)
  if (row) {
    selectRow(row)
  }
}

function onRowClick(event) {
  event.originalEvent?.stopPropagation()
  if (!guardUnsaved(event.data)) {
    return
  }
  selectRow(event.data)
  openRowEditor(event.originalEvent || event, event.data)
}
</script>

<template>
  <div
    class="checklist-grid" :style="gridStyle"
    @scroll.capture="onGridScroll" @wheel.capture="onGridWheel"
  >
    <AssetChecklistGridHeader
      v-model:search-filter="searchFilter"
      v-model:filters="gridFilters"
      v-model:selected-columns="selectedColumns"
      :hidden-search="hiddenSearch"
      :active-preset="activePreset"
      :toggleable-columns="toggleableColumns"
      :filter-columns="filterColumns"
      :filter-value-options="valueOptions"
      :asset="asset" :revision-info="revisionInfo" :is-loading="isLoading"
      :access-mode="accessMode"
      :all-stigs="allStigs"
      :stig-access="stigAccess"
      :stig-count="stigCount"
      :stig-in-view="stigInView"
      :can-accept="canAccept"
      :submit-count="submitPlan.eligible.length"
      :accept-count="acceptPlan.eligible.length"
      @refresh="onRefresh"
      @bulk-action="onBulkAction"
      @jump-to-stig="onJumpToStig"
      @apply-preset="key => setShown(DISPLAY_PRESETS[key])"
    />

    <AssetChecklistGridTable
      ref="gridTable"
      :state-key="stateKey"
      :selected-row="selectedRow" :grid-data="filteredRows" :is-loading="isLoading"
      :total-count="gridData.length"
      :is-filtered="isFiltered"
      :highlight-term="highlightTerm"
      :visible-fields="visibleFields"
      :access-mode="accessMode"
      :item-size="itemSize"
      :export-filename="exportFilename"
      @update:selected-row="onSelectionChange" @row-click="onRowClick"
      @refresh="onRefresh"
    />

    <ReviewEditPopover
      ref="reviewEditPopover"
      :current-review="currentReview"
      :selected-rule-id="selectedRow?.ruleId ?? null"
      :collection-id="collectionId"
      :asset-id="assetId"
      :field-settings="fieldSettings"
      :access-mode="editingRow?.access ?? accessMode"
      :can-accept="canAccept"
      :is-saving="isSaving"
      :save-error="saveError"
      @save="onPopoverSave"
      @status-action="onPopoverStatusAction"
      @close="editingRow = null"
    />

    <BulkStatusConfirmModal
      v-model:visible="confirmVisible"
      :action="pendingAction"
      :eligible-count="activePlan?.eligible.length ?? 0"
      :skip-lines="activeSkipLines"
      :is-busy="isApplying"
      @confirm="onConfirmBulk"
    />
  </div>
</template>

<style scoped>
.checklist-grid {
  height: 100%;
  display: flex;
  flex-direction: column;
  background-color: var(--color-background-subtle);
  border: 1px solid var(--color-border-light);
  border-radius: 4px;
  overflow: hidden;
}

.footer-divider {
  color: var(--color-border-default);
  margin: 0 0.25rem;
  font-weight: 300;
}
</style>

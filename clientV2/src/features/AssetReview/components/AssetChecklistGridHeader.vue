<script setup>
import { saveAs } from 'file-saver-es'
import Popover from 'primevue/popover'
import TieredMenu from 'primevue/tieredmenu'
import { computed, ref, toRefs } from 'vue'
import { useRoute } from 'vue-router'

import shieldGreenCheck from '../../../assets/shield-green-check.svg'
import starIcon from '../../../assets/star.svg'
import submitIcon from '../../../assets/submit.svg'
import LabelsRow from '../../../components/columns/LabelsRow.vue'
import AclStateIcon from '../../../components/common/AclStateIcon.vue'
import ColumnToggle from '../../../components/common/ColumnToggle.vue'
import DensityControls from '../../../components/common/DensityControls.vue'
import GridFilterButton from '../../../components/common/GridFilterButton.vue'
import GridSearch from '../../../components/common/GridSearch.vue'
import PinnedRevisionIcon from '../../../components/common/PinnedRevisionIcon.vue'
import { useDismissPopovers } from '../../../shared/composables/useDismissPopovers.js'
import { useGlobalError } from '../../../shared/composables/useGlobalError.js'
import { TOOLTIPS } from '../../../shared/lib/tooltips.js'
import AssetStigImportModal from '../../AssetStigImport/components/AssetStigImportModal.vue'
import { CHECKLIST_EXPORT_FORMATS, exportAssetChecklists, exportAssetStigChecklist } from '../api/assetReviewApi.js'
import StigJumpMenu from './StigJumpMenu.vue'

const props = defineProps({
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
  toggleableColumns: {
    type: Array,
    required: true,
  },
  activePreset: {
    type: String,
    default: null,
  },
  filterColumns: {
    type: Array,
    default: () => [],
  },
  filterValueOptions: {
    type: Object,
    default: () => ({}),
  },
  // hiddenSearch from useGridSearch, bound onto the search box
  hiddenSearch: {
    type: Object,
    default: () => ({}),
  },
  canAccept: {
    type: Boolean,
    default: false,
  },
  submitCount: {
    type: Number,
    default: 0,
  },
  acceptCount: {
    type: Number,
    default: 0,
  },
  // All STIGs has no one STIG to import into, and exports every STIG in one CKL or CKLB
  allStigs: {
    type: Boolean,
    default: false,
  },
  // All STIGs: how many STIGs are loaded, whatever the search and filters; 0 while loading
  stigCount: {
    type: Number,
    default: 0,
  },
  // All STIGs: returns the benchmarkId the grid is showing, for the jump menu
  stigInView: {
    type: Function,
    default: undefined,
  },
  // What the access badge describes, or empty for no badge. All STIGs: [{ benchmarkId, revisionStr, access }],
  // one per STIG shown, also listed in the jump menu. A single STIG: [{ access }].
  stigAccess: {
    type: Array,
    default: () => [],
  },
})

const emit = defineEmits(['refresh', 'bulk-action', 'apply-preset', 'jump-to-stig'])

const {
  asset,
  revisionInfo,
  accessMode,
} = toRefs(props)

const route = useRoute()
const { triggerError } = useGlobalError()
const showImportModal = ref(false)
const exportIsRunning = ref(false)

const canImport = computed(() => accessMode.value === 'rw' && !props.allStigs)

// Asset details popover rows; empty fields are skipped
const assetProps = computed(() => {
  const a = asset.value ?? {}
  return [
    { label: 'ID', value: a.assetId || a.id },
    { label: 'IP', value: a.ip },
    { label: 'FQDN', value: a.fqdn },
    { label: 'MAC', value: a.mac },
    { label: 'Non-computing', value: a.noncomputing ? 'Yes' : '' },
    { label: 'Description', value: a.description },
  ].filter(p => p.value)
})

const assetDetails = ref()
const stigAccessDetails = ref()
useDismissPopovers(assetDetails, stigAccessDetails)

// The All STIGs title opens the jump menu when there is somewhere to jump
const canJumpToStig = computed(() => props.stigCount > 1 && props.stigAccess.length > 0)

// All STIGs where some STIGs are writable and others read only
const isPartlyWritable = computed(() => new Set(props.stigAccess.map(s => s.access)).size > 1)

const shownAccess = computed(() => props.stigAccess[0]?.access)

// Matches the Checklist menu panel; the vars also recolor the arrow
const assetDetailsPt = {
  root: { style: '--p-popover-background: var(--color-background-light); --p-popover-border-color: var(--color-border-hover); --p-popover-content-padding: 0; box-shadow: 0 6px 24px rgba(0,0,0,0.6);' },
}

const importContext = computed(() => {
  const params = route?.params ?? {}
  return {
    collectionId: params.collectionId,
    assetId: asset.value?.assetId ?? asset.value?.id ?? params.assetId,
    assetName: asset.value?.name ?? '',
    benchmarkId: params.benchmarkId,
    revisionStr: params.revisionStr,
  }
})

const exportContext = computed(() => {
  const params = route?.params ?? {}
  return {
    assetId: asset.value?.assetId ?? asset.value?.id ?? params.assetId,
    benchmarkId: params.benchmarkId,
    revisionStr: revisionInfo.value?.revisionStr ?? params.revisionStr,
  }
})

function openImport() {
  showImportModal.value = true
}

function onImported() {
  emit('refresh')
}

async function exportChecklist(format) {
  if (exportIsRunning.value) {
    return
  }
  const { assetId, benchmarkId, revisionStr } = exportContext.value
  if (!assetId || (!props.allStigs && (!benchmarkId || !revisionStr))) {
    triggerError('Missing checklist context for export.')
    return
  }

  exportIsRunning.value = true
  try {
    const { blob, filename } = props.allStigs
      ? await exportAssetChecklists({ assetId, format })
      : await exportAssetStigChecklist({ assetId, benchmarkId, revisionStr, format })
    saveAs(blob, filename)
  }
  catch (e) {
    triggerError(e)
  }
  finally {
    exportIsRunning.value = false
  }
}

const selectedColumns = defineModel('selectedColumns', { type: Array, required: true })

const searchFilter = defineModel('searchFilter', { type: String, default: '' })
const filters = defineModel('filters', { type: Array, default: () => [] })

const checklistMenu = ref()

const headerTitle = computed(() => {
  if (props.allStigs) {
    return props.stigCount > 1 ? `All ${props.stigCount} assigned STIGs` : 'All assigned STIGs'
  }
  if (revisionInfo.value?.display) {
    return revisionInfo.value.display
  }
  return 'Checklist'
})

const checklistMenuItems = computed(() => {
  const exportItems = [
    {
      label: 'CKL - STIG Viewer v2',
      tooltip: props.allStigs ? TOOLTIPS.assetReview.downloadAllCkl : TOOLTIPS.assetReview.downloadCkl,
      disabled: exportIsRunning.value,
      command: () => exportChecklist(CHECKLIST_EXPORT_FORMATS.CKL),
    },
    {
      label: 'CKLB - STIG Viewer v3',
      tooltip: props.allStigs ? TOOLTIPS.assetReview.downloadAllCklb : TOOLTIPS.assetReview.downloadCklb,
      disabled: exportIsRunning.value,
      command: () => exportChecklist(CHECKLIST_EXPORT_FORMATS.CKLB),
    },
  ]
  if (!props.allStigs) {
    exportItems.push({
      label: 'XCCDF',
      tooltip: TOOLTIPS.assetReview.downloadXccdf,
      disabled: exportIsRunning.value,
      command: () => exportChecklist(CHECKLIST_EXPORT_FORMATS.XCCDF),
    })
  }

  const items = [
    {
      label: 'Group/Rule Display',
      icon: 'pi pi-list',
      items: [
        {
          label: 'Group ID and Rule Title',
          icon: props.activePreset === 'groupRule' ? 'pi pi-circle-fill' : 'pi pi-circle',
          command: () => emit('apply-preset', 'groupRule'),
        },
        {
          label: 'Group ID and Group Title',
          icon: props.activePreset === 'groupGroup' ? 'pi pi-circle-fill' : 'pi pi-circle',
          command: () => emit('apply-preset', 'groupGroup'),
        },
        {
          label: 'Rule ID and Rule Title',
          icon: props.activePreset === 'ruleRule' ? 'pi pi-circle-fill' : 'pi pi-circle',
          command: () => emit('apply-preset', 'ruleRule'),
        },
      ],
    },
    {
      label: 'Export to file',
      icon: 'pi pi-download',
      items: exportItems,
    },
  ]

  if (canImport.value) {
    items.push({
      label: 'Import Results...',
      icon: 'pi pi-upload',
      command: openImport,
    })
  }

  return items
})

const checklistMenuPT = {
  root: { style: 'background: var(--color-background-dark); border: 1px solid var(--color-border-default); border-radius: 4px; box-shadow: 0 6px 24px rgba(0,0,0,0.6); padding: 0.25rem 0; min-width: 12rem;' },
  rootList: { style: 'background: transparent; outline: none;' },
  item: ({ context }) => ({ title: context.item.tooltip, style: 'margin: 0;' }),
  itemContent: { style: 'color: var(--color-text-primary); border-radius: 0; transition: background-color 0.1s;' },
  itemIcon: { style: 'color: var(--color-text-dim); font-size: var(--text-md);' },
  itemLabel: { style: 'font-size: var(--text-md);' },
  separator: { style: 'border-top: 1px solid var(--color-border-light); margin: 0.25rem 0;' },
  submenuIcon: { style: 'color: var(--color-text-dim); font-size: var(--icon-xs); margin-left: auto;' },
}

function toggleChecklistMenu(event) {
  checklistMenu.value.toggle(event)
}
</script>

<template>
  <div class="checklist-grid__header">
    <div class="checklist-grid__header-top">
      <div class="checklist-grid__title-row">
        <StigJumpMenu
          v-if="canJumpToStig" :label="headerTitle" :stigs="stigAccess" :stig-in-view="stigInView"
          @jump="benchmarkId => emit('jump-to-stig', benchmarkId)"
        />
        <span v-else class="checklist-grid__title">{{ headerTitle }}</span>
        <PinnedRevisionIcon v-if="revisionInfo?.pinned" />
        <template v-if="asset">
          <button type="button" class="asset-info__name" title="Asset details" aria-haspopup="true" @click="assetDetails.toggle($event)">
            <span class="asset-info__name-text">{{ asset.name }}</span>
            <i class="pi pi-chevron-down asset-info__caret" />
          </button>
          <div v-if="asset.labels?.length" class="asset-info__labels">
            <LabelsRow :labels="asset.labels" />
          </div>
        </template>
      </div>
      <div v-if="stigAccess.length" class="checklist-grid__header-summary">
        <button
          v-if="isPartlyWritable"
          type="button"
          class="checklist-grid__access-badge checklist-grid__access-badge--button access-r"
          :title="TOOLTIPS.assetReview.partlyWritable"
          @click="stigAccessDetails.toggle($event)"
        >
          <i class="pi pi-pencil" />
          Partly writable
          <i class="pi pi-chevron-down asset-info__caret" />
        </button>
        <span v-else class="checklist-grid__access-badge" :class="shownAccess === 'rw' ? 'access-rw' : 'access-r'">
          <i :class="shownAccess === 'rw' ? 'pi pi-pencil' : 'pi pi-lock'" />
          {{ shownAccess === 'rw' ? 'Writable' : 'Read only' }}
        </span>
      </div>
    </div>
    <Popover ref="stigAccessDetails" :dismissable="false" :pt="assetDetailsPt">
      <ul class="stig-access">
        <li v-for="stig in stigAccess" :key="stig.benchmarkId" class="stig-access__item">
          <span>{{ stig.benchmarkId }}</span>
          <span class="stig-access__revision">{{ stig.revisionStr }}</span>
          <AclStateIcon :access="stig.access" class="stig-access__state" />
        </li>
      </ul>
    </Popover>
    <Popover ref="assetDetails" :dismissable="false" :pt="assetDetailsPt">
      <div class="asset-details">
        <dl class="asset-details__list">
          <template v-for="prop in assetProps" :key="prop.label">
            <dt>{{ prop.label }}</dt>
            <dd>{{ prop.value }}</dd>
          </template>
        </dl>
      </div>
    </Popover>
    <div class="checklist-grid__header-bottom">
      <TieredMenu ref="checklistMenu" :model="checklistMenuItems" :popup="true" :pt="checklistMenuPT" />
      <div class="checklist-grid__header-search">
        <GridSearch
          v-model="searchFilter" class="checklist-grid__header-search-input"
          placeholder="Search reviews..." label="Search reviews" v-bind="hiddenSearch"
        />
        <GridFilterButton v-model="filters" :columns="filterColumns" :value-options="filterValueOptions" />
      </div>
      <div class="checklist-grid__header-controls">
        <button
          v-if="accessMode === 'rw'"
          type="button"
          class="checklist-grid__bulk-btn"
          :disabled="submitCount === 0"
          :title="submitCount === 0 ? 'No saved, complete reviews in the current view to submit' : `Submit ${submitCount} review(s)`"
          @click="emit('bulk-action', 'submit')"
        >
          <img :src="submitIcon" alt="" class="checklist-grid__bulk-icon">
          <span>Submit All</span>
        </button>
        <button
          v-if="accessMode === 'rw' && canAccept"
          type="button"
          class="checklist-grid__bulk-btn"
          :disabled="acceptCount === 0"
          :title="acceptCount === 0 ? 'No submitted reviews in the current view to accept' : `Accept ${acceptCount} review(s)`"
          @click="emit('bulk-action', 'accept')"
        >
          <img :src="starIcon" alt="" class="checklist-grid__bulk-icon">
          <span>Accept All</span>
        </button>
        <button
          type="button" class="checklist-grid__menu-btn checklist-grid__menu-btn--checklist"
          aria-haspopup="true" aria-controls="checklist_menu" @click="toggleChecklistMenu"
        >
          <img :src="shieldGreenCheck" alt="" class="checklist-grid__menu-shield">
          <span>Checklist</span>
          <i class="pi pi-chevron-down checklist-grid__menu-caret" />
        </button>
        <ColumnToggle v-model="selectedColumns" :columns="toggleableColumns" />
        <DensityControls grid-key="asset-review-checklist" />
      </div>
    </div>
    <AssetStigImportModal
      v-if="canImport && importContext.collectionId && importContext.assetId && importContext.benchmarkId && importContext.revisionStr"
      v-model:visible="showImportModal"
      :collection-id="String(importContext.collectionId)"
      :asset-id="String(importContext.assetId)"
      :asset-name="importContext.assetName"
      :benchmark-id="importContext.benchmarkId"
      :revision-str="importContext.revisionStr"
      @imported="onImported"
    />
  </div>
</template>

<style scoped>
.checklist-grid__header {
  --checklist-header-height: 5.75rem;
  --checklist-control-height: 2.42rem;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 0.75rem 1rem;
  background: var(--color-background-dark);
  border-bottom: 1px solid var(--color-border-default);
  flex-shrink: 0;
  gap: 0.85rem;
  min-height: var(--checklist-header-height);
}

.checklist-grid__header-top,
.checklist-grid__header-bottom {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  gap: 0.75rem;
}

/* Room for the access badge, so the header keeps its height without it */
.checklist-grid__header-top {
  min-height: var(--checklist-control-height);
}

.checklist-grid__header-summary,
.checklist-grid__header-controls {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  flex-shrink: 0;
}

.checklist-grid__header-search {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  flex: 1 1 24rem;
  max-width: 48rem;
  min-width: 0;
}

.checklist-grid__header-search-input {
  flex: 1;
}

.checklist-grid__title-row {
  display: flex;
  align-items: center;
  gap: 0.55rem;
  flex-wrap: nowrap;
  flex: 1 1 auto;
  min-width: 0;
}

.checklist-grid__menu-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.45rem 1.15rem;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--color-text-bright);
  flex-shrink: 0;
  border: 1px solid var(--color-border-default);
  border-radius: 4px;
  background: color-mix(in srgb, var(--color-background-light) 45%, transparent);
  height: var(--checklist-control-height);
}

.checklist-grid__menu-btn:hover {
  background: color-mix(in srgb, var(--color-background-light) 85%, transparent);
}

.checklist-grid__menu-btn--checklist {
  min-width: 9rem;
}

.checklist-grid__menu-shield {
  width: 1rem;
  height: 1rem;
  flex-shrink: 0;
}

.checklist-grid__menu-caret {
  font-size: var(--icon-xs);
  margin-left: 0.1rem;
}

.checklist-grid__title {
  font-weight: 600;
  font-size: var(--text-lg);
  color: var(--color-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}

.asset-info__name {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  flex: 0 1 auto;
  min-width: 0;
  margin-left: 0.5rem;
  padding: 0.1rem 0.5rem;
  border: none;
  border-left: 1px solid var(--color-border-default);
  background: none;
  font: inherit;
  font-size: var(--text-2xl);
  font-weight: 700;
  color: var(--color-text-bright);
  cursor: pointer;
}

.asset-info__name:hover {
  background: color-mix(in srgb, var(--color-background-light) 85%, transparent);
}

.asset-info__name-text {
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.asset-info__caret {
  flex-shrink: 0;
  font-size: var(--icon-xs);
  color: var(--color-text-dim);
}

/* Block, not flex: LabelsRow sizes itself to this box (it has no intrinsic
   width), and the box takes whatever the title row has left. */
.asset-info__labels {
  flex: 1 1 auto;
  min-width: 0;
}

.asset-details {
  width: 28rem;
  max-width: 90vw;
  font-size: var(--text-md);
}

.asset-details__list {
  display: grid;
  grid-template-columns: max-content 1fr;
  margin: 0;
  padding: 0.3rem 0.9rem;
}

.asset-details__list dt,
.asset-details__list dd {
  padding: 0.45rem 0;
  border-top: 1px solid var(--color-border-default);
}

.asset-details__list dt:first-of-type,
.asset-details__list dt:first-of-type + dd {
  border-top: none;
}

.asset-details__list dt {
  max-width: 11rem;
  padding-right: 1rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
  overflow-wrap: anywhere;
}

.asset-details__list dd {
  margin: 0;
  color: var(--color-text-bright);
  overflow-wrap: anywhere;
  /* Long descriptions scroll instead of stretching the panel */
  max-height: 7.5rem;
  overflow-y: auto;
}

.checklist-grid__access-badge {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  font-weight: 600;
  font-size: var(--text-sm);
  padding: 0.3rem 0.7rem;
  border-radius: 999px;
  flex-shrink: 0;
  height: var(--checklist-control-height);
}

.checklist-grid__access-badge--button {
  font-family: inherit;
  cursor: pointer;
}

.stig-access {
  list-style: none;
  margin: 0;
  padding: 0.5rem 0.75rem;
  display: grid;
  gap: 0.4rem;
}

.stig-access__item {
  display: flex;
  align-items: center;
  gap: 0.35rem;
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.stig-access__revision {
  font-size: var(--text-sm);
  color: var(--color-text-dim);
}

.stig-access__state {
  margin-left: auto;
  padding-left: 1rem;
}

.access-rw {
  background-color: var(--color-access-rw-bg, #22c55e20);
  color: var(--color-access-rw-text, #4ade80);
  border: 1px solid #22c55e40;
}

.access-r {
  background-color: var(--color-access-r-bg, #94a3b820);
  color: var(--color-access-r-text, #94a3b8);
  border: 1px solid #94a3b840;
}

.checklist-grid__bulk-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  padding: 0.45rem 0.9rem;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--color-text-bright);
  border: 1px solid var(--color-border-default);
  border-radius: 4px;
  background: color-mix(in srgb, var(--color-background-light) 45%, transparent);
  height: var(--checklist-control-height);
  cursor: pointer;
  flex-shrink: 0;
}

.checklist-grid__bulk-btn:hover:not(:disabled) {
  background: color-mix(in srgb, var(--color-background-light) 85%, transparent);
}

.checklist-grid__bulk-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.checklist-grid__bulk-icon {
  width: 14px;
  height: 14px;
  object-fit: contain;
}
</style>

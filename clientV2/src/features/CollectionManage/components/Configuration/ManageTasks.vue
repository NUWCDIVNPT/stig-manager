<script setup>
import Select from 'primevue/select'
import ToggleSwitch from 'primevue/toggleswitch'
import { computed, ref, watch } from 'vue'
import ActionButton from '../../../../components/common/ActionButton.vue'
import DeleteModal from '../../../../components/common/DeleteModal.vue'
import SaveStatusBadge from '../../../../components/common/SaveStatusBadge.vue'
import { useAsyncState } from '../../../../shared/composables/useAsyncState.js'
import { useCurrentUser } from '../../../../shared/composables/useCurrentUser.js'
import { useGlobalError } from '../../../../shared/composables/useGlobalError.js'
import { fetchReviewAgingConfig, fetchTasks, saveReviewAgingConfig } from '../../api/tasksManageApi.js'
import { useCollectionSettingsSave } from '../../composables/useCollectionSettingsSave.js'
import { collectionSelectPt } from './pt.js'
import { rulesToPutPayload } from './reviewAgingLogic.js'
import ReviewAgingRuleEditModal from './ReviewAgingRuleEditModal.vue'
import ReviewAgingRulesTable from './ReviewAgingRulesTable.vue'
import { formatSchedule } from './scheduleFormat.js'
import SnapshotRetentionForm from './SnapshotRetentionForm.vue'
import TaskOutput from './TaskOutput.vue'

const props = defineProps({
  collectionId: {
    type: String,
    required: true,
  },
})
const emit = defineEmits(['settings-changed'])

const { triggerError } = useGlobalError()
const { getCollectionRoleId } = useCurrentUser()

// Only Collection Owners (roleId 4) may mutate task config; the API requires
// Owner for PUT/DELETE while Manage (roleId 3) can still read it. Non-owners
// therefore get a read-only view of the rules.
const canEdit = computed(() => getCollectionRoleId(props.collectionId) === 4)

const { state: tasks, isLoading: tasksLoading } = useAsyncState(
  () => fetchTasks(),
  { initialState: [] },
)

// The entry that configures CaptureMetricsSnapshot also configures the
// retention Task that follows it in the same Job, so it is named for both.
const COLLECTION_LABELS = {
  CaptureMetricsSnapshot: 'CaptureMetricsSnapshot / RetainMetricsSnapshots',
}

const taskOptions = computed(() => tasks.value.map(task => ({
  label: COLLECTION_LABELS[task.name] ?? task.name,
  value: task.taskId,
})))

const selectedTask = ref(null)

// Default to the first task once the list loads.
watch(taskOptions, (options) => {
  if (!selectedTask.value && options.length > 0) {
    selectedTask.value = options[0].value
  }
}, { immediate: true })

// The selected JobTask. Drives the meta display and the output modal (which
// derives the output endpoint's taskName from task.name).
const activeTask = computed(() => tasks.value.find(t => t.taskId === selectedTask.value))

// Task descriptions are written for the application-wide Service Jobs view.
// Where one reads wrong at Collection scope, show a Collection-scoped
// description instead.
const COLLECTION_DESCRIPTIONS = {
  CaptureMetricsSnapshot: 'Record a snapshot of this Collection\'s metrics, then thin its older snapshots. Both happen only when the application-level Metrics Snapshots Job runs on the schedule below',
}
const activeDescription = computed(() =>
  COLLECTION_DESCRIPTIONS[activeTask.value?.name] ?? activeTask.value?.description,
)

// Each task's per-Collection configuration has its own shape. Review Aging
// keeps a rule list behind its own config endpoints and writes per-Collection
// output. CaptureMetricsSnapshot has two Collection settings: the opt-out
// switch metricsSnapshotsEnabled (absent means enabled) and the ages in
// metricsSnapshotsRetention (absent means the application defaults), which the
// retention Task of the same Job reads. Its output is Job-wide, so the output
// button applies to Review Aging only.
const isCaptureSnapshot = computed(() => activeTask.value?.name === 'CaptureMetricsSnapshot')

// These are Collection settings, which Manage may save (as in the Review
// Settings panel), unlike the Owner-only Review Aging rules.
const { state: settings, performSave: saveSettings, saveStatus: settingsSaveStatus } = useCollectionSettingsSave({
  collectionId: () => props.collectionId,
  normalizeSettings: s => ({ ...s, metricsSnapshotsEnabled: s.metricsSnapshotsEnabled ?? true }),
  buildPayload: state => ({
    metricsSnapshotsEnabled: state.metricsSnapshotsEnabled,
    ...(state.metricsSnapshotsRetention && { metricsSnapshotsRetention: state.metricsSnapshotsRetention }),
  }),
})

// CollectionView gates the Timeline tab on this setting from its own copy of
// the Collection, so tell it a save happened and it can refetch.
async function saveSnapshotSetting() {
  await saveSettings()
  emit('settings-changed')
}

function saveRetention(retention) {
  settings.value.metricsSnapshotsRetention = retention
  return saveSnapshotSetting()
}

const ruleModalVisible = ref(false)
const editingRule = ref(null)
const editingIndex = ref(-1)
const showDeleteModal = ref(false)

// Review Aging rules for this collection. Each rule carries a UI-only client
// `_clientId` for stable DataTable keys plus the persisted rule fields.
const {
  state: rules,
  isLoading: rulesLoading,
  error: rulesError,
  execute: loadRules,
} = useAsyncState(
  async () => {
    const config = await fetchReviewAgingConfig(props.collectionId)
    return config.map((rule, i) => ({ _clientId: `${i}-${Date.now()}`, ...rule }))
  },
  // rulesError is shown inline.
  { initialState: [], onError: null },
)

// True when a save succeeded but the reload after it failed: the grid then
// shows the rules from before the save.
const rulesStale = ref(false)

// useAsyncState keeps the last state on error, so clear it first or a failed
// load would leave the previous collection's rules on screen. An open editor
// was working on the old list, so it must not save into the new collection.
watch(() => props.collectionId, () => {
  rules.value = []
  rulesStale.value = false
  ruleModalVisible.value = false
  showDeleteModal.value = false
  loadRules()
})

const rulesSaving = ref(false)

// Persist the full rule array (the API replaces all rules on every save), then
// reload so the grid shows the server's canonical rules (with display-rich
// targets). On failure the displayed rules are left untouched. The grid is
// locked until both finish: a change built on the list in between would restore
// whatever the save in flight just removed.
async function persistRules(next) {
  rulesSaving.value = true
  try {
    await saveReviewAgingConfig(props.collectionId, rulesToPutPayload(next))
    await loadRules()
    rulesStale.value = !!rulesError.value
  }
  catch (err) {
    triggerError(err)
  }
  finally {
    rulesSaving.value = false
  }
}

const openNewRule = () => {
  editingRule.value = null
  editingIndex.value = -1
  ruleModalVisible.value = true
}

const openEditRule = (rule) => {
  editingRule.value = rule
  editingIndex.value = rules.value.indexOf(rule)
  ruleModalVisible.value = true
}

// Reorder by moving a rule by delta (-1 up / +1 down) in the local array and
// persisting the whole config; the server derives each rule's ordinal from its
// array index. No-op when the move would fall outside the array bounds.
const moveRule = (rule, delta) => {
  const index = rules.value.indexOf(rule)
  const target = index + delta
  if (index < 0 || target < 0 || target >= rules.value.length) {
    return
  }
  const next = [...rules.value]
  next.splice(index, 1)
  next.splice(target, 0, rule)
  persistRules(next)
}

const onRuleSaved = (rule) => {
  const next = [...rules.value]
  if (editingIndex.value >= 0) {
    next.splice(editingIndex.value, 1, rule)
  }
  else {
    next.push(rule)
  }
  persistRules(next)
}

const ruleToDelete = ref(null)

const deleteMessage = computed(() =>
  `Delete the rule "${ruleToDelete.value?.title || 'Untitled'}"? This action cannot be undone.`,
)

const confirmDeleteRule = (rule) => {
  ruleToDelete.value = rule
  showDeleteModal.value = true
}

// DeleteModal closes itself on confirm; we just perform the removal.
const performDeleteRule = async () => {
  const rule = ruleToDelete.value
  if (!rule) {
    return
  }
  await persistRules(rules.value.filter(r => r !== rule))
  ruleToDelete.value = null
}

const taskOutputVisible = ref(false)

const showTaskOutput = () => {
  taskOutputVisible.value = true
}
</script>

<template>
  <div class="manage-tasks">
    <div class="action-section">
      <div class="action-header">
        <div class="action-title-row">
          <i class="pi pi-cog action-icon" />
          <h3>Tasks</h3>
        </div>
        <p class="group-desc">
          Configure scheduled tasks that run against this collection.
        </p>
      </div>

      <div v-if="tasksLoading" class="loading-state">
        <i class="pi pi-spin pi-spinner" /> Loading tasks...
      </div>
      <div v-else-if="taskOptions.length === 0" class="action-form">
        <p class="rules-empty">
          No configurable tasks are available.
        </p>
      </div>
      <div v-else class="action-form">
        <div class="dropdown-field">
          <label class="flabel" for="taskSelect">Task</label>
          <Select
            id="taskSelect"
            v-model="selectedTask"
            :options="taskOptions"
            option-label="label"
            option-value="value"
            :pt="collectionSelectPt"
            class="w-full"
          />
        </div>

        <div class="task-meta">
          <div class="task-meta-row">
            <span class="task-meta-label">Description:</span>
            <span class="task-meta-value">{{ activeDescription }}</span>
          </div>
          <div class="task-meta-row">
            <span class="task-meta-label">Schedule:</span>
            <span class="task-meta-value">{{ formatSchedule(activeTask?.events) }}</span>
          </div>
        </div>

        <div v-if="isCaptureSnapshot && settings" class="task-config">
          <div class="checkbox-row">
            <ToggleSwitch v-model="settings.metricsSnapshotsEnabled" @update:model-value="saveSnapshotSetting" />
            <span class="checkbox-label">Capture metrics snapshots for this Collection</span>
            <SaveStatusBadge class="task-config-status" :status="settingsSaveStatus" />
          </div>
          <p class="task-config-desc">
            This switch includes or excludes this Collection from each run of the Job. Captured history appears in the Timeline tab, which is hidden while capture is off.
          </p>
          <SnapshotRetentionForm
            :key="props.collectionId"
            :retention="settings.metricsSnapshotsRetention"
            :saving="settingsSaveStatus === 'saving'"
            @save="saveRetention"
          />
        </div>

        <template v-else>
          <div class="task-toolbar">
            <ActionButton class="action-btn--filled" icon="pi pi-list icon-blue" @click="showTaskOutput">
              Task Output...
            </ActionButton>
          </div>

          <div v-if="rulesError" class="load-error">
            <i class="pi pi-exclamation-triangle" />
            <span v-if="rulesStale">Your change was saved, but the rules could not be reloaded, so this list is out of date. Reload this page to continue.</span>
            <span v-else>Could not load rules, so they can't be changed. Reload this page and try again.</span>
          </div>

          <ReviewAgingRulesTable
            :rules="rules"
            :loading="rulesLoading || rulesSaving"
            :load-failed="!!rulesError"
            :can-edit="canEdit"
            @new="openNewRule"
            @edit="openEditRule"
            @move="moveRule"
            @delete="confirmDeleteRule"
          />
        </template>
      </div>
    </div>

    <ReviewAgingRuleEditModal
      v-model:visible="ruleModalVisible"
      :collection-id="props.collectionId"
      :rule="editingRule"
      :is-read-only="!canEdit"
      @save="onRuleSaved"
    />

    <TaskOutput
      v-model:visible="taskOutputVisible"
      :collection-id="props.collectionId"
      :task="activeTask"
    />

    <DeleteModal
      v-model:visible="showDeleteModal"
      title="Delete Rule"
      :message="deleteMessage"
      @confirm="performDeleteRule"
    />
  </div>
</template>

<style scoped>
@import "../collection-manage.css";

.load-error {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  padding: 0.6rem 1rem;
  color: var(--color-text-dim);
  border: 1px dashed var(--color-border-default);
  border-radius: 6px;
}

.manage-tasks {
  max-width: 700px;
  width: 100%;
  padding-top: 1rem;
  margin: 0 auto;
}

.action-icon {
  color: var(--color-text-dim);
  font-size: var(--text-xl);
}

.task-meta {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.task-meta-row {
  display: flex;
  gap: 1rem;
  font-size: var(--text-md);
}

.task-meta-label {
  flex: 0 0 5rem;
  font-weight: 600;
  color: var(--color-text-primary);
}

.task-meta-value {
  color: var(--color-text-dim);
  font-weight: 500;
}

.task-toolbar {
  display: flex;
}

/* Filled variant (Task Output) — distinct surface, lightens to grey on hover */
.action-btn--filled {
  background: var(--p-button-secondary-background);
  border: 1px solid var(--p-button-secondary-border-color);
  color: var(--p-button-secondary-color);
}

.action-btn--filled:hover:not(:disabled) {
  background: var(--color-bg-hover-strong);
  color: var(--color-text-bright);
}

.rules-empty,
.task-config-desc {
  margin: 0;
  font-size: var(--text-md);
  color: var(--color-text-dim);
}

.task-config {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
}

.task-config-status {
  margin-left: auto;
}

.w-full {
  width: 100%;
}
</style>

<script setup>
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import { computed, reactive, ref, watch } from 'vue'
import collectionIcon from '../../../../assets/collection.svg'
import labelIcon from '../../../../assets/label.svg'
import shieldGreenCheckIcon from '../../../../assets/shield-green-check.svg'
import targetIcon from '../../../../assets/target.svg'
import { useAsyncState } from '../../../../shared/composables/useAsyncState.js'
import { frameDialogScrollPt, primaryBtnPt, secondaryBtnPt } from '../../../../shared/lib/dialogPt.js'
import { rowHeightPx } from '../../../../shared/lib/rowHeights.js'
import {
  fetchAssetStigs,
  fetchCollectionAssets,
  fetchCollectionLabels,
  fetchCollectionStigs,
} from '../../api/tasksManageApi.js'
import { useLazyResource } from '../../composables/useLazyResource.js'
import { collectionInputTextPt, collectionSelectPt } from './pt.js'
import {
  ACTION_OPTIONS,
  defaultForm,
  formToRule,
  INTERVAL_UNIT_OPTIONS,
  isValidIntervalValue,
  ruleToForm,
  TRIGGER_FIELD_OPTIONS,
  UPDATE_FIELD_OPTIONS,
  updateValueOptions,
} from './reviewAgingLogic.js'

const props = defineProps({
  visible: { type: Boolean, required: true },
  collectionId: { type: String, required: true },
  // Existing grid rule for edit/view mode, or null to create a new rule.
  rule: { type: Object, default: null },
  isReadOnly: { type: Boolean, default: false },
})

const emit = defineEmits(['update:visible', 'save'])

const ROW_HEIGHT = rowHeightPx('standard')

const localVisible = computed({
  get: () => props.visible,
  set: v => emit('update:visible', v),
})

const isEditMode = computed(() => !!props.rule)

const title = computed(() => {
  if (props.isReadOnly) {
    return 'View Rule'
  }
  return isEditMode.value ? 'Edit Rule' : 'New Rule'
})

const form = reactive(defaultForm())

const targetScope = ref('Collection')
const scopeOptions = ['Collection', 'Asset', 'Label', 'STIG']

const scopeIconMap = {
  Collection: collectionIcon,
  Asset: targetIcon,
  Label: labelIcon,
  STIG: shieldGreenCheckIcon,
}

// What the user picked. `target` below is worked out from these, never stored.
const selectedAsset = ref(null)
const selectedLabel = ref(null)
const selectedStigId = ref(null)

// Collection-level pickers: fetched lazily and cached until the modal needs
// them. useLazyResource folds the "fetch once" guard into ensure().
const { items: allAssets, isLoading: isLoadingAssets, ensure: ensureAssets }
  = useLazyResource(() => fetchCollectionAssets(props.collectionId))
const { items: allLabels, ensure: ensureLabels }
  = useLazyResource(() => fetchCollectionLabels(props.collectionId))
const { items: collectionStigs, ensure: ensureCollectionStigs }
  = useLazyResource(() => fetchCollectionStigs(props.collectionId))

// STIGs of the picked Asset or Label
const { state: pickedStigs, isLoading: isLoadingPickedStigs, execute: loadPickedStigs } = useAsyncState(
  () => {
    pickedStigs.value = []
    return selectedAsset.value
      ? fetchAssetStigs(selectedAsset.value.assetId)
      : fetchCollectionStigs(props.collectionId, selectedLabel.value.labelId)
  },
  { initialState: [], immediate: false },
)

const hasPicked = computed(() => !!(selectedAsset.value || selectedLabel.value))
const isWaitingForStigs = computed(() => hasPicked.value && isLoadingPickedStigs.value)
const availableStigs = computed(() =>
  (hasPicked.value ? pickedStigs.value : collectionStigs.value).map(s => s.benchmarkId),
)

// Null for the whole Collection, or until the scope's required pick is made
const target = computed(() => {
  const benchmarkId = selectedStigId.value || undefined
  switch (targetScope.value) {
    case 'Asset': return selectedAsset.value && { asset: selectedAsset.value, benchmarkId }
    case 'Label': return selectedLabel.value && { label: selectedLabel.value, benchmarkId }
    case 'STIG': return benchmarkId ? { benchmarkId } : null
    default: return null
  }
})

const isTargetValid = computed(() => targetScope.value === 'Collection' || !!target.value)

const titleError = computed(() => {
  if (!form.title?.trim()) {
    return 'Rule title is required'
  }
  return ''
})

const updateValueChoices = computed(() => updateValueOptions(form.updateField))
const showUpdateFields = computed(() => form.triggerAction === 'update')

const intervalError = computed(() => {
  if (!isValidIntervalValue(form.intervalValue)) {
    return 'Interval must be a whole number of at least 1'
  }
  return ''
})

const isValid = computed(() => !titleError.value && !intervalError.value && isTargetValid.value && !isWaitingForStigs.value)

// Keep the first update value valid whenever the update field changes.
watch(() => form.updateField, (field) => {
  const options = updateValueOptions(field)
  if (!options.some(o => o.value === form.updateValue)) {
    form.updateValue = options[0]?.value ?? null
  }
})

function scopeOf(ruleTarget) {
  if (ruleTarget.asset) {
    return 'Asset'
  }
  if (ruleTarget.label) {
    return 'Label'
  }
  return ruleTarget.benchmarkId ? 'STIG' : 'Collection'
}

function onScopeChange() {
  selectedAsset.value = null
  selectedLabel.value = null
  selectedStigId.value = null
  if (targetScope.value === 'Asset') {
    ensureAssets()
  }
}

// Keeps the chosen STIG if the new Asset or Label has it. Null means the load failed or was
// replaced by a newer one, so there is nothing to check against.
async function onAssetOrLabelChange() {
  const loaded = await loadPickedStigs()
  if (loaded && hasPicked.value && !availableStigs.value.includes(selectedStigId.value)) {
    selectedStigId.value = null
  }
}

watch(() => props.visible, (open) => {
  if (!open) {
    return
  }
  Object.assign(form, ruleToForm(props.rule))
  const ruleTarget = props.rule?.target ?? {}
  targetScope.value = scopeOf(ruleTarget)
  selectedAsset.value = ruleTarget.asset ?? null
  selectedLabel.value = ruleTarget.label ?? null
  selectedStigId.value = ruleTarget.benchmarkId ?? null

  ensureLabels()
  ensureCollectionStigs()
  if (selectedAsset.value) {
    ensureAssets()
  }
  if (hasPicked.value) {
    loadPickedStigs()
  }
})

function close() {
  emit('update:visible', false)
}

function onSave() {
  if (props.isReadOnly || !isValid.value) {
    return
  }
  emit('save', formToRule(form, target.value))
  close()
}

const inputNumberPt = (invalid = false) => {
  const bg = invalid
    ? 'color-mix(in srgb, var(--color-text-error) 15%, var(--color-background-dark))'
    : 'var(--color-background-dark)'
  return {
    pcInputText: {
      root: { style: `width: 100%; text-align: center; background-color: ${bg}; color: var(--color-text-primary); border: 1px solid var(--color-border-default); border-left: none; border-right: none; padding: 0.5rem; min-width: 0; transition: background-color 0.2s ease;` },
    },
  }
}
</script>

<template>
  <Dialog
    v-model:visible="localVisible"
    modal
    :draggable="false"
    :style="{ width: 'min(650px, 96vw)', height: 'min(890px, 92vh)' }"
    :pt="frameDialogScrollPt"
  >
    <template #header>
      <div class="modal-header">
        <div class="modal-header-icon">
          <i class="pi pi-clock" />
        </div>
        <div class="modal-header-title">
          {{ title }}
        </div>
      </div>
    </template>

    <div class="form-body">
      <div class="top-row">
        <div class="labeled-field grow">
          <div class="field-header-row">
            <label class="flabel" for="ra-title">Title <span class="req-star">*</span></label>
            <span class="char-count">{{ form.title?.length ?? 0 }} / 45</span>
          </div>
          <InputText
            id="ra-title"
            v-model="form.title"
            :pt="collectionInputTextPt(!!titleError)"
            :disabled="isReadOnly"
            maxlength="45"
            placeholder="Rule title"
          />
          <div class="field-error" :class="{ 'field-error--hidden': !titleError }">
            {{ titleError || 'Placeholder' }}
          </div>
        </div>
        <div class="enabled-field">
          <label class="flabel" for="ra-enabled">Enabled</label>
          <Checkbox
            v-model="form.enabled"
            input-id="ra-enabled"
            :disabled="isReadOnly"
            binary
          />
        </div>
      </div>

      <div class="ra-group">
        <h3 class="ra-group-title">
          Target
        </h3>
        <div class="target-pickers">
          <div class="labeled-field">
            <label class="flabel">Target Scope</label>
            <Select
              v-model="targetScope"
              :options="scopeOptions"
              :disabled="isReadOnly"
              :pt="collectionSelectPt"
              @change="onScopeChange"
            >
              <template #value="slotProps">
                <div v-if="slotProps.value" class="select-option-with-icon">
                  <img v-if="scopeIconMap[slotProps.value]" :src="scopeIconMap[slotProps.value]" class="label-icon" alt="">
                  <span>{{ slotProps.value }}</span>
                </div>
              </template>
              <template #option="slotProps">
                <div class="select-option-with-icon">
                  <img v-if="scopeIconMap[slotProps.option]" :src="scopeIconMap[slotProps.option]" class="label-icon" alt="">
                  <span>{{ slotProps.option }}</span>
                </div>
              </template>
            </Select>
          </div>

          <div class="labeled-field">
            <label class="flabel">
              <img :src="targetIcon" class="label-icon" alt="">
              Select Asset <span v-if="targetScope === 'Asset'" class="req-star">*</span>
            </label>
            <Select
              v-model="selectedAsset"
              :options="allAssets"
              option-label="name"
              data-key="assetId"
              filter
              :loading="isLoadingAssets"
              :virtual-scroller-options="{ itemSize: ROW_HEIGHT }"
              :disabled="isReadOnly || targetScope !== 'Asset'"
              placeholder="Search for an asset..."
              :pt="collectionSelectPt"
              @change="onAssetOrLabelChange"
            >
              <!-- Without this slot, a value missing from the loaded options shows as the placeholder -->
              <template #value="{ value, placeholder }">
                {{ value?.name ?? placeholder }}
              </template>
            </Select>
          </div>

          <div class="labeled-field">
            <label class="flabel">
              <img :src="labelIcon" class="label-icon" alt="">
              Select Label <span v-if="targetScope === 'Label'" class="req-star">*</span>
            </label>
            <Select
              v-model="selectedLabel"
              :options="allLabels"
              option-label="name"
              data-key="labelId"
              filter
              :disabled="isReadOnly || targetScope !== 'Label'"
              placeholder="Search for a label..."
              :pt="collectionSelectPt"
              @change="onAssetOrLabelChange"
            >
              <template #value="{ value, placeholder }">
                {{ value?.name ?? placeholder }}
              </template>
            </Select>
          </div>

          <div class="labeled-field">
            <label class="flabel">
              <img :src="shieldGreenCheckIcon" class="label-icon" alt="">
              {{ targetScope === 'STIG' ? 'Select STIG' : 'Specific STIG (Optional)' }}
              <span v-if="targetScope === 'STIG'" class="req-star">*</span>
            </label>
            <Select
              v-model="selectedStigId"
              :options="availableStigs"
              filter
              :loading="isWaitingForStigs"
              :disabled="isReadOnly || targetScope === 'Collection'"
              :placeholder="targetScope === 'STIG' ? 'Search for a STIG...' : 'All STIGs'"
              :show-clear="targetScope !== 'STIG'"
              :pt="collectionSelectPt"
            >
              <template #value="{ value, placeholder }">
                {{ value || placeholder }}
              </template>
            </Select>
          </div>
        </div>
      </div>

      <div class="ra-group">
        <h3 class="ra-group-title">
          Trigger
        </h3>
        <div class="labeled-field">
          <label class="flabel" for="ra-trigger-field">Trigger field</label>
          <Select
            id="ra-trigger-field"
            v-model="form.triggerField"
            :options="TRIGGER_FIELD_OPTIONS"
            option-label="label"
            option-value="value"
            :disabled="isReadOnly"
            :pt="collectionSelectPt"
          />
        </div>
        <div class="labeled-field">
          <label class="flabel">Interval</label>
          <div class="interval-row">
            <InputNumber
              v-model="form.intervalValue"
              :min="1"
              :disabled="isReadOnly"
              :use-grouping="false"
              show-buttons
              button-layout="horizontal"
              class="interval-number"
              :pt="inputNumberPt(!!intervalError)"
            >
              <template #incrementicon>
                <i class="pi pi-plus" />
              </template>
              <template #decrementicon>
                <i class="pi pi-minus" />
              </template>
            </InputNumber>
            <Select
              v-model="form.intervalUnit"
              :options="INTERVAL_UNIT_OPTIONS"
              option-label="label"
              option-value="value"
              :disabled="isReadOnly"
              :pt="collectionSelectPt"
              class="interval-unit"
            />
          </div>
          <div class="field-error" :class="{ 'field-error--hidden': !intervalError }">
            {{ intervalError || 'Placeholder' }}
          </div>
        </div>
      </div>

      <div class="ra-group">
        <h3 class="ra-group-title">
          Action
        </h3>
        <div class="labeled-field">
          <label class="flabel" for="ra-action">Action</label>
          <Select
            id="ra-action"
            v-model="form.triggerAction"
            :options="ACTION_OPTIONS"
            option-label="label"
            option-value="value"
            :disabled="isReadOnly"
            :pt="collectionSelectPt"
          />
        </div>
        <div class="labeled-field">
          <label class="flabel" for="ra-update-field">Update field</label>
          <Select
            id="ra-update-field"
            v-model="form.updateField"
            :options="UPDATE_FIELD_OPTIONS"
            option-label="label"
            option-value="value"
            :disabled="isReadOnly || !showUpdateFields"
            :pt="collectionSelectPt"
          />
        </div>
        <div class="labeled-field">
          <label class="flabel" for="ra-update-value">Update value</label>
          <Select
            id="ra-update-value"
            v-model="form.updateValue"
            :options="updateValueChoices"
            option-label="label"
            option-value="value"
            :disabled="isReadOnly || !showUpdateFields"
            :pt="collectionSelectPt"
          />
        </div>
      </div>
    </div>

    <template #footer>
      <div class="modal-footer">
        <Button label="Cancel" :pt="secondaryBtnPt" @click="close" />
        <Button
          v-if="!isReadOnly"
          label="Save"
          :pt="primaryBtnPt"
          :disabled="!isValid"
          @click="onSave"
        />
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
.modal-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 1.1rem;
}

.modal-header-icon {
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  background: color-mix(in srgb, var(--color-action-blue-dark) 20%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-action-blue-dark) 40%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-action-blue-dark);
  flex-shrink: 0;
}

.modal-header-title {
  font-size: var(--text-xl);
  font-weight: 700;
  color: var(--color-text-bright);
}

.form-body {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  padding: 1rem 1.25rem;
  overflow-x: hidden;
}

.top-row {
  display: flex;
  align-items: flex-start;
  gap: 1.25rem;
}

.labeled-field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.grow {
  flex: 1;
}

.enabled-field {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.6rem;
  padding-top: 0.1rem;
}

.field-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.flabel {
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--color-text-primary);
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.req-star {
  color: var(--color-text-error);
}

.label-icon {
  width: 1.1rem;
  height: 1.1rem;
  flex-shrink: 0;
  display: block;
}

.select-option-with-icon {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.char-count {
  font-size: var(--text-md);
  color: var(--color-text-dim);
}

.field-error {
  font-size: var(--text-md);
  line-height: 1.2;
  min-height: 1.2em;
  color: var(--color-text-error);
  display: flex;
  align-items: center;
  gap: 0.4rem;
}

.field-error--hidden {
  visibility: hidden;
}

.ra-group {
  display: flex;
  flex-direction: column;
  gap: 1.1rem;
  background-color: var(--color-background-subtle);
  border: 1px solid var(--color-border-default);
  border-radius: 8px;
  padding: 1.25rem;
}

.ra-group-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--color-text-dim);
}
.target-pickers {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
}

.interval-row {
  display: flex;
  gap: 0.6rem;
}

.interval-number {
  flex: 1;
  min-width: 0;
  display: flex;
}

.interval-unit {
  flex: 1;
  min-width: 0;
}

.modal-footer {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  padding: 0.9rem 1.1rem;
  justify-content: flex-end;
}
</style>

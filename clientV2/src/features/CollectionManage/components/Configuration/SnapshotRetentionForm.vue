<script setup>
import Button from 'primevue/button'
import InputNumber from 'primevue/inputnumber'
import { computed, ref, watch } from 'vue'
import DeleteModal from '../../../../components/common/DeleteModal.vue'
import { primaryBtnPt, secondaryBtnPt } from '../../../../shared/lib/dialogPt.js'
import { DEFAULT_RETENTION, isSameRetention, isShorterRetention, RETENTION_FIELDS, retentionError } from './snapshotRetention.js'

const props = defineProps({
  // The stored metricsSnapshotsRetention setting; absent means the defaults.
  retention: { type: Object, default: null },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['save'])

const current = computed(() => ({ ...DEFAULT_RETENTION, ...props.retention }))

// Edits stay in a draft until Save, unlike the panel's other controls: a
// shorter retention permanently deletes history, so it is confirmed first.
const draft = ref({ ...current.value })
watch(current, (next, previous) => {
  // Saving another setting reloads the same values; keep the edits then.
  if (!isSameRetention(next, previous)) {
    draft.value = { ...next }
  }
})

const error = computed(() => retentionError(draft.value))
const isDirty = computed(() => !isSameRetention(draft.value, current.value))
const isDefault = computed(() => isSameRetention(draft.value, DEFAULT_RETENTION))

const confirmVisible = ref(false)

function save() {
  emit('save', { ...draft.value })
}

function onSave() {
  if (isShorterRetention(draft.value, current.value)) {
    confirmVisible.value = true
  }
  else {
    save()
  }
}
</script>

<template>
  <div class="retention">
    <h4 class="retention-title">
      Snapshot retention
    </h4>
    <p id="retention-desc" class="retention-desc">
      How far back from today to keep this Collection's snapshots. All snapshots are kept for the Daily period. Older ones are reduced to the last of each week, then the last of each month. Snapshots older than the Monthly period are removed.
    </p>
    <div class="retention-fields">
      <div v-for="field in RETENTION_FIELDS" :key="field.key" class="retention-field">
        <label class="flabel" :for="`retention-${field.key}`">{{ field.label }}</label>
        <InputNumber
          v-model="draft[field.key]"
          :input-id="`retention-${field.key}`"
          :min="field.min"
          :max="field.max"
          :use-grouping="false"
          suffix=" days"
          :disabled="saving"
          :invalid="!!error"
          :pt="{ pcInputText: { root: { 'aria-describedby': 'retention-desc retention-error' } } }"
          fluid
        />
        <span class="retention-range">{{ field.min }} to {{ field.max }} allowed</span>
      </div>
    </div>
    <p id="retention-error" class="retention-error" role="alert">
      {{ error }}
    </p>
    <div class="retention-actions">
      <Button label="Use defaults" :pt="secondaryBtnPt" :disabled="saving || isDefault" @click="draft = { ...DEFAULT_RETENTION }" />
      <Button label="Save retention" :pt="primaryBtnPt" :loading="saving" :disabled="!isDirty || !!error" @click="onSave" />
    </div>

    <DeleteModal
      v-model:visible="confirmVisible"
      title="Shorten Snapshot Retention"
      message="The next run of the Metrics Snapshots Job will permanently delete this Collection's snapshots that fall outside the new retention. Increasing retention later will not bring them back."
      confirm-label="Shorten retention"
      @confirm="save"
    />
  </div>
</template>

<style scoped>
@import "../collection-manage.css";

.retention {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding-top: 1rem;
  margin-top: 0.5rem;
  border-top: 1px solid var(--color-border-default);
}

.retention-title {
  margin: 0;
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--color-text-primary);
}

.retention-desc,
.retention-error {
  margin: 0;
  font-size: var(--text-md);
  color: var(--color-text-dim);
}

.retention-error {
  color: var(--color-text-error);
}

.retention-error:empty {
  display: none;
}

.retention-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 1rem;
  margin-top: 0.5rem;
}

.retention-field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  min-width: 0;
}

.retention-range {
  font-size: var(--text-sm);
  color: var(--color-text-dim);
}

.retention-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}
</style>

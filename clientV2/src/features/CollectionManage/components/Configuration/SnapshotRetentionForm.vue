<script setup>
import Button from 'primevue/button'
import Select from 'primevue/select'
import { computed, ref, watch } from 'vue'
import DeleteModal from '../../../../components/common/DeleteModal.vue'
import { primaryBtnPt } from '../../../../shared/lib/dialogPt.js'
import { collectionSelectPt } from './pt.js'
import { DEFAULT_RETENTION, isPreset, isSameRetention, isShorterRetention, RETENTION_PRESETS, retentionLabel } from './snapshotRetention.js'

const props = defineProps({
  // The stored metricsSnapshotsRetention setting; absent means the defaults.
  retention: { type: Object, default: null },
  saving: { type: Boolean, default: false },
})
const emit = defineEmits(['save'])

const current = computed(() => ({ ...DEFAULT_RETENTION, ...props.retention }))

const keyOf = r => `${r.dailyDays}/${r.weeklyDays}/${r.totalDays}`

// The presets, plus the stored value when it is not one of them (the API
// accepts other ages), so the form never hides or silently replaces it.
const choices = computed(() => (isPreset(current.value) ? RETENTION_PRESETS : [...RETENTION_PRESETS, current.value]))
const options = computed(() => choices.value.map(r => ({ value: keyOf(r), label: retentionLabel(r), retention: r })))

// The choice stays a draft until Save, unlike the panel's other controls: a
// shorter retention permanently deletes history, so it is confirmed first.
const draftKey = ref(keyOf(current.value))
watch(current, (next, previous) => {
  // Saving another setting reloads the same values; keep the choice then.
  if (!isSameRetention(next, previous)) {
    draftKey.value = keyOf(next)
  }
})

const draft = computed(() => options.value.find(o => o.value === draftKey.value)?.retention ?? current.value)
const isDirty = computed(() => !isSameRetention(draft.value, current.value))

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
    <div class="retention-field">
      <label id="retention-label" class="flabel">Retention</label>
      <Select
        v-model="draftKey"
        :options="options"
        option-label="label"
        option-value="value"
        aria-labelledby="retention-label"
        :disabled="saving"
        :pt="collectionSelectPt"
      />
    </div>
    <div class="retention-actions">
      <Button label="Save retention" :pt="primaryBtnPt" :loading="saving" :disabled="!isDirty" @click="onSave" />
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

.retention-desc {
  margin: 0;
  font-size: var(--text-md);
  color: var(--color-text-dim);
}

.retention-field {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
  max-width: 32rem;
  margin-top: 0.5rem;
}

.retention-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.75rem;
  margin-top: 0.5rem;
}
</style>

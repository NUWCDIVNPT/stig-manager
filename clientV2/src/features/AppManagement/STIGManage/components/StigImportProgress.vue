<script setup>
import { computed } from 'vue'
import { RESULT_STATUSES, ROW_STATUS } from '../lib/stigImportStatus.js'
import { useStigImportStore } from '../stores/stigImportStore.js'

const { state, counts } = useStigImportStore()

const phaseNote = computed(() => {
  if (state.phase === 'paused') {
    return counts.value.running ? 'Pausing — finishing current file…' : 'Paused'
  }
  if (state.phase === 'done') {
    return state.stopped ? 'Stopped' : 'Done'
  }
  return ''
})
</script>

<template>
  <div class="progress-strip">
    <div class="progress-strip__track">
      <div class="progress-strip__fill" :style="{ width: `${counts.percent}%` }" />
    </div>
    <div class="progress-strip__summary">
      <span class="summary-item--strong">{{ counts.processed }} / {{ counts.total }} processed</span>
      <span
        v-for="status in RESULT_STATUSES"
        :key="status"
        :class="{ 'summary-item--error': status === 'failed' && counts.failed }"
      >{{ counts[status] }} {{ ROW_STATUS[status].label }}</span>
      <span>{{ counts.pending }} remaining</span>
      <span v-if="phaseNote" class="summary-state">
        <i v-if="state.phase === 'done'" class="pi pi-flag-fill summary-state__icon" />
        {{ phaseNote }}
      </span>
    </div>
  </div>
</template>

<style scoped>
.progress-strip {
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  flex-shrink: 0;
}

.progress-strip__track {
  height: 6px;
  background: var(--color-border-default);
  border-radius: 3px;
  overflow: hidden;
}

.progress-strip__fill {
  height: 100%;
  background: var(--color-action-blue-dark);
  border-radius: 3px;
  transition: width 0.2s ease;
}

.progress-strip__summary {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 0.35rem 1rem;
  font-size: var(--text-md);
  color: var(--color-text-dim);
}

.summary-item--strong {
  color: var(--color-text-primary);
}

.summary-item--error {
  color: var(--color-action-red);
}

.summary-state {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  color: var(--color-text-primary);
}

.summary-state__icon {
  color: var(--color-primary-highlight);
}
</style>

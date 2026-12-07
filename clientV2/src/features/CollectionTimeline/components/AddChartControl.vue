<script setup>
import Select from 'primevue/select'
import { ref } from 'vue'

const props = defineProps({
  // Metrics still available to add: [{ key, label }].
  metrics: { type: Array, default: () => [] },
})
const emit = defineEmits(['add'])

// The Select is a transient picker, not a bound value: it resets to the
// placeholder after each pick so the same control can add another chart.
const model = ref(null)
function onSelect(key) {
  if (key) {
    emit('add', key)
  }
  model.value = null
}
</script>

<template>
  <div class="add-chart">
    <Select
      v-if="props.metrics.length"
      :model-value="model"
      :options="props.metrics"
      option-label="label"
      option-value="key"
      placeholder="+ Add a chart"
      class="add-chart-select"
      @update:model-value="onSelect"
    />
    <span v-else class="add-chart-none">All metrics charted</span>
  </div>
</template>

<style scoped>
.add-chart {
  display: flex;
  align-items: center;
}
/* Reads as a dashed "add" affordance rather than a populated field. */
.add-chart-select {
  min-width: 200px;
}
.add-chart-select :deep(.p-select) {
  background: transparent;
  border-style: dashed;
}
.add-chart-none {
  font-size: var(--text-md);
  color: var(--color-text-dim);
  font-style: italic;
}
</style>

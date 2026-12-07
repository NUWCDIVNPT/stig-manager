<script setup>
import SelectButton from 'primevue/selectbutton'
import { computed } from 'vue'
import { modeOptionsFor } from '../composables/useChartMode.js'
import ChartCard from './ChartCard.vue'
import TimelineLineChart from './TimelineLineChart.vue'

// One counter chart: a ChartCard whose header carries the Count / % toggle
// (when the metric has a `percentOf` denominator; the percent option reads
// `percentLabel`, '% Complete' by default) and whose canvas is bounded 0-100
// with a % suffix in percent mode. The parent owns the datasets (built in a
// computed) and the per-chart mode (useChartMode).
const props = defineProps({
  // Chart descriptor (see chartFor): { key, title, subtitle, percentOf?,
  // percentLabel?, zero? }
  chart: { type: Object, required: true },
  datasets: { type: Array, required: true },
  mode: { type: String, default: 'count' },
  tooltipMode: { type: String, default: 'nearest' },
  dismissible: { type: Boolean, default: false },
  legendScroll: { type: Boolean, default: false },
  // Legend rows, as ChartCard takes them.
  legend: { type: Array, default: null },
})
const emit = defineEmits(['update:mode', 'dismiss'])

const percent = computed(() => props.mode === 'percent')
const modeOptions = computed(() => modeOptionsFor(props.chart))
</script>

<template>
  <ChartCard
    :title="chart.title"
    :subtitle="chart.subtitle"
    :dismissible="dismissible"
    :legend-scroll="legendScroll"
    :legend="legend"
    @dismiss="emit('dismiss')"
  >
    <template #actions>
      <SelectButton
        v-if="chart.percentOf"
        class="mode-toggle"
        :model-value="mode"
        :options="modeOptions"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        @update:model-value="m => emit('update:mode', m)"
      />
    </template>
    <TimelineLineChart
      :series="datasets"
      :zero-message="chart.zero"
      :tooltip-mode="tooltipMode"
      :y-min="percent ? 0 : null"
      :y-max="percent ? 100 : null"
      :value-suffix="percent ? '%' : ''"
    />
  </ChartCard>
</template>

<style scoped>
/* Spacing lives on the toggle itself so a chart without one adds no gap. */
.mode-toggle { margin-left: 12px; }
</style>

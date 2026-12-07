<script setup>
import { computed } from 'vue'
import { coraRiskClass } from '../../../shared/lib.js'
import { TOOLTIPS } from '../../../shared/lib/tooltips.js'
import { CORA_COLOR, coraLatest, coraScore } from '../lib/coraAdapter.js'
import { toPoint } from '../lib/seriesRows.js'
import ChartCard from './ChartCard.vue'
import LegendItem from './LegendItem.vue'
import TimelineLineChart from './TimelineLineChart.vue'

// One CORA line (weighted risk %, lower is better) for a whole scope — the
// Collection rows or the per-Asset totals. Rows lacking the by-severity
// assigned fields yield null points, so the chart shows a gap, not a false 0.
const props = defineProps({
  // Snapshot rows (ordered ASC) carrying the by-severity triplets coraFromRow
  // reads.
  rows: { type: Array, required: true },
})

const series = computed(() => ([{
  label: 'CORA',
  color: CORA_COLOR,
  data: props.rows.map(r => toPoint(r, coraScore(r))),
}]))

const latestCora = computed(() => coraLatest(props.rows))
const latestLabel = computed(() => latestCora.value ? `${Math.round(latestCora.value.weightedAvg)}%` : '—')
const rating = computed(() => latestCora.value?.riskRating || '')
</script>

<template>
  <ChartCard title="CORA" subtitle="Weighted risk over time (lower is better)">
    <TimelineLineChart
      :series="series"
      tooltip-mode="index"
      :y-min="0"
      :y-max="100"
      value-suffix="%"
      no-zero-state
    />
    <template #legend>
      <LegendItem :color="CORA_COLOR" label="CORA" :count="latestLabel" :tip="TOOLTIPS.timelineLegend.latest">
        <template #meta>
          <!-- Rating pill in the same fill the dashboard CORA card uses. -->
          <span v-if="rating" class="risk-pill" :class="coraRiskClass(rating)">{{ rating }}</span>
        </template>
      </LegendItem>
    </template>
  </ChartCard>
</template>

<style scoped>
.risk-pill {
  font-size: var(--text-sm);
  font-weight: 600;
  text-transform: uppercase;
  border-radius: 3px;
  padding: 0 5px;
}
</style>

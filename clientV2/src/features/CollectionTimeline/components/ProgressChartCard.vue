<script setup>
import { computed } from 'vue'
import { formatNumber } from '../../../shared/lib.js'
import { useComposition } from '../composables/useComposition.js'
import ChartCard from './ChartCard.vue'
import LegendItem from './LegendItem.vue'
import TimelineLineChart from './TimelineLineChart.vue'

// Progress as a stacked composition funnel (Saved -> Submitted -> Accepted,
// plus the Rejected setback), each band a share of total checks. Unassessed is
// the unfilled space above the stack. The bands + legend logic live in
// useComposition; this card gives the Collection view and the per-Asset view
// the identical rendering.
const props = defineProps({
  // Snapshot rows (ordered ASC) carrying accepted/submitted/rejected/
  // assessedCount/ruleCount — Collection rows or per-Asset sums across STIGs.
  rows: { type: Array, required: true },
})

const { series, totalChecks, latest, latestTip, bands } = useComposition(computed(() => props.rows))
</script>

<template>
  <ChartCard title="Progress" subtitle="Share of all checks by workflow stage">
    <TimelineLineChart
      :series="series"
      :is-stacked="true"
      zero-message="No checks in this range"
      :y-min="0"
      :y-max="100"
      value-suffix="%"
    />
    <template #legend>
      <LegendItem
        v-for="b in bands"
        :key="b.label"
        :color="b.color"
        :label="b.label"
        :count="latest(b)"
        :tip="latestTip(b)"
      />
      <div class="legend-total">
        <span class="legend-total-label">Total checks</span>
        <span class="legend-total-count">{{ formatNumber(totalChecks) }}</span>
      </div>
    </template>
  </ChartCard>
</template>

<style scoped>
/* Denominator footer: the rule count the percentages are taken against. Laid
   out by the legend list like a band row, with the chip slot left unfilled. */
.legend-total {
  margin-top: 3px;
  padding-top: 6px;
  border-top: 1px solid var(--color-border-light);
  font-size: var(--text-md);
}
/* Legend below the chart: the total is one more item in the flow. */
.chart-stack--legends-below .legend-total {
  margin-top: 0;
  padding-top: 0;
  border-top: none;
}
@container chart-stack (max-width: 640px) {
  .legend-total {
    margin-top: 0;
    padding-top: 0;
    border-top: none;
  }
}
.legend-total-label {
  color: var(--color-text-dim);
}
.legend-total-count {
  font-weight: 600;
  color: var(--color-text-primary);
}
</style>

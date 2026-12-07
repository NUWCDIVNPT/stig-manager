<script setup>
import { computed } from 'vue'
import { useChartMode } from '../composables/useChartMode.js'
import { useChartsByKey } from '../composables/useChartsByKey.js'
import { useCustomCharts } from '../composables/useCustomCharts.js'
import { useViewChoices } from '../composables/useViewChoices.js'
import { chartFor, COLLECTION_METRICS, INVENTORY_METRICS, SEVERITY_METRICS } from '../lib/metricCatalog.js'
import { formatMetricValue, latestOf, metricLegend, metricLines } from '../lib/seriesRows.js'
import AddChartControl from './AddChartControl.vue'
import ChartCard from './ChartCard.vue'
import CoraChartCard from './CoraChartCard.vue'
import MetricChartCard from './MetricChartCard.vue'
import ProgressChartCard from './ProgressChartCard.vue'
import TimelineLineChart from './TimelineLineChart.vue'

const props = defineProps({
  // Rows from /metrics/snapshots/collection — assumed ordered by snapshotAt ASC
  series: { type: Array, required: true },
})

// Card 2 — Findings by Severity. Separate lines, not a stack: a CAT 1 is far
// more serious than a CAT 3, so summing them into one stacked total would be
// misleading. Most-severe first so CAT 1 leads the legend.
const findingsSeries = computed(() => metricLines(props.series, SEVERITY_METRICS))
const findingsLegend = computed(() => metricLegend(props.series, SEVERITY_METRICS))

// Card 3 — Inventory
const inventorySeries = computed(() => metricLines(props.series, INVENTORY_METRICS))
const inventoryLegend = computed(() => metricLegend(props.series, INVENTORY_METRICS))

// Ad-hoc "+ Add a chart" charts. Each pick is one Collection-wide counter drawn
// as a single line; metrics with a `percentOf` get the Count / % Complete toggle
// (no Composition — that framing only applies to the stacked Progress funnel).
const { addedKeys, chartMode } = useViewChoices('collection')
const { addedMetrics, addableMetrics, add, remove } = useCustomCharts(COLLECTION_METRICS, [], addedKeys)
const { modeFor, setMode, pointValue, chartPoint, latestTip } = useChartMode(chartMode)
const customChartsByKey = useChartsByKey(addedMetrics, (m) => {
  const mode = modeFor(m)
  const valueOf = r => pointValue(r, m, mode)
  return {
    chart: chartFor(m),
    datasets: [{ label: m.label, color: m.color, data: props.series.map(r => chartPoint(r, m, mode)) }],
    legend: [{ ...m, count: formatMetricValue(latestOf(props.series, valueOf), mode), tip: latestTip(props.series, m, mode) }],
  }
})
</script>

<template>
  <div class="timeline-views">
    <!-- Card 1 — Progress, as a stacked composition funnel. -->
    <ProgressChartCard :rows="series" />

    <!-- Card 1b — CORA. The weighted risk (0-100, lower is better) computed per
         snapshot from the by-severity assigned/assessed/findings, using the same
         calculateCora as the live CORA badge. One line for the whole Collection. -->
    <CoraChartCard :rows="series" />

    <ChartCard title="Findings by Severity" subtitle="Open Findings over time" :legend="findingsLegend">
      <TimelineLineChart :series="findingsSeries" zero-message="No open Findings in this range" />
    </ChartCard>

    <ChartCard title="Inventory" subtitle="Assets, STIGs, Checklists" min-height="180px" :legend="inventoryLegend">
      <TimelineLineChart :series="inventorySeries" />
    </ChartCard>

    <MetricChartCard
      v-for="m in addedMetrics"
      :key="`custom-${m.key}`"
      :chart="customChartsByKey.get(m.key).chart"
      :datasets="customChartsByKey.get(m.key).datasets"
      :legend="customChartsByKey.get(m.key).legend"
      :mode="modeFor(m)"
      tooltip-mode="index"
      dismissible
      @update:mode="mode => setMode(m, mode)"
      @dismiss="remove(m.key)"
    />

    <AddChartControl :metrics="addableMetrics" @add="add" />
  </div>
</template>

<style scoped>
.timeline-views {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
</style>

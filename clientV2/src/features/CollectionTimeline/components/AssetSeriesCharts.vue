<script setup>
import { computed } from 'vue'
import { colorMapFor } from '../../../shared/lib/palette.js'
import { useChartMode } from '../composables/useChartMode.js'
import { useChartsByKey } from '../composables/useChartsByKey.js'
import { useCustomCharts } from '../composables/useCustomCharts.js'
import { useViewChoices } from '../composables/useViewChoices.js'
import { chartFor, chartsFor, PER_GROUP_METRICS, SEVERITY_METRICS } from '../lib/metricCatalog.js'
import { markRevisionChanges } from '../lib/revisionMarkers.js'
import { formatMetricValue, groupRows, latestOf, metricLegend, metricLines } from '../lib/seriesRows.js'
import AddChartControl from './AddChartControl.vue'
import ChartCard from './ChartCard.vue'
import CoraChartCard from './CoraChartCard.vue'
import MetricChartCard from './MetricChartCard.vue'
import ProgressChartCard from './ProgressChartCard.vue'
import TimelineLineChart from './TimelineLineChart.vue'

const props = defineProps({
  // Rows from /metrics/snapshots/stig scoped to one Asset, already filtered to
  // the Asset's *current* STIGs: one row per (snapshotAt, STIG).
  series: { type: Array, required: true },
})

// --- Whole-Asset aggregation: one row per snapshot, counters summed across STIGs ---
const SUM_KEYS = [
  'ruleCount',
  'assessedCount',
  'accepted',
  'submitted',
  'rejected',
  'saved',
  'pass',
  'fail',
  'notapplicable',
  'highCount',
  'mediumCount',
  'lowCount',
  'assessedHighCount',
  'assessedMediumCount',
  'assessedLowCount',
]
// The CORA denominators, frozen on every row at capture. null until a row
// supplies one, so totals built from rows without them chart a CORA gap
// rather than a false 0.
const ASSIGNED_KEYS = ['assignedHighCount', 'assignedMediumCount', 'assignedLowCount']

// Each aggregate also carries the per-STIG contribution to each severity
// count (`breakdown`), collected in the same pass, so the Findings tooltip can
// attribute the Asset total to the STIGs that make it up. Rows arrive ordered
// by snapshotAt ASC and the Map keeps first-insertion order, so the aggregates
// come out in snapshot order.
const assetTotals = computed(() => {
  const bySnap = new Map()
  for (const r of props.series) {
    let agg = bySnap.get(r.snapshotAt)
    if (!agg) {
      agg = {
        snapshotAt: r.snapshotAt,
        isCurrent: !!r.isCurrent,
        ...Object.fromEntries(SUM_KEYS.map(k => [k, 0])),
        ...Object.fromEntries(ASSIGNED_KEYS.map(k => [k, null])),
        breakdown: Object.fromEntries(SEVERITY_METRICS.map(s => [s.key, []])),
      }
      bySnap.set(r.snapshotAt, agg)
    }
    for (const k of SUM_KEYS) {
      agg[k] += Number(r[k] || 0)
    }
    for (const k of ASSIGNED_KEYS) {
      if (r[k] != null) {
        agg[k] = (agg[k] || 0) + Number(r[k])
      }
    }
    for (const s of SEVERITY_METRICS) {
      const v = Number(r[s.key] || 0)
      if (v > 0) {
        agg.breakdown[s.key].push({ label: r.benchmarkId, value: v })
      }
    }
  }
  const totals = Array.from(bySnap.values())
  for (const t of totals) {
    for (const list of Object.values(t.breakdown)) {
      list.sort((a, b) => b.value - a.value)
    }
  }
  return totals
})

// --- Per-STIG grouping (drives the Assessed-per-STIG chart + any custom ones) ---
const groups = computed(() => groupRows(props.series, r => r.benchmarkId, r => ({ label: r.benchmarkId })))

// Line colors by position in the STIG list (distinct up to a palette's worth).
const colorByKey = computed(() => colorMapFor(groups.value.map(g => g.key)))

// Per-chart count/% toggle for the per-STIG metric charts that have a denominator.
const { addedKeys, chartMode } = useViewChoices('asset')
const { modeFor, setMode, pointValue, chartPoint, latestTip } = useChartMode(chartMode)

// The Assessed-per-STIG chart is fixed; "+ Add a chart" offers the rest.
const [ASSESSED_CHART] = chartsFor(['assessedCount'], 'STIG')
const { addedMetrics, addableMetrics, add, remove } = useCustomCharts(PER_GROUP_METRICS, [ASSESSED_CHART.key], addedKeys)
const customCharts = computed(() => addedMetrics.value.map(m => chartFor(m, 'STIG')))
const allCharts = computed(() => [ASSESSED_CHART, ...customCharts.value])

// The whole-Asset line on a percent chart: the counter summed across the
// Asset's STIGs as a share of the summed denominator. Percent mode only; a
// summed count would dwarf the per-STIG lines it sits among.
const OVERALL = { key: '__overall', label: 'Overall', color: 'var(--color-text-primary)', emphasis: true }

// One line per STIG plus that chart's legend (the latest value per line, so
// each colored line is identifiable with its figure), keyed by chart.
const stigChartsByKey = useChartsByKey(allCharts, (chart) => {
  const mode = modeFor(chart)
  const valueOf = r => pointValue(r, chart, mode)
  const lines = groups.value.map(g => ({ key: g.key, label: g.label, color: colorByKey.value.get(g.key), rows: g.rows }))
  if (mode === 'percent') {
    lines.unshift({ ...OVERALL, rows: assetTotals.value })
  }
  return {
    // Reversed so Overall, which leads the legend, is drawn beneath the STIG
    // lines (the chart paints its first dataset on top).
    datasets: lines.toReversed().map(l => ({
      label: l.label,
      color: l.color,
      emphasis: l.emphasis,
      // Carry the revision so the tooltip can name the revision at each point.
      data: markRevisionChanges(l.rows.map(r => chartPoint(r, chart, mode, { rev: r.revisionStr }))),
    })),
    legend: lines.map(l => ({
      key: l.key,
      label: l.label,
      color: l.color,
      count: formatMetricValue(latestOf(l.rows, valueOf), mode),
      tip: latestTip(l.rows, chart, mode),
    })),
  }
})

// Findings by Severity (whole Asset). Three separate lines (a CAT 1 is not a
// CAT 3, so no stacked total); each point carries the per-STIG breakdown.
const severitySeries = computed(() => metricLines(assetTotals.value, SEVERITY_METRICS, (t, m) => ({ breakdown: t.breakdown[m.key] })))
const severityLegend = computed(() => metricLegend(assetTotals.value, SEVERITY_METRICS))
</script>

<template>
  <div v-if="groups.length === 0" class="empty-note">
    No per-STIG data for this Asset in the selected range.
  </div>

  <div v-else class="asset-charts">
    <!-- Assessed, one line per STIG (plus the whole-Asset line in percent mode) -->
    <MetricChartCard
      :chart="ASSESSED_CHART"
      :datasets="stigChartsByKey.get(ASSESSED_CHART.key).datasets"
      :legend="stigChartsByKey.get(ASSESSED_CHART.key).legend"
      :mode="modeFor(ASSESSED_CHART)"
      legend-scroll
      @update:mode="m => setMode(ASSESSED_CHART, m)"
    />

    <!-- Findings by Severity, whole Asset; per-STIG contributions in the tooltip -->
    <ChartCard title="Findings by Severity" subtitle="Open Findings across every STIG on this Asset" :legend="severityLegend">
      <TimelineLineChart :series="severitySeries" tooltip-mode="nearest" zero-message="No open Findings in this range" />
    </ChartCard>

    <!-- Progress composition, whole Asset — same card as the Collection view -->
    <ProgressChartCard :rows="assetTotals" />

    <!-- CORA, whole Asset — one line from the by-severity totals summed above -->
    <CoraChartCard :rows="assetTotals" />

    <!-- Ad-hoc per-STIG charts -->
    <MetricChartCard
      v-for="chart in customCharts"
      :key="`custom-${chart.key}`"
      :chart="chart"
      :datasets="stigChartsByKey.get(chart.key).datasets"
      :legend="stigChartsByKey.get(chart.key).legend"
      :mode="modeFor(chart)"
      dismissible
      legend-scroll
      @update:mode="m => setMode(chart, m)"
      @dismiss="remove(chart.key)"
    />

    <AddChartControl :metrics="addableMetrics" @add="add" />
  </div>
</template>

<style scoped>
.asset-charts {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.empty-note {
  padding: 24px;
  text-align: center;
  color: var(--color-text-dim);
}
</style>

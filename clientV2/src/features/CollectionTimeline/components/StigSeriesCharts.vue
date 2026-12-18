<script setup>
import { computed } from 'vue'
import GridSearch from '../../../components/common/GridSearch.vue'
import { formatNumber } from '../../../shared/lib.js'
import { colorMapFor } from '../../../shared/lib/palette.js'
import { useChartMode } from '../composables/useChartMode.js'
import { useChartsByKey } from '../composables/useChartsByKey.js'
import { useCustomCharts } from '../composables/useCustomCharts.js'
import { useGroupSelection } from '../composables/useGroupSelection.js'
import { useViewChoices } from '../composables/useViewChoices.js'
import { coraScore } from '../lib/coraAdapter.js'
import { chartFor, chartsFor, PER_GROUP_METRICS } from '../lib/metricCatalog.js'
import { markRevisionChanges } from '../lib/revisionMarkers.js'
import { groupRows, keysAtLatestPoint, latestOf, metricValue, toPoint } from '../lib/seriesRows.js'
import AddChartControl from './AddChartControl.vue'
import ChartCard from './ChartCard.vue'
import ChartStack from './ChartStack.vue'
import MetricChartCard from './MetricChartCard.vue'
import TimelineLineChart from './TimelineLineChart.vue'
import TimelinePaneLayout from './TimelinePaneLayout.vue'

// The per-STIG view: fixed counter charts, a per-STIG CORA chart, ad-hoc
// "+ Add a chart" charts, and one shared selection panel (every chart plots the
// same checked STIGs). One line per STIG: a Collection runs a single revision
// of a STIG at any given time, so a mid-range revision bump stays one
// continuous line — the per-point revision is surfaced in the chart tooltip.
// A STIG with history in the range that is no longer assigned is listed apart
// from the assigned ones, unchecked, and is left out of the totals.
const props = defineProps({
  // Rows shaped like /metrics/snapshots/stig, aggregated per STIG across every
  // Asset in the Collection: [{ snapshotAt, benchmarkId, revisionStr, ruleCount, ...counters }]
  series: { type: Array, required: true },
  // Optional benchmarkId to isolate in the panel on entry (set by a graph-icon link).
  focusKey: { type: String, default: null },
})
const emit = defineEmits(['clear-focus'])

// Held by the tab so they survive this view being unmounted and remounted.
const { addedKeys, chartMode, shownKeys, hiddenKeys } = useViewChoices('stig')

// The chart cannot plot a great many STIGs legibly, so we open with the
// largest N (by Checks) selected and let the user add/remove the rest from the
// shared panel.
const MAX_DEFAULT_VISIBLE = 12

// `removed` marks a STIG that is not assigned at the latest point of the series.
const groups = computed(() => {
  const assigned = keysAtLatestPoint(props.series, r => r.benchmarkId)
  return groupRows(props.series, r => r.benchmarkId, r => ({ label: r.benchmarkId, removed: !assigned.has(r.benchmarkId) }))
})

// When a removed STIG was last captured, shown in place of its counts.
function lastCapturedOf(g) {
  return new Date(g.rows.at(-1).snapshotAt).toLocaleDateString()
}

// Distinct Assets in the STIG at the latest point.
function assetsOf(g) {
  return Number(g.rows.at(-1)?.assetCount || 0)
}

// Total Checks (rule count) for the STIG at the latest point — the size/weight
// used for the panel order and the default top-N (mirrors the dashboard STIG
// grid column).
function checksOf(g) {
  return Number(g.rows.at(-1)?.ruleCount || 0)
}

// The Assets column is meaningful when a STIG spans several Assets; it hides
// when none does (e.g. a one-Asset Collection).
const showAssets = computed(() => groups.value.some(g => assetsOf(g) > 1))

const {
  visibleGroups,
  isHidden,
  toggle,
  search,
  panelRows,
  removedRows,
  allFilteredVisible,
  someFilteredVisible,
  toggleAllFiltered,
  defaultCapped,
} = useGroupSelection({
  groups,
  focusKey: () => props.focusKey,
  shownKeys,
  hiddenKeys,
  sortValue: checksOf,
  maxDefaultVisible: MAX_DEFAULT_VISIBLE,
  onUserChange: () => emit('clear-focus'),
})

const { modeFor, setMode, chartPoint } = useChartMode(chartMode)

// Each fixed chart plots the focused STIGs for one catalog counter.
const FIXED_KEYS = ['assessedCount', 'highCount', 'accepted']
const CHARTS = chartsFor(FIXED_KEYS, 'STIG')

// Ad-hoc "+ Add a chart" charts. The pulldown offers any counter not already
// shown as a fixed chart above; each pick becomes another per-STIG chart (same
// build/mode machinery), dismissable with its ×.
const { addedMetrics, addableMetrics, add, remove } = useCustomCharts(PER_GROUP_METRICS, FIXED_KEYS, addedKeys)
const customCharts = computed(() => addedMetrics.value.map(m => chartFor(m, 'STIG')))
const allCharts = computed(() => [...CHARTS, ...customCharts.value])

// Line colors by position among the visible STIGs, so up to a palette's worth
// of selected lines are always distinct (a hash of the id collided often).
// Hidden rows have no color; the panel swatch goes blank for them.
const colorByKey = computed(() => colorMapFor(visibleGroups.value.map(g => g.key)))
const colorOf = g => colorByKey.value.get(g.key) ?? 'transparent'

// One line per focused STIG, each point built by `pointOf(row, extras)`. The
// revision rides on each point so the tooltip can name the revision in effect
// at that moment.
function stigLines(pointOf) {
  return visibleGroups.value.map(g => ({
    label: g.label,
    color: colorOf(g),
    data: markRevisionChanges(g.rows.map(r => pointOf(r, { rev: r.revisionStr }))),
  }))
}

const datasetsByKey = useChartsByKey(allCharts, (chart) => {
  const mode = modeFor(chart)
  return stigLines((r, extras) => chartPoint(r, chart, mode, extras))
})

// CORA (weighted risk %, lower is better) per visible STIG — one line each.
const coraDatasets = computed(() => stigLines((r, extras) => toPoint(r, coraScore(r), extras)))

// Totals summarize the plotted STIGs for the fixed charts so the numbers track
// the charts. A removed STIG is left out even when plotted: its latest figures
// are from its last capture, not from the point the others are read at.
const TOTALS = FIXED_KEYS.map(k => PER_GROUP_METRICS.find(m => m.key === k))
const totalGroups = computed(() => visibleGroups.value.filter(g => !g.removed))
const totals = computed(() => TOTALS.map((m) => {
  const valueOf = r => metricValue(r, m)
  const latest = totalGroups.value.reduce((acc, g) => acc + (latestOf(g.rows, valueOf) ?? 0), 0)
  return { label: m.short ?? m.label, latest: formatNumber(latest) }
}))

const totalsPrefix = computed(() => {
  const n = totalGroups.value.length
  const assigned = totalGroups.value.length < visibleGroups.value.length ? 'assigned ' : ''
  return `Across ${n} ${assigned}${n === 1 ? 'STIG' : 'STIGs'}:`
})
</script>

<template>
  <div class="group-views">
    <div v-if="groups.length === 0" class="empty-note">
      No per-STIG data in the selected range.
    </div>

    <TimelinePaneLayout v-else>
      <div v-if="visibleGroups.length === 0" class="empty-note">
        No STIGs selected — check one in the panel to plot it.
      </div>

      <ChartStack v-else>
        <MetricChartCard
          v-for="chart in CHARTS"
          :key="chart.key"
          :chart="chart"
          :datasets="datasetsByKey.get(chart.key)"
          :mode="modeFor(chart)"
          @update:mode="m => setMode(chart, m)"
        />

        <ChartCard title="CORA (per STIG)" subtitle="Weighted risk over time, one line per STIG (lower is better)">
          <TimelineLineChart
            :series="coraDatasets"
            tooltip-mode="nearest"
            :y-min="0"
            :y-max="100"
            value-suffix="%"
            no-zero-state
          />
        </ChartCard>

        <MetricChartCard
          v-for="chart in customCharts"
          :key="`custom-${chart.key}`"
          :chart="chart"
          :datasets="datasetsByKey.get(chart.key)"
          :mode="modeFor(chart)"
          dismissible
          @update:mode="m => setMode(chart, m)"
          @dismiss="remove(chart.key)"
        />

        <AddChartControl :metrics="addableMetrics" @add="add" />

        <p v-if="totalGroups.length" class="totals-summary">
          {{ totalsPrefix }}
          <span v-for="(t, i) in totals" :key="t.label">{{ t.label }} {{ t.latest }}{{ i < totals.length - 1 ? ',' : '' }}</span>
        </p>
      </ChartStack>

      <template #panel>
        <!-- One shared control panel for every chart (they share selection). -->
        <aside class="group-panel">
          <div class="panel-head">
            <span class="panel-title">STIGs</span>
            <span class="panel-count">{{ visibleGroups.length }} of {{ groups.length }} shown</span>
          </div>

          <GridSearch v-model="search" class="panel-search" placeholder="Filter STIGs…" label="Filter STIGs" />

          <div class="panel-toolbar">
            <label class="select-all">
              <input
                type="checkbox"
                :checked="allFilteredVisible"
                :indeterminate.prop="someFilteredVisible"
                @change="toggleAllFiltered"
              >
              <span>{{ search ? 'Matches' : 'STIG' }}</span>
            </label>
            <span class="col-nums">
              <span v-if="showAssets" class="col-num">Assets</span>
              <span class="col-num">Checks</span>
            </span>
          </div>

          <div class="panel-list">
            <label
              v-for="g in panelRows"
              :key="g.key"
              class="panel-row"
              :class="{ off: isHidden(g.key) }"
            >
              <input type="checkbox" :checked="!isHidden(g.key)" @change="toggle(g.key)">
              <span class="swatch" :style="{ backgroundColor: colorOf(g) }" />
              <span class="row-name" :title="g.label">{{ g.label }}</span>
              <span class="row-nums">
                <span v-if="showAssets" class="row-num">{{ formatNumber(assetsOf(g)) }}</span>
                <span class="row-num">{{ formatNumber(checksOf(g)) }}</span>
              </span>
            </label>
            <template v-if="removedRows.length">
              <div class="panel-subhead" title="Has history in this range but is not assigned at its latest point">
                No longer assigned
              </div>
              <label
                v-for="g in removedRows"
                :key="g.key"
                class="panel-row"
                :class="{ off: isHidden(g.key) }"
              >
                <input type="checkbox" :checked="!isHidden(g.key)" @change="toggle(g.key)">
                <span class="swatch" :style="{ backgroundColor: colorOf(g) }" />
                <span class="row-name" :title="g.label">{{ g.label }}</span>
                <span class="row-note">last captured {{ lastCapturedOf(g) }}</span>
              </label>
            </template>
            <p v-if="panelRows.length === 0 && removedRows.length === 0" class="panel-empty">
              No STIGs match “{{ search }}”.
            </p>
          </div>

          <p v-if="defaultCapped" class="panel-note">
            Opens with the {{ MAX_DEFAULT_VISIBLE }} largest by Checks — check any STIG to add its line.
          </p>
        </aside>
      </template>
    </TimelinePaneLayout>
  </div>
</template>

<style scoped>
.group-views {
  height: 100%;
  min-height: 0;
}
.empty-note {
  padding: 24px;
  text-align: center;
  color: var(--color-text-dim);
}
.totals-summary {
  font-size: var(--text-md);
  color: var(--color-text-dim);
  margin: 0;
}
.totals-summary span { margin-right: 12px; }

/* --- Shared selection panel --- */
.group-panel {
  width: 360px;
  /* As tall as its rows need, up to the pane's height; the list scrolls past that. */
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  background: var(--color-background-subtle);
  border: 1px solid var(--color-border-light);
  border-radius: 8px;
}
.panel-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
}
.panel-title {
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text-primary);
}
.panel-count {
  font-size: var(--text-sm);
  color: var(--color-text-dim);
}
.panel-search {
  --checklist-control-height: 2rem;
}
.panel-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 4px 4px;
  border-bottom: 1px solid var(--color-border-light);
  font-size: var(--text-sm);
  color: var(--color-text-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.select-all {
  display: flex;
  align-items: center;
  gap: 6px;
  cursor: pointer;
}
.panel-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.panel-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 3px 4px;
  border-radius: 5px;
  cursor: pointer;
  font-size: var(--text-md);
}
.panel-row:hover { background: var(--color-background-light); }
.panel-row.off { opacity: 0.5; }
.panel-row input,
.select-all input {
  flex-shrink: 0;
  cursor: pointer;
  accent-color: var(--metrics-status-chart-assessed);
}
.swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  flex-shrink: 0;
}
.row-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--color-text-primary);
}
.col-nums,
.row-nums {
  flex-shrink: 0;
  display: flex;
  gap: 12px;
}
.col-num,
.row-num {
  min-width: 42px;
  text-align: right;
}
.row-num {
  font-weight: 600;
  color: var(--color-text-primary);
  font-variant-numeric: tabular-nums;
}
/* Heading over the STIGs that are no longer assigned. */
.panel-subhead {
  margin-top: 8px;
  padding: 6px 4px 4px;
  border-top: 1px solid var(--color-border-light);
  font-size: var(--text-sm);
  color: var(--color-text-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.row-note {
  flex-shrink: 0;
  font-size: var(--text-sm);
  color: var(--color-text-dim);
}
.panel-empty {
  padding: 12px;
  text-align: center;
  color: var(--color-text-dim);
  font-size: var(--text-md);
}
.panel-note {
  margin: 0;
  padding-top: 6px;
  border-top: 1px solid var(--color-border-light);
  font-size: var(--text-md);
  color: var(--color-text-dim);
}

@media (max-width: 900px) {
  .group-views { height: auto; }
  .group-panel {
    width: 100%;
    max-height: 360px;
  }
}
</style>

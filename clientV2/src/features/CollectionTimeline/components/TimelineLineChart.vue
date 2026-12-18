<script setup>
import Chart from 'primevue/chart'
import { computed, shallowRef, useTemplateRef, watch } from 'vue'
import { applyChartDefaults } from '../../../shared/lib/chartDefaults.js'
import { resolveColor, withAlpha } from '../../../shared/lib/colorUtils.js'

const props = defineProps({
  // Each series: { label, color, data: [{ x: Date, y: number }] }. A series
  // flagged `emphasis` draws heavier (an aggregate line among its parts).
  series: { type: Array, required: true },
  // When true, datasets stack vertically (the Progress composition)
  isStacked: { type: Boolean, default: false },
  // Optional Y-axis range
  yMin: { type: Number, default: null },
  yMax: { type: Number, default: null },
  // Message shown in place of the chart when every plotted value is zero.
  zeroMessage: { type: String, default: 'All values are zero in this range' },
  // List the tooltip's lines largest first, so the list reads top to bottom
  // like the chart. For charts with one line per STIG; a chart of fixed
  // categories (CAT 1 / 2 / 3) keeps its series order.
  tooltipRanked: { type: Boolean, default: false },
  // Unit suffix appended to tick labels and tooltip values (e.g. '%').
  valueSuffix: { type: String, default: '' },
  // Suppress the "all zero" swap-in panel. For a bounded 0-100 metric (CORA %),
  // an all-zero series is meaningful (no risk) and reads fine as a flat line, so
  // the count-oriented zero panel would be misleading.
  noZeroState: { type: Boolean, default: false },
})

applyChartDefaults()

// True when there is data but every plotted point is zero. Counts (Findings,
// Accepted, etc.) often sit flat at zero, where a line pinned to the axis reads
// as a broken chart — so we swap in an explicit "all zero" panel instead.
const allZero = computed(() => {
  if (props.noZeroState) {
    return false
  }
  const series = props.series || []
  let hasPoint = false
  for (const ds of series) {
    for (const p of (ds.data || [])) {
      hasPoint = true
      if (Number(p.y) !== 0) {
        return false
      }
    }
  }
  return hasPoint
})

const chartData = computed(() => {
  const ringBg = resolveColor('var(--color-background-subtle)')
  return {
    datasets: (props.series || []).map((s) => {
      const color = resolveColor(s.color)
      return {
        label: s.label,
        data: s.data,
        // Optional one-line tooltip note (e.g. explaining a cumulative series).
        note: s.note,
        borderColor: color,
        backgroundColor: props.isStacked ? withAlpha(color, 0.6) : 'transparent',
        fill: props.isStacked,
        borderWidth: s.emphasis ? 3.5 : 2,
        // Points are hidden except two markers: the appended live "now" point
        // (hollow ring, reads as current state rather than a captured snapshot)
        // and revision-change points (solid diamond — the step there is
        // benchmark churn, not assessment work; the tooltip notes name the
        // transition).
        pointRadius: ctx => (ctx.raw?.live ? 4.5 : ctx.raw?.revChange ? 5 : 0),
        pointHoverRadius: ctx => (ctx.raw?.live || ctx.raw?.revChange ? 6 : 4),
        pointStyle: ctx => (ctx.raw?.revChange ? 'rectRot' : 'circle'),
        pointBackgroundColor: ctx => (ctx.raw?.live ? ringBg : color),
        pointBorderColor: color,
        pointBorderWidth: ctx => (ctx.raw?.live ? 2 : 0),
        tension: 0.15,
      }
    }),
  }
})

// --- Tooltip ---
// The tooltip is an element over the page (see the template), not a drawing on
// the canvas: a list of a dozen lines is taller than the canvas, which clips
// whatever is drawn on it.
const MAX_TIP_ROWS = 20
const MAX_BREAKDOWN_ROWS = 8

// One row per line at the hovered capture. The revision in effect follows the
// STIG id, so a per-STIG line carries its revision here and not in the static
// legend. A point's `detail` trails the value (the counts behind a percent).
// A point's `breakdown` ({ label, value } list attributing a total to its
// parts, as each STIG's share of an Asset's severity count) is listed under
// its row.
function tipRow(item) {
  const name = item.dataset.label
  const rev = item.raw?.rev
  const value = props.valueSuffix
    ? `${Math.round(item.parsed?.y ?? 0)}${props.valueSuffix}`
    : item.formattedValue
  const detail = item.raw?.detail
  const parts = item.raw?.breakdown ?? []
  return {
    color: item.dataset.borderColor,
    name: rev && name ? `${name} (${rev})` : name,
    value: detail ? `${value} (${detail})` : String(value),
    parts: parts.slice(0, MAX_BREAKDOWN_ROWS),
    moreParts: Math.max(0, parts.length - MAX_BREAKDOWN_ROWS),
  }
}

// Dimmed lines below the rows, only where a line or point supplies them: a
// series `note` (what a cumulative line rolls up) and a revision change at
// this point (so the step is not read as posture change).
function tipNotes(items) {
  const lines = []
  for (const it of items) {
    const name = it.dataset.label
    if (it.dataset.note) {
      lines.push(`${name}: ${it.dataset.note}`)
    }
    const rc = it.raw?.revChange
    if (rc) {
      lines.push(`${name}: revision changed ${rc.from} → ${rc.to}`)
    }
  }
  return lines
}

const tip = shallowRef(null)

// Chart.js calls this whenever the hovered capture changes and once more, with
// nothing active, when the cursor leaves.
function showTip({ chart, tooltip }) {
  const items = tooltip.opacity ? (tooltip.dataPoints ?? []) : []
  if (!items.length) {
    tip.value = null
    return
  }
  const shown = items.slice(0, MAX_TIP_ROWS)
  const box = chart.canvas.getBoundingClientRect()
  tip.value = {
    // items[0].label is the tooltipFormat date; the current-state point says so.
    title: items.some(i => i.raw?.live) ? `${items[0].label} · Current state` : items[0].label,
    rows: shown.map(tipRow),
    more: items.length - shown.length,
    notes: tipNotes(shown),
    x: box.left + tooltip.caretX,
    y: box.top + tooltip.caretY,
    // Open toward the wider side of the chart.
    opensLeft: tooltip.caretX > chart.width / 2,
  }
}

// Beside the hovered points and level with them, then held inside the window.
// Its size is only known once the rows are in the page, hence the post-flush
// read.
const TIP_GAP = 14
const TIP_MARGIN = 8
const tipEl = useTemplateRef('tipEl')
const tipAt = shallowRef({ left: 0, top: 0 })
const within = (v, size, limit) => Math.max(TIP_MARGIN, Math.min(v, limit - size - TIP_MARGIN))
watch(tip, (t) => {
  if (!t) {
    return
  }
  const width = tipEl.value?.offsetWidth ?? 0
  const height = tipEl.value?.offsetHeight ?? 0
  tipAt.value = {
    left: within(t.opensLeft ? t.x - TIP_GAP - width : t.x + TIP_GAP, width, window.innerWidth),
    top: within(t.y - height / 2, height, window.innerHeight),
  }
}, { flush: 'post' })

const chartOptions = computed(() => {
  const tickColor = resolveColor('var(--color-text-dim)')
  const gridColor = resolveColor('var(--color-border-light)')
  return {
    responsive: true,
    maintainAspectRatio: false,
    // Every line's point at the capture nearest the cursor. Matched by date and
    // not by position in the line: a STIG assigned partway through the range
    // has a shorter line, and its nth point is another day's capture.
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        enabled: false,
        external: showTip,
        ...(props.tooltipRanked ? { itemSort: (a, b) => b.parsed.y - a.parsed.y } : {}),
      },
    },
    scales: {
      x: {
        type: 'time',
        time: {
          // Snapshots are captured at most once a day, so never let auto-tick
          // generation drop below day steps. Without this a short range (7d)
          // ticks every few hours and once-a-day captures read as several
          // points a day. The tooltip keeps the exact capture time.
          minUnit: 'day',
          tooltipFormat: 'PP HH:mm',
          displayFormats: {
            day: 'MMM d',
            week: 'MMM d',
            month: 'MMM yyyy',
          },
        },
        grid: { color: gridColor },
        ticks: { color: tickColor },
      },
      y: {
        stacked: props.isStacked,
        // Plotted values are counts (never negative), so floor the axis at 0
        // unless a caller explicitly overrides yMin. This keeps Chart.js from
        // autoscaling into negative territory for small/flat series.
        min: props.yMin ?? 0,
        max: props.yMax ?? undefined,
        grid: { color: gridColor },
        // precision 0 forces a minimum tick step of 1, so the axis shows whole
        // numbers (0, 1, 2 …) instead of fractional ticks on small-count series.
        ticks: {
          color: tickColor,
          precision: 0,
          ...(props.valueSuffix ? { callback: v => `${v}${props.valueSuffix}` } : {}),
        },
      },
    },
  }
})
</script>

<template>
  <div class="line-chart-canvas">
    <div v-if="allZero" class="zero-state">
      <span class="zero-badge">0</span>
      <span class="zero-text">{{ zeroMessage }}</span>
    </div>
    <Chart v-else type="line" :data="chartData" :options="chartOptions" class="chart" />
    <!-- On the body so no card or scroll area clips it. -->
    <Teleport to="body">
      <div
        v-if="tip"
        ref="tipEl"
        class="chart-tip"
        :style="{ left: `${tipAt.left}px`, top: `${tipAt.top}px` }"
      >
        <div class="chart-tip-title">
          {{ tip.title }}
        </div>
        <div class="chart-tip-rows">
          <template v-for="(row, i) in tip.rows" :key="i">
            <span class="chart-tip-swatch" :style="{ background: row.color }" />
            <span>{{ row.name }}</span>
            <span class="chart-tip-value">{{ row.value }}</span>
            <template v-for="part in row.parts" :key="part.label">
              <span class="chart-tip-part">{{ part.label }}</span>
              <span class="chart-tip-part chart-tip-value">{{ part.value }}</span>
            </template>
            <span v-if="row.moreParts" class="chart-tip-part chart-tip-part--more">+{{ row.moreParts }} more</span>
          </template>
        </div>
        <div v-if="tip.more" class="chart-tip-more">
          +{{ tip.more }} more
        </div>
        <div v-if="tip.notes.length" class="chart-tip-notes">
          {{ tip.notes.join('\n') }}
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.line-chart-canvas {
  width: 100%;
  height: 100%;
  min-height: 200px;
}
.chart {
  width: 100%;
  height: 100%;
}
.zero-state {
  width: 100%;
  height: 100%;
  min-height: 200px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
}
.zero-badge {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 3rem;
  height: 3rem;
  border-radius: 50%;
  border: 2px solid var(--color-border-default);
  color: var(--color-text-dim);
  font-size: var(--text-2xl);
  font-weight: 600;
}
.zero-text {
  font-size: var(--text-md);
  color: var(--color-text-dim);
}
/* Fixed to the window at the hovered points; `left`/`top` come from the script. */
.chart-tip {
  position: fixed;
  z-index: 1000;
  pointer-events: none;
  padding: 6px 8px;
  background: var(--color-background-light);
  border: 1px solid var(--color-border-default);
  border-radius: 6px;
  color: var(--color-text-primary);
  font-size: var(--text-md);
  white-space: nowrap;
}
.chart-tip-title {
  margin-bottom: 4px;
  font-weight: 600;
}
/* swatch | line name | value, the values in a column of their own. */
.chart-tip-rows {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 2px 6px;
}
/* A row's breakdown: under its name, dimmed. */
.chart-tip-part {
  grid-column-start: 2;
  padding-left: 10px;
  color: var(--color-text-dim);
}
.chart-tip-part.chart-tip-value {
  grid-column-start: 3;
  padding-left: 0;
}
.chart-tip-part--more {
  grid-column-end: -1;
}
.chart-tip-swatch {
  grid-column-start: 1;
  width: 0.85em;
  height: 0.85em;
  border-radius: 2px;
}
.chart-tip-value {
  margin-left: 10px;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.chart-tip-more,
.chart-tip-notes {
  color: var(--color-text-dim);
}
.chart-tip-more {
  margin-top: 2px;
}
.chart-tip-notes {
  margin-top: 8px;
  font-style: italic;
  white-space: pre;
}
</style>

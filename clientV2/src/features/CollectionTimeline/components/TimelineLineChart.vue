<script setup>
import Chart from 'primevue/chart'
import { computed } from 'vue'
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
  // Tooltip interaction mode. 'index' shows every series at the hovered x
  // (good for the fixed-category Collection charts); 'nearest' shows just the
  // line under the cursor (good for the many-line per-STIG charts).
  tooltipMode: { type: String, default: 'index' },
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
        // benchmark churn, not assessment work; the tooltip footer names the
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

const chartOptions = computed(() => {
  const tickColor = resolveColor('var(--color-text-dim)')
  const gridColor = resolveColor('var(--color-border-light)')
  const tooltipBg = resolveColor('var(--color-background-light)')
  const textPrimary = resolveColor('var(--color-text-primary)')
  const borderDefault = resolveColor('var(--color-border-default)')
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { mode: props.tooltipMode, intersect: false },
    plugins: {
      legend: { display: false },
      tooltip: {
        backgroundColor: tooltipBg,
        titleColor: textPrimary,
        bodyColor: textPrimary,
        borderColor: borderDefault,
        borderWidth: 1,
        // Footer carries the series notes + live flag, dimmed and italic so they
        // read as secondary to the values above.
        footerColor: tickColor,
        footerFont: { style: 'italic', weight: 'normal' },
        footerMarginTop: 8,
        footerAlign: 'left',
        callbacks: {
          // Append the live flag to the (bold) date title so the current-state
          // point is unmistakable. items[0].label is the tooltipFormat date.
          title: items => (items.some(i => i.raw?.live) ? `${items[0]?.label ?? ''} · Current state` : (items[0]?.label ?? '')),
          // Fill the tooltip swatch with the series color. Without this the
          // box uses the (transparent) dataset background and renders hollow
          // for the non-stacked line charts.
          labelColor: ctx => ({
            backgroundColor: ctx.dataset.borderColor,
            borderColor: ctx.dataset.borderColor,
            borderWidth: 0,
            borderRadius: 2,
          }),
          // Name the revision in effect at the hovered point right after the
          // STIG id (before the value), so the per-STIG line carries its
          // revision here rather than in the static legend. A point's `detail`
          // trails the value in parentheses (the counts behind a percent).
          label: (ctx) => {
            const name = ctx.dataset.label
            const rev = ctx.raw?.rev
            const head = rev && name ? `${name} (${rev})` : name
            const val = props.valueSuffix
              ? `${Math.round(ctx.parsed?.y ?? 0)}${props.valueSuffix}`
              : ctx.formattedValue
            const detail = ctx.raw?.detail
            const text = detail ? `${val} (${detail})` : String(val)
            return head ? `${head}: ${text}` : text
          },
          // Footer carries two optional extras, both dimmed/italic below the
          // values: a series `note` (e.g. what a cumulative line rolls up,
          // prefixed with the metric name so the association survives), and a
          // per-point `breakdown` — a list of {label, value} that attributes a
          // line total to its constituents (e.g. each STIG's share of an Asset's
          // severity total). Only present where a series/point provides them.
          footer: (items) => {
            const lines = []
            for (const it of items) {
              if (it.dataset.note) {
                lines.push(`${it.dataset.label}: ${it.dataset.note}`)
              }
              // A revision transition explains any step at this point — call it
              // out so churn from a benchmark update is not read as posture change.
              const rc = it.raw?.revChange
              if (rc) {
                lines.push(`${it.dataset.label}: revision changed ${rc.from} → ${rc.to}`)
              }
              const bd = it.raw?.breakdown
              if (Array.isArray(bd) && bd.length) {
                for (const b of bd.slice(0, 8)) {
                  lines.push(`  ${b.label}: ${b.value}`)
                }
                if (bd.length > 8) {
                  lines.push(`  +${bd.length - 8} more`)
                }
              }
            }
            return lines
          },
        },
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
</style>

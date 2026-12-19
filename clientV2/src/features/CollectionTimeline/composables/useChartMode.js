import { ref } from 'vue'
import { formatNumber } from '../../../shared/lib.js'
import { toPoint } from '../lib/seriesRows.js'

// Toggle options for a chart; the percent option is named by the descriptor
// (`percentLabel`, default '% Complete').
export function modeOptionsFor(chart) {
  return [
    { label: 'Count', value: 'count' },
    { label: chart?.percentLabel ?? '% Complete', value: 'percent' },
  ]
}

// What each denominator counts, for the legend hover text.
const DENOMINATOR_NOUN = { ruleCount: 'checks', assessedCount: 'assessed checks' }

// The counter as a share of its denominator on a row (0 when there is none).
function percentOf(row, chart) {
  const denom = Number(row[chart.percentOf] || 0)
  return denom > 0 ? (Number(row[chart.key] || 0) / denom) * 100 : 0
}

// Per-chart display mode. Charts whose metric has a `percentOf` denominator can
// switch between raw counts and "% complete" (the counter as a share of that
// denominator — e.g. assessed out of the assigned checklist rule count), and
// open in percent mode when the descriptor sets `percentDefault`. Any object
// with `key` and optional `percentOf` works as the chart descriptor, so the
// fixed CHARTS entries and the metric-catalog entries share this directly.
// `chartMode` is the ref holding the modes by chart key; pass the one from
// useViewChoices so the modes outlive the view.
export function useChartMode(chartMode = ref({})) {
  function modeFor(chart) {
    if (!chart.percentOf) {
      return 'count'
    }
    return chartMode.value[chart.key] || (chart.percentDefault ? 'percent' : 'count')
  }

  function setMode(chart, m) {
    chartMode.value = { ...chartMode.value, [chart.key]: m }
  }

  // A row's value for the chart in the given mode (defaults to the active one).
  function pointValue(row, chart, mode = modeFor(chart)) {
    return mode === 'percent' ? percentOf(row, chart) : Number(row[chart.key] || 0)
  }

  // The figure the mode does not plot, for the tooltip: the counts behind a
  // percent ('85% (170 of 200)') or the share a count is ('170 (85% of 200)').
  // Undefined for a chart with no denominator.
  function pointDetail(row, chart, mode = modeFor(chart)) {
    if (!chart.percentOf) {
      return undefined
    }
    const total = formatNumber(row[chart.percentOf] || 0)
    return mode === 'percent'
      ? `${formatNumber(row[chart.key] || 0)} of ${total}`
      : `${Math.round(percentOf(row, chart))}% of ${total}`
  }

  // The chart point for a row: its value in the given mode plus the tooltip
  // detail. `extras` adds further per-point tooltip fields (rev, ...).
  function chartPoint(row, chart, mode = modeFor(chart), extras) {
    return toPoint(row, pointValue(row, chart, mode), { detail: pointDetail(row, chart, mode), ...extras })
  }

  // Hover text for a legend figure in percent mode: the counts behind the
  // latest percent ('170 of 200 checks at the latest point shown'). Undefined
  // in count mode, where the legend's generic text applies.
  function latestTip(rows, chart, mode = modeFor(chart)) {
    const last = rows.at(-1)
    if (!last || mode !== 'percent') {
      return undefined
    }
    return `${pointDetail(last, chart, mode)} ${DENOMINATOR_NOUN[chart.percentOf]} at the latest point shown`
  }

  return { modeFor, setMode, pointValue, chartPoint, latestTip }
}

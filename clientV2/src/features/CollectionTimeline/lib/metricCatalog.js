// Metrics offered by the Timeline "+ Add a chart" pulldown. Each descriptor names
// a counter present on every snapshot row, so the same catalog drives the
// Collection (single line), per-STIG, and per-Asset views.
//
//   key       — the snapshot-row column to plot
//   label     — display name (also used to title the added chart)
//   percentOf — denominator column enabling the Count / % toggle (the counter
//               as a share of that column); omitted = count only
//   percentLabel — toggle text for percent mode (default '% Complete')
//   percentDefault — the chart opens in percent mode (the workflow-progress
//               counters, whose counts mean little without the total)
//   color     — line color for the single-line Collection charts (the per-STIG
//               views color each line by its STIG instead)
//   short     — legend chip text where the metric name is implied by the card
//               title (the Findings by Severity legend reads 'CAT 1')
//   zero      — message shown when every plotted value is flat zero in the range

import { SERIES_COLORS } from '../../../shared/lib/palette.js'

// Review / Finding / Check counters carried by every snapshot row.
export const COUNTER_METRICS = [
  { key: 'assessedCount', label: 'Assessed', percentOf: 'ruleCount', percentDefault: true, color: 'var(--metrics-status-chart-assessed)', zero: 'No assessments in this range' },
  { key: 'submitted', label: 'Submitted', percentOf: 'ruleCount', percentDefault: true, color: 'var(--metrics-status-chart-submitted)', zero: 'No submitted Reviews in this range' },
  { key: 'accepted', label: 'Accepted', percentOf: 'ruleCount', percentDefault: true, color: 'var(--metrics-status-chart-accepted)', zero: 'No accepted Reviews in this range' },
  { key: 'rejected', label: 'Rejected', percentOf: 'ruleCount', percentDefault: true, color: 'var(--metrics-status-chart-rejected)', zero: 'No rejected Reviews in this range' },
  { key: 'saved', label: 'Saved', percentOf: 'ruleCount', percentDefault: true, color: 'var(--metrics-status-chart-saved)', zero: 'No saved Reviews in this range' },
  { key: 'highCount', label: 'CAT 1 Findings', short: 'CAT 1', color: 'var(--color-cat1)', zero: 'No CAT 1 Findings in this range' },
  { key: 'mediumCount', label: 'CAT 2 Findings', short: 'CAT 2', color: 'var(--color-cat2)', zero: 'No CAT 2 Findings in this range' },
  { key: 'lowCount', label: 'CAT 3 Findings', short: 'CAT 3', color: 'var(--color-cat3)', zero: 'No CAT 3 Findings in this range' },
  // Check results as shares of the assessed checks, so a compliance rate reads
  // as '% of Assessed' rather than '% Complete'.
  { key: 'pass', label: 'Pass', percentOf: 'assessedCount', percentLabel: '% of Assessed', color: SERIES_COLORS.green, zero: 'No passing checks in this range' },
  { key: 'fail', label: 'Fail', percentOf: 'assessedCount', percentLabel: '% of Assessed', color: SERIES_COLORS.rose, zero: 'No failing checks in this range' },
  { key: 'notapplicable', label: 'Not Applicable', percentOf: 'assessedCount', percentLabel: '% of Assessed', color: SERIES_COLORS.sky, zero: 'No N/A checks in this range' },
  { key: 'ruleCount', label: 'Checks', color: SERIES_COLORS.teal, zero: 'No checks in this range' },
]

// Distinct-Asset counter — meaningful per STIG (how many Assets carry it over
// time). The Collection rows expose it via INVENTORY_METRICS instead.
const ASSET_COUNT_METRIC = { key: 'assetCount', label: 'Assets', color: SERIES_COLORS.violet, zero: 'No Assets in this range' }

// Open-Finding counters by severity, most severe first, with the short legend
// label: the "Findings by Severity" card in the Collection and Asset views.
export const SEVERITY_METRICS = ['highCount', 'mediumCount', 'lowCount']
  .map(key => COUNTER_METRICS.find(m => m.key === key))
  .map(m => ({ key: m.key, label: m.short, color: m.color }))

// Inventory counters carried only by the Collection-wide snapshot rows.
export const INVENTORY_METRICS = [
  ASSET_COUNT_METRIC,
  { key: 'stigCount', label: 'STIGs', color: SERIES_COLORS.cyan, zero: 'No STIGs in this range' },
  { key: 'checklistCount', label: 'Checklists', color: SERIES_COLORS.teal, zero: 'No Checklists in this range' },
]

// What each view can offer in its pulldown.
export const COLLECTION_METRICS = [...COUNTER_METRICS, ...INVENTORY_METRICS]
export const PER_GROUP_METRICS = [...COUNTER_METRICS, ASSET_COUNT_METRIC]

// The chart descriptor (what MetricChartCard renders) for a catalog metric
// plotted one line per `noun` (e.g. 'STIG'); without a noun, one Collection-wide
// line. Fixed and ad-hoc charts alike come from here so titles and zero copy
// stay consistent.
export function chartFor(metric, noun) {
  return {
    key: metric.key,
    title: noun ? `${metric.label} (per ${noun})` : metric.label,
    subtitle: noun ? `${metric.label} over time, one line per ${noun}` : 'Collection-wide over time',
    percentOf: metric.percentOf,
    percentLabel: metric.percentLabel,
    percentDefault: metric.percentDefault,
    zero: metric.zero,
  }
}

// chartFor over catalog keys, for a view's fixed charts.
export function chartsFor(keys, noun) {
  return keys.map(k => chartFor(PER_GROUP_METRICS.find(m => m.key === k), noun))
}

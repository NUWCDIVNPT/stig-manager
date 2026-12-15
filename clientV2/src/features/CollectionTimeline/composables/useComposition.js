import { computed } from 'vue'
import { formatNumber } from '../../../shared/lib.js'
import { latestOf, toPoint } from '../lib/seriesRows.js'

// Workflow composition bands — shared by the Collection Progress card and the
// per-Asset Progress chart so the two stay in lockstep. Each band is a check's
// exclusive place in the review workflow (Saved -> Submitted -> Accepted, plus
// the Rejected setback) as a share of every check (ruleCount). The rows fed in
// must carry accepted/submitted/rejected/assessedCount/ruleCount — true of the
// Collection snapshot rows and of the per-Asset rows summed across STIGs.
//
// Unassessed is deliberately NOT plotted: the four assessed-workflow bands stack
// up from the floor and the empty space above them (up to 100%) IS the
// unassessed remainder, so completion reads as the fill rising toward the top.
// It still appears in the legend (with its share) via `legendOnly`, where
// the dashboard's Unassessed fill stands in for that unfilled space. Bottom-of-stack first.
const COMPOSITION_BANDS = [
  { label: 'Accepted', color: 'var(--metrics-status-chart-accepted)', note: 'Final stage in the review workflow', val: r => Number(r.accepted || 0) },
  { label: 'Submitted', color: 'var(--metrics-status-chart-submitted)', note: 'Awaiting acceptance', val: r => Number(r.submitted || 0) },
  { label: 'Rejected', color: 'var(--metrics-status-chart-rejected)', note: 'Needs re-evaluation', val: r => Number(r.rejected || 0) },
  { label: 'Saved', color: 'var(--metrics-status-chart-saved)', note: 'Has a Result, not yet Submitted', val: r => Math.max(0, Number(r.assessedCount || 0) - Number(r.accepted || 0) - Number(r.submitted || 0) - Number(r.rejected || 0)) },
  { label: 'Unassessed', color: 'var(--metrics-status-chart-unassessed)', legendOnly: true, note: 'No Result yet (the unfilled space above)', val: r => Math.max(0, Number(r.ruleCount || 0) - Number(r.assessedCount || 0)) },
]

// A band as a percent of the row rule count (total checks).
function compositionPct(r, band) {
  const denom = Number(r.ruleCount || 0)
  return denom > 0 ? (band.val(r) / denom) * 100 : 0
}

// The counts behind a band's percent on a row: '189 of 864'.
function countsOf(r, band) {
  return `${formatNumber(Math.round(band.val(r)))} of ${formatNumber(r.ruleCount || 0)}`
}

// Build the stacked composition series + legend helpers for a reactive rows
// source (each row a snapshot carrying the counter fields above, ordered ASC).
// `series` holds only the plotted bands; `bands` is the full set for the legend.
export function useComposition(rowsRef) {
  const series = computed(() => COMPOSITION_BANDS.filter(b => !b.legendOnly).map(b => ({
    label: b.label,
    color: b.color,
    note: b.note,
    // The tooltip trails each percent with the counts behind it.
    data: rowsRef.value.map(r => toPoint(r, compositionPct(r, b), { detail: countsOf(r, b) })),
  })))

  // Total checks at the latest point — the denominator every percent is taken
  // against, surfaced in the legend footer so the figures are interpretable.
  const totalChecks = computed(() => latestOf(rowsRef.value, r => Number(r.ruleCount || 0)) ?? 0)

  // The band's share of all checks at the latest point, for the legend.
  function latest(band) {
    const last = latestOf(rowsRef.value, r => r)
    return last ? `${Math.round(compositionPct(last, band))}%` : '0%'
  }
  // The counts behind that share, for the legend hover text.
  function latestTip(band) {
    const last = latestOf(rowsRef.value, r => r)
    return last ? `${countsOf(last, band)} checks at the latest point shown` : undefined
  }

  return { bands: COMPOSITION_BANDS, series, totalChecks, latest, latestTip }
}

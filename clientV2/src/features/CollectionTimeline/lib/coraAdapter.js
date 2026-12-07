import { calculateCora } from '../../../shared/lib.js'

// ADAPTER ONLY -- no CORA math lives here. The one CORA formula is calculateCora
// in shared/lib.js (also behind the dashboard badge); this file just maps
// snapshot-row column names into the input shape it expects.
//
// CORA for one snapshot row, from its by-severity triplets:
//   assigned  = assignedHighCount / assignedMediumCount / assignedLowCount
//               (revision rule counts, frozen on the row at capture)
//   assessed  = assessedHighCount / assessedMediumCount / assessedLowCount
//   findings  = highCount / mediumCount / lowCount   (open findings)
// Reuses the same calculateCora as the live CORA badge, so a snapshot's CORA
// matches what the dashboard shows for that same state.
//
// Returns the cora object ({ weightedAvg 0-100, riskRating, ... }) or null when
// the row lacks the assigned-by-severity fields, so the chart shows a gap, not
// a false 0.
function coraFromRow(row) {
  if (row == null) {
    return null
  }
  const aH = row.assignedHighCount
  const aM = row.assignedMediumCount
  const aL = row.assignedLowCount
  if (aH == null && aM == null && aL == null) {
    return null
  }
  return calculateCora({
    assessmentsBySeverity: { high: Number(aH || 0), medium: Number(aM || 0), low: Number(aL || 0) },
    assessedBySeverity: { high: Number(row.assessedHighCount || 0), medium: Number(row.assessedMediumCount || 0), low: Number(row.assessedLowCount || 0) },
    findings: { high: Number(row.highCount || 0), medium: Number(row.mediumCount || 0), low: Number(row.lowCount || 0) },
  })
}

// weightedAvg (0-100) for a row, or null when CORA cannot be computed.
export function coraScore(row) {
  return coraFromRow(row)?.weightedAvg ?? null
}

// The one CORA line color, shared by every single-line CORA chart and legend.
export const CORA_COLOR = '#f59e0b'

// Latest cora result in rows (ordered ASC) that actually yields a value: the
// newest rows can lack the assigned fields, so scan back to the most recent
// row that computes.
export function coraLatest(rows) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const c = coraFromRow(rows[i])
    if (c) {
      return c
    }
  }
  return null
}

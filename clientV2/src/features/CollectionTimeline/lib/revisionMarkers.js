// Flag the points where the revision in effect changed from the previous
// snapshot in the same series. A revision bump can add, remove, or renumber
// rules, so the resulting step in the line is benchmark churn, not assessment
// work — without a marker the two are indistinguishable and the chart invites
// the wrong conclusion.
//
// Points must be in ascending snapshot order and carry `rev` (set from
// revisionStr by the series builders); points without `rev` are ignored, so
// this is a no-op for series that do not track a revision (Collection rows).
export function markRevisionChanges(points) {
  let prev = null
  for (const p of points) {
    if (p.rev == null) {
      continue
    }
    if (prev != null && p.rev !== prev) {
      p.revChange = { from: prev, to: p.rev }
    }
    prev = p.rev
  }
  return points
}

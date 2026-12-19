// Row and point helpers shared by every Timeline view. Snapshot rows arrive
// ordered by snapshotAt ASC; the "latest" is the last row.

// Group rows by `keyOf(row)`, preserving first-seen order. `init(row)` supplies
// the group's extra fields (label, color, ...) from its first row.
export function groupRows(rows, keyOf, init = () => ({})) {
  const groups = new Map()
  for (const r of rows) {
    const key = keyOf(r)
    let g = groups.get(key)
    if (!g) {
      g = { key, ...init(r), rows: [] }
      groups.set(key, g)
    }
    g.rows.push(r)
  }
  return Array.from(groups.values())
}

// The keys present at the latest point of a series: the live current-state
// point when the range runs to now, else the last capture in the range. A STIG
// that is no longer assigned has rows earlier in the range but none at that point.
export function keysAtLatestPoint(rows, keyOf) {
  const latestAt = rows.at(-1)?.snapshotAt
  const keys = new Set()
  for (let i = rows.length - 1; i >= 0 && rows[i].snapshotAt === latestAt; i--) {
    keys.add(keyOf(rows[i]))
  }
  return keys
}

// A chart point for a snapshot row. `live` flags the appended current-state
// point; `extras` carries per-point tooltip fields (rev, breakdown, ...).
export function toPoint(row, y, extras) {
  return { x: new Date(row.snapshotAt), y, live: !!row.isCurrent, ...extras }
}

// valueOf(last row), or null when there are no rows.
export function latestOf(rows, valueOf) {
  return rows.length ? valueOf(rows[rows.length - 1]) : null
}

// A metric's value on a row (missing counters read as 0).
export function metricValue(row, metric) {
  return Number(row[metric.key] || 0)
}

// One chart line per catalog metric over rows. `extrasOf(row, metric)` adds
// per-point tooltip fields.
export function metricLines(rows, metrics, extrasOf) {
  return metrics.map(m => ({
    label: m.label,
    color: m.color,
    data: rows.map(r => toPoint(r, metricValue(r, m), extrasOf?.(r, m))),
  }))
}

// Legend rows for the same metrics: the latest value of each.
export function metricLegend(rows, metrics) {
  return metrics.map(m => ({ ...m, count: latestOf(rows, r => metricValue(r, m)) ?? 0 }))
}

// Legend figure for a metric value in the chart's display mode.
export function formatMetricValue(v, mode) {
  const n = Math.round(Number(v ?? 0))
  return mode === 'percent' ? `${n}%` : n
}

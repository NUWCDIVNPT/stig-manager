// Toolbar filter model shared by the Timeline tab, its toolbar and the series
// fetcher: the range presets, the default filter values, and the resolution of
// a preset/custom range into the from/to bounds sent to the API.

export const DAY_MS = 86400000

// The most days between the picked start and end dates. Both are day starts
// and the request runs to the end of the end day (resolveRange), so the window
// sent is up to a day longer: 366 calendar days, inside the API cap
// (MetricsSnapshotsService MAX_RANGE_DAYS). The custom picker clamps to it so
// an over-long window is never sent (the API would answer 400).
export const MAX_RANGE_DAYS = 365

// Clamp a custom [start, end] to MAX_RANGE_DAYS by pulling the start forward
// to the end. Either bound may be null (a half-picked range); unparseable
// dates pass through untouched.
export function clampCustomRange(start, end) {
  if (!start || !end) {
    return { start: start || null, end: end || null }
  }
  const s = new Date(start)
  const e = new Date(end)
  if (e.getTime() - s.getTime() > MAX_RANGE_DAYS * DAY_MS) {
    return { start: new Date(e.getTime() - MAX_RANGE_DAYS * DAY_MS), end: e }
  }
  return { start: s, end: e }
}

export const RANGE_PRESETS = [
  { value: '7d', label: '7d', days: 7 },
  { value: '30d', label: '30d', days: 30 },
  { value: '60d', label: '60d', days: 60 },
  { value: '90d', label: '90d', days: 90 },
  { value: '1y', label: '1y', days: 365 },
  { value: 'custom', label: 'Custom' },
]

// Preset value -> day span (custom has none).
export const RANGE_DAYS = Object.fromEntries(RANGE_PRESETS.filter(p => p.days).map(p => [p.value, p.days]))

export const DEFAULT_FILTERS = Object.freeze({
  range: '60d',
  customFrom: null,
  customTo: null,
  dimension: 'collection',
  resolution: 'daily',
  assetId: null,
  // STIG to isolate in the per-STIG panel on entry (set by the graph icon on
  // the STIGs tab). Display-only: never a fetch param.
  focus: null,
})

// Timeline views. Labels are not a view of their own: the dashboard Label
// filter scopes the Collection and STIG views to today's Label cohort instead.
export const DIMENSION_OPTIONS = [
  { label: 'Collection', value: 'collection' },
  { label: 'STIG', value: 'stig' },
  { label: 'Asset × STIG', value: 'stigAsset' },
]

const DIMENSIONS = new Set(DIMENSION_OPTIONS.map(o => o.value))

// A known dimension, or the default for anything else (e.g. a hand-edited URL).
export function normalizeDimension(v) {
  return DIMENSIONS.has(v) ? v : DEFAULT_FILTERS.dimension
}

// The API window for a filter set, as ISO strings. `to` is null for an
// up-to-now window: the server then treats the upper bound as now and appends
// a live current-state point at the right edge.
export function resolveRange(f, now = new Date()) {
  if (f.range === 'custom') {
    // The DatePicker emits local midnight at the START of the picked end day;
    // extend to end-of-day so that day's snapshots are included. When the end
    // day is today (or later), omit `to` so the window is up-to-now.
    let to = null
    if (f.customTo) {
      const end = new Date(f.customTo)
      end.setHours(23, 59, 59, 999)
      to = end <= now ? end.toISOString() : null
    }
    return { from: f.customFrom ? new Date(f.customFrom).toISOString() : null, to }
  }
  // A preset starts at local midnight N days back, like a picked date, so the
  // same request is sent all day (the point set does not depend on the time of
  // day, and the browser can reuse the response) and the capture made early
  // on the first day is inside the window.
  const days = RANGE_DAYS[f.range] ?? RANGE_DAYS[DEFAULT_FILTERS.range]
  const from = new Date(now.getTime() - days * DAY_MS)
  from.setHours(0, 0, 0, 0)
  return { from: from.toISOString(), to: null }
}

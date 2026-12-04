import { severityMap } from './checklistUtils.js'

// Custom sort accessors for PrimeVue DataTable columns.
//
// A Column's :sort-field accepts a function — the sorter calls it per row and
// orders by the return value. Collect them here when a column's display value
// has a domain ordering its raw field does not (severity, result, status, …).
// Keep the Column's `field` pointing at the raw value for filtering/export;
// :sort-field only overrides ordering.

// Severity strings sort alphabetically (high < low < medium); rank by CAT
// number instead so ascending reads CAT 1 → CAT 3, matching the displayed
// values. Unknown / missing severity sorts last in ascending order.
export function severitySortValue(row) {
  return severityMap[row.severity] ?? 4
}

// Review status sorts alphabetically on status.label (accepted < rejected <
// saved < submitted); rank by workflow order instead. Handles both row shapes
// (status as object with .label, or as a bare string).
const statusRank = { saved: 1, submitted: 2, rejected: 3, accepted: 4 }
export function statusSortValue(row) {
  const label = (row.status?.label ?? row.status ?? '').toLowerCase()
  return statusRank[label] ?? 5
}

// Review result sorts alphabetically on the raw API value (fail <
// informational < notapplicable < notchecked < pass), unrelated to what the
// columns display. Rank instead: O, I, the not-assessed results, NA, NF, so
// Open leads and the results that settle a rule (NA, NF) end up together.
// `fixed` ranks with the not-assessed results, as the API's metrics count it.
// No result sorts first, ahead of Open, as in the legacy client.
// Takes the result value (not the row) because the field varies by grid
// (result / currentResult / newResult) — pass as
// :sort-field="r => resultSortValue(r.currentResult)".
const resultRank = {
  fail: 1, // O
  informational: 2, // I
  notchecked: 3, // NR
  unknown: 3,
  error: 3,
  notselected: 3,
  fixed: 3,
  notapplicable: 4, // NA
  pass: 5, // NF
}
export function resultSortValue(result) {
  return result ? resultRank[result] ?? 3 : 0
}

// resultSortValue for grids whose rows hold the result in `result`
export function reviewResultSortValue(row) {
  return resultSortValue(row.result)
}

// A cell that lists several things (labels, STIGs, owners) sorts by their names as shown: the
// first one, then the next. Rows with none sort last when ascending. Items are strings, or
// objects named by `name`.
export function listSortValue(items, name = 'name') {
  return items?.length ? items.map(i => (typeof i === 'string' ? i : i?.[name] ?? '')).join(', ').toLowerCase() : null
}

// Row accessors for the list columns. Kept here, not in the components, so a remembered sort
// (useGridSort) still matches its column after the grid remounts.
export const labelsSortValue = row => listSortValue(row.labels)
export const assetLabelsSortValue = row => listSortValue(row.assetLabels)
export const stigsSortValue = row => listSortValue(row.stigs, 'benchmarkId')

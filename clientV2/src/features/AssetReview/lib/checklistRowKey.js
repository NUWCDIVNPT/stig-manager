// A checklist row's identity. A rule can be in two of an asset's STIGs, so All STIGs has a row for each.
export function checklistRowKey(row) {
  return `${row.benchmarkId}:${row.ruleId}`
}

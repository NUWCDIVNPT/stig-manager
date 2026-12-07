import { generateCsv } from '../../../shared/csv.js'
import { exportTimestamp } from '../../../shared/lib/exportCells.js'

// Counter columns shared by every snapshot series row: every count a snapshot
// captures. generateCsv emits an empty cell for a property a row does not
// carry, so one superset list serves all dimensions (e.g. stigCount only exists
// on Collection rows).
const COUNTER_FIELDS = [
  { apiProperty: 'ruleCount', header: 'Checks' },
  { apiProperty: 'assessedCount', header: 'Assessed' },
  { apiProperty: 'pass', header: 'Pass' },
  { apiProperty: 'fail', header: 'Fail' },
  { apiProperty: 'notapplicable', header: 'Not Applicable' },
  { apiProperty: 'notchecked', header: 'Not Reviewed' },
  { apiProperty: 'notselected', header: 'Not Selected' },
  { apiProperty: 'informational', header: 'Informational' },
  { apiProperty: 'error', header: 'Error' },
  { apiProperty: 'unknown', header: 'Unknown' },
  { apiProperty: 'fixed', header: 'Fixed' },
  { apiProperty: 'saved', header: 'Saved' },
  { apiProperty: 'submitted', header: 'Submitted' },
  { apiProperty: 'accepted', header: 'Accepted' },
  { apiProperty: 'rejected', header: 'Rejected' },
  { apiProperty: 'highCount', header: 'CAT 1 Findings' },
  { apiProperty: 'mediumCount', header: 'CAT 2 Findings' },
  { apiProperty: 'lowCount', header: 'CAT 3 Findings' },
  { apiProperty: 'assessedHighCount', header: 'Assessed CAT 1' },
  { apiProperty: 'assessedMediumCount', header: 'Assessed CAT 2' },
  { apiProperty: 'assessedLowCount', header: 'Assessed CAT 3' },
  { apiProperty: 'assignedHighCount', header: 'Assigned CAT 1' },
  { apiProperty: 'assignedMediumCount', header: 'Assigned CAT 2' },
  { apiProperty: 'assignedLowCount', header: 'Assigned CAT 3' },
]

// Review-age timestamps captured with each snapshot.
const TIMESTAMP_FIELDS = [
  { apiProperty: 'minTs', header: 'Oldest Review' },
  { apiProperty: 'maxTs', header: 'Newest Review' },
  { apiProperty: 'maxTouchTs', header: 'Last Updated' },
]

const DATE_FIELDS = [
  { apiProperty: 'snapshotAt', header: 'Snapshot Date' },
  { apiProperty: 'isCurrent', header: 'Current State' },
]

// Identifying columns per Timeline dimension. stigAsset rows come from the
// per-STIG endpoint scoped to one Asset, so they identify like stig rows; the
// Asset itself is not on the rows and is supplied by the caller (seriesToCsv).
const DIMENSION_FIELDS = {
  collection: [
    { apiProperty: 'assetCount', header: 'Assets' },
    { apiProperty: 'stigCount', header: 'STIGs' },
    { apiProperty: 'checklistCount', header: 'Checklists' },
  ],
  stig: [
    { apiProperty: 'benchmarkId', header: 'Benchmark' },
    { apiProperty: 'revisionStr', header: 'Revision' },
    { apiProperty: 'assetCount', header: 'Assets' },
  ],
  stigAsset: [
    { apiProperty: 'assetName', header: 'Asset' },
    { apiProperty: 'benchmarkId', header: 'Benchmark' },
    { apiProperty: 'revisionStr', header: 'Revision' },
  ],
}

export function seriesFields(dimension) {
  return [...DATE_FIELDS, ...(DIMENSION_FIELDS[dimension] ?? []), ...COUNTER_FIELDS, ...TIMESTAMP_FIELDS]
}

// Normalize rows for CSV: dates in the shared export timestamp format, the
// live current-state flag to an explicit true/empty cell, and the charted
// Asset's name on every row when one is given (the Asset view).
const toIso = v => exportTimestamp({ data: v })

function formatSeriesForCsv(rows, { assetName } = {}) {
  return (rows ?? []).map(r => ({
    ...r,
    ...(assetName ? { assetName } : {}),
    snapshotAt: toIso(r.snapshotAt),
    isCurrent: r.isCurrent ? 'true' : '',
    ...Object.fromEntries(TIMESTAMP_FIELDS.map(f => [f.apiProperty, toIso(r[f.apiProperty])])),
  }))
}

// `marking` (csvMarking()) adds the leading classification Marking column.
export function seriesToCsv(rows, dimension, { assetName, marking } = {}) {
  return generateCsv(formatSeriesForCsv(rows, { assetName }), seriesFields(dimension), { marking })
}

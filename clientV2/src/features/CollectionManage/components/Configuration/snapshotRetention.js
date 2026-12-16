// The application defaults: the arguments of the seeded RetainMetricsSnapshots
// Task, which apply to a Collection with no metricsSnapshotsRetention setting.
export const DEFAULT_RETENTION = { dailyDays: 30, weeklyDays: 180, totalDays: 366 }

// The bounds of CollectionMetricsSnapshotsRetention in the API specification.
export const RETENTION_FIELDS = [
  { key: 'dailyDays', label: 'Daily', min: 1, max: 90 },
  { key: 'weeklyDays', label: 'Weekly', min: 1, max: 366 },
  { key: 'totalDays', label: 'Monthly', min: 90, max: 1096 },
]

export function isSameRetention(a, b) {
  return RETENTION_FIELDS.every(({ key }) => a[key] === b[key])
}

// Lowering any age makes captures eligible for removal that were not before.
export function isShorterRetention(next, current) {
  return RETENTION_FIELDS.some(({ key }) => next[key] < current[key])
}

/** The problem with a set of ages, or null when they can be saved. */
export function retentionError(retention) {
  if (RETENTION_FIELDS.some(({ key }) => retention[key] == null)) {
    return 'Enter a number of days in every field.'
  }
  if (retention.weeklyDays < retention.dailyDays) {
    return 'Weekly must be at least as many days as Daily.'
  }
  if (retention.totalDays < retention.weeklyDays) {
    return 'Monthly must be at least as many days as Weekly.'
  }
  return null
}

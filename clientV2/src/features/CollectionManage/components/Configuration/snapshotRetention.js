// The application defaults: the arguments of the seeded RetainMetricsSnapshots
// Task, which apply to a Collection with no metricsSnapshotsRetention setting.
export const DEFAULT_RETENTION = { dailyDays: 30, weeklyDays: 180, totalDays: 366 }

// The choices the form offers. The API accepts any ages within its bounds, so
// a Collection can still hold a value that is not one of these.
export const RETENTION_PRESETS = [
  { dailyDays: 30, weeklyDays: 60, totalDays: 180 },
  { dailyDays: 30, weeklyDays: 90, totalDays: 180 },
  DEFAULT_RETENTION,
  { dailyDays: 60, weeklyDays: 180, totalDays: 366 },
]

const KEYS = ['dailyDays', 'weeklyDays', 'totalDays']

export function isSameRetention(a, b) {
  return KEYS.every(key => a[key] === b[key])
}

// Lowering any age makes captures eligible for removal that were not before.
export function isShorterRetention(next, current) {
  return KEYS.some(key => next[key] < current[key])
}

export function isPreset(retention) {
  return RETENTION_PRESETS.some(preset => isSameRetention(preset, retention))
}

export function retentionLabel(retention) {
  const label = `Daily ${retention.dailyDays} days, Weekly ${retention.weeklyDays} days, Monthly ${retention.totalDays} days`
  if (!isPreset(retention)) {
    return `Custom: ${label}`
  }
  return isSameRetention(retention, DEFAULT_RETENTION) ? `${label} (default)` : label
}

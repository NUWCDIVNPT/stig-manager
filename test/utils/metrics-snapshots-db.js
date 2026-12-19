// Shared database plumbing for metrics-snapshot tooling: the synthetic-history
// seeder (seed-metrics-snapshots.js) and the mocha integration fixtures.
//
// Everything in this module touches the database directly because it has no
// API surface: backdating snapshotAt values and cross-collection row
// inspection. Anything reachable through the HTTP API
// (running capture/prune tasks, reading snapshot series) belongs in the tests
// themselves, not here.
//
// Connection parameters come from the same STIGMAN_DB_* environment variables
// the API and runMocha.sh use, with defaults matching the database container
// documented in test/api/README.md.

import { createPool } from 'mysql2/promise'

export const SNAPSHOT_TABLES = ['metrics_snapshot_collection', 'metrics_snapshot_stig', 'metrics_snapshot_stig_asset']

function dbConfigFromEnv () {
  return {
    host: process.env.STIGMAN_DB_HOST || '127.0.0.1',
    port: Number(process.env.STIGMAN_DB_PORT || 3306),
    user: process.env.STIGMAN_DB_USER || 'stigman',
    password: process.env.STIGMAN_DB_PASSWORD || 'stigman',
    database: process.env.STIGMAN_DB_SCHEMA || 'stigman',
    multipleStatements: false,
  }
}

export function createSnapshotPool () {
  return createPool(dbConfigFromEnv())
}

// ---- row insertion ----------------------------------------------------------

// The per-counter columns every snapshot tier carries (summed across tiers).
export const SNAPSHOT_COUNTERS = [
  'ruleCount', 'assessedCount', 'pass', 'fail', 'notapplicable', 'notchecked', 'notselected',
  'informational', 'error', 'unknown', 'fixed', 'saved', 'submitted', 'accepted', 'rejected',
  'highCount', 'mediumCount', 'lowCount', 'assessedHighCount', 'assessedMediumCount',
  'assessedLowCount',
]
const TS_COLUMNS = ['minTs', 'maxTs', 'maxTouchTs']
const COMMON_METRIC_COLUMNS = [...SNAPSHOT_COUNTERS, ...TS_COLUMNS]

// Every tier also freezes the assigned-by-severity CORA denominators at
// capture, from the revision in effect, so no read joins revision.
export const ASSIGNED_COLUMNS = ['assignedHighCount', 'assignedMediumCount', 'assignedLowCount']

const COLLECTION_SNAPSHOT_COLUMNS = [
  'snapshotAt', 'collectionId', 'collectionName', 'assetCount', 'stigCount', 'checklistCount',
  ...COMMON_METRIC_COLUMNS,
  ...ASSIGNED_COLUMNS,
]

// The per-STIG rollup also stores the contributing assetCount (the shifting
// denominator).
const STIG_SNAPSHOT_COLUMNS = [
  'snapshotAt', 'collectionId', 'collectionName', 'benchmarkId', 'revisionStr', 'assetCount',
  ...COMMON_METRIC_COLUMNS,
  ...ASSIGNED_COLUMNS,
]

const STIG_ASSET_SNAPSHOT_COLUMNS = [
  'snapshotAt', 'collectionId', 'collectionName', 'assetId', 'assetName', 'benchmarkId',
  'revisionStr', ...COMMON_METRIC_COLUMNS,
  ...ASSIGNED_COLUMNS,
]

async function insertSnapshots (pool, table, columns, rows) {
  if (rows.length === 0) return
  await pool.query(
    `INSERT INTO ${table} (${columns.join(', ')}) VALUES ?`,
    [rows.map(row => columns.map(col => row[col]))]
  )
}

/** Bulk insert objects keyed by COLLECTION_SNAPSHOT_COLUMNS into metrics_snapshot_collection. */
export async function insertCollectionSnapshots (pool, rows) {
  await insertSnapshots(pool, 'metrics_snapshot_collection', COLLECTION_SNAPSHOT_COLUMNS, rows)
}

/** Bulk insert objects keyed by STIG_SNAPSHOT_COLUMNS into metrics_snapshot_stig. */
export async function insertStigSnapshots (pool, rows) {
  await insertSnapshots(pool, 'metrics_snapshot_stig', STIG_SNAPSHOT_COLUMNS, rows)
}

/** Bulk insert objects keyed by STIG_ASSET_SNAPSHOT_COLUMNS into metrics_snapshot_stig_asset. */
export async function insertStigAssetSnapshots (pool, rows) {
  await insertSnapshots(pool, 'metrics_snapshot_stig_asset', STIG_ASSET_SNAPSHOT_COLUMNS, rows)
}


// ---- row deletion and inspection --------------------------------------------

/** Delete snapshot rows from every snapshot table, optionally scoped to collectionIds. */
export async function clearSnapshots (pool, collectionIds = null) {
  await Promise.all(SNAPSHOT_TABLES.map(table => collectionIds?.length
    ? pool.query(`DELETE FROM ${table} WHERE collectionId IN (?)`, [collectionIds])
    : pool.query(`DELETE FROM ${table}`)))
}

export async function countSnapshotRows (pool, table, collectionId = null) {
  const [rows] = collectionId === null
    ? await pool.query(`SELECT COUNT(*) AS cnt FROM ${table}`)
    : await pool.query(`SELECT COUNT(*) AS cnt FROM ${table} WHERE collectionId = ?`, [collectionId])
  return Number(rows[0].cnt)
}

/** Distinct capture timestamps in a snapshot table, ascending, as
 *  'YYYY-MM-DD HH:MM:SS' strings. */
export async function getDistinctSnapshotAts (pool, table) {
  const [rows] = await pool.query(
    `SELECT DISTINCT DATE_FORMAT(snapshotAt, '%Y-%m-%d %H:%i:%s') AS at FROM ${table} ORDER BY at`
  )
  return rows.map(r => r.at)
}

/** Collections the capture SP considers eligible: enabled, snapshots not
 *  disabled in settings, and holding at least one (asset, STIG) pair with a
 *  resolvable default revision. Mirrors capture_metrics_snapshot(). */
export async function getEligibleSnapshotCollectionIds (pool) {
  const [rows] = await pool.query(
    `SELECT DISTINCT c.collectionId
     FROM stig_asset_map sa
       INNER JOIN enabled_asset a ON a.assetId = sa.assetId
       INNER JOIN collection c    ON c.collectionId = a.collectionId
       INNER JOIN default_rev dr  ON dr.collectionId = c.collectionId AND dr.benchmarkId = sa.benchmarkId
     WHERE c.state = 'enabled'
       AND IFNULL(JSON_EXTRACT(c.settings, '$.metricsSnapshotsEnabled') = TRUE, TRUE)`
  )
  return rows.map(r => r.collectionId)
}

// ---- collection settings shortcuts --------------------------------------------

/** Set or remove the metricsSnapshotsEnabled Collection setting directly.
 *  The API exposes this key on CollectionSettings, but a PATCH there replaces
 *  the whole settings object; the direct write leaves other keys untouched and
 *  can also REMOVE the key to exercise the absent-means-enabled default.
 *  Pass true/false to set, null to remove. */
export async function setCollectionMetricsSnapshotsEnabled (pool, collectionId, enabled) {
  if (enabled === null) {
    await pool.query(
      `UPDATE collection SET settings = JSON_REMOVE(settings, '$.metricsSnapshotsEnabled')
       WHERE collectionId = ?`,
      [collectionId]
    )
  } else {
    await pool.query(
      `UPDATE collection
       SET settings = JSON_SET(COALESCE(settings, '{}'), '$.metricsSnapshotsEnabled', CAST(? AS JSON))
       WHERE collectionId = ?`,
      [enabled ? 'true' : 'false', collectionId]
    )
  }
}

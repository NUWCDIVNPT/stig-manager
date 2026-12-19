const dbUtils = require('./utils')
const SmError = require('../utils/error')

// The widest window a client asks for is 366 calendar days: it starts at the
// local start of a day 365 days back and runs to the end of the last day (or to
// now). The cap adds a day so a 25-hour day or client/server clock skew never
// trips the guard.
const MAX_RANGE_DAYS = 367

// The read window as Dates: `to` defaults to now, `from` to 90 days before
// `to`. Rejects (400) a window longer than the largest preset.
function resolveRange (from, to) {
  const tNow = to ? new Date(to) : new Date()
  const tThen = from ? new Date(from) : new Date(tNow.getTime() - 90 * 86400000)
  const days = (tNow.getTime() - tThen.getTime()) / 86400000
  if (days > MAX_RANGE_DAYS) {
    throw new SmError.ClientError(`range too large: ${days.toFixed(1)} days exceeds ${MAX_RANGE_DAYS} day max`)
  }
  return { from: tThen, to: tNow }
}

// Runs the history read and, for an up-to-now window (`to` omitted) with
// includeCurrent, the live current-state read concurrently, and appends the
// live row(s) so the series ends at the present moment. A historical window
// stays pure snapshots.
async function withLivePoint ({ includeCurrent, to }, historyPromise, liveFn) {
  const [rows, live] = await Promise.all([historyPromise, includeCurrent && to == null ? liveFn() : []])
  return [...rows, ...[].concat(live ?? [])]
}

// --- Access model ------------------------------------------------------------
// Snapshot reads require a Full or higher Grant, enforced in the controllers
// (Security.ROLES.Full). Restricted callers get no snapshot access at all:
// the rollup tiers span every Asset and cannot be ACL-filtered, and filtering
// history through TODAY'S grants would chart a cohort that never existed on
// the charted days. If a Restricted surface is ever wanted, the stigAsset
// series is the one place pair ACLs apply cleanly (a pair either is in the
// caller's grants or is not -- no aggregation to misrepresent).

function andClauses (statements) {
  return statements.map(s => `AND ${s}`).join('\n     ')
}

// `column = ?` predicates for the columns whose value is given, as the
// { statements, binds } pair the query builders consume.
function optionalPredicates (byColumn) {
  const given = Object.entries(byColumn).filter(([, v]) => v)
  return { statements: given.map(([col]) => `${col} = ?`), binds: given.map(([, v]) => v) }
}

// --- Label cohort filter -------------------------------------------------------
// The Collection and per-STIG series accept the labelId/labelName/labelMatch
// trio shared with the findings, reviews and live metrics endpoints. The trio
// resolves TODAY'S Label membership to a set of distinct assetIds
// (dbUtils.sqlLabelAssetIdsSelect, so a multi-Label Asset is counted once) and
// projects that cohort back through history: each point is the current cohort
// as it stood that day.
// Assets that have since left the Collection are absent (the subquery reads
// enabled_asset) and an Asset labeled today contributes its whole past: the
// filter answers "how did the Assets I am looking at now do", which is the
// Label question the Timeline asks (a Label rollup frozen at capture would
// chart a cohort that no longer exists). A cohort read cannot use the rollup
// tiers (they carry no assetId), so it re-aggregates the fine grain restricted
// to the cohort, which ix_mssa_collection_asset_at makes proportional to the
// cohort rather than to the Collection.
//
// Two shapes of the same cohort select. The live reads apply it as an IN
// predicate on stig_asset_map, whose driving row set is one Collection's
// pairs. The history reads join the cohort as a materialized derived table
// instead: MySQL runs an IN (subquery) as a semi-join and de-duplicates every
// result row through a temporary table, which over millions of fine-grain
// rows cost as much as reading them (and fetched each Asset once per matching
// Label); the derived table is built once and each Asset's history is read
// exactly once.
function hasLabelFilter ({ labelId, labelName, labelMatch } = {}) {
  return Boolean(labelId?.length || labelName?.length || labelMatch)
}

// The Label trio under the parameter names the dbUtils cohort helpers take:
// sqlLabelAssetIds for the IN predicate, sqlLabelAssetIdsSelect for the
// derived table.
function cohortArgs ({ collectionId, labelId, labelName, labelMatch }) {
  return { collectionId, labelIds: labelId, labelNames: labelName, labelMatch }
}

// --- Snapshot series columns ---------------------------------------------------
// The per-counter columns captured on metrics_snapshot_stig_asset (mssa). One
// list drives the aggregated SUM columns used by the grouped series, the
// per-row columns used by the unaggregated stigAsset series, and the live
// current-state SUMs (LIVE_SUMS below), so the counter set lives in one place.
const SNAPSHOT_COUNTERS = [
  'ruleCount', 'assessedCount',
  'pass', 'fail', 'notapplicable', 'notchecked', 'notselected', 'informational',
  'error', 'unknown', 'fixed',
  'saved', 'submitted', 'accepted', 'rejected',
  'highCount', 'mediumCount', 'lowCount',
  'assessedHighCount', 'assessedMediumCount', 'assessedLowCount',
]

// assigned-by-severity (the CORA denominator) is a function of the revision,
// frozen on every tier at capture, so no read of a snapshot table joins
// revision (a per-row index join cost as much as reading the rows).
const SNAPSHOT_ASSIGNED = ['assignedHighCount', 'assignedMediumCount', 'assignedLowCount']

// The review-age timestamps, with the aggregate that rolls each one up.
const SNAPSHOT_TS = { minTs: 'MIN', maxTs: 'MAX', maxTouchTs: 'MAX' }

const SNAPSHOT_SUMS = [
  ...[...SNAPSHOT_COUNTERS, ...SNAPSHOT_ASSIGNED].map(c => `SUM(mssa.${c}) AS ${c}`),
  ...Object.entries(SNAPSHOT_TS).map(([c, fn]) => `${fn}(mssa.${c}) AS ${c}`),
]

// The counter tail of a stored row on any tier, read straight off `alias`:
// the columns the grouped fine-grain reads derive with SNAPSHOT_SUMS.
function rowCols (alias) {
  return [...SNAPSHOT_COUNTERS, ...SNAPSHOT_ASSIGNED, ...Object.keys(SNAPSHOT_TS)]
    .map(c => `${alias}.${c}`).join(', ')
}

// --- Live "current state" point ----------------------------------------------
// When the requested window is up-to-now (the `to` param is omitted) callers can
// get a final point reflecting the present stig_asset_map state instead of the
// last captured snapshot. These helpers mirror the capture procedure exactly
// (revision ruleCount, enabled_asset, default revision) but read-only, so the
// live point equals what the next capture would persist.

// FROM/WHERE of every live read; `extraJoins` are appended after the pair
// chain.
function liveFrom (extraJoins = '') {
  return `FROM stig_asset_map sa
    INNER JOIN enabled_asset a   ON a.assetId = sa.assetId
    INNER JOIN collection c      ON c.collectionId = a.collectionId
    INNER JOIN default_rev dr    ON dr.collectionId = c.collectionId AND dr.benchmarkId = sa.benchmarkId
    INNER JOIN revision r        ON r.revId = dr.revId
    ${extraJoins}
   WHERE c.collectionId = ? AND c.state = 'enabled'`
}

// Per-counter SUM list shared by the live collection and per-STIG
// aggregates: SNAPSHOT_SUMS over the live stig_asset_map pair rows instead of
// the snapshot table. Two counters are not stored on the pair rows and are
// derived the way the capture procedure derives them: ruleCount from the
// revision (a rule with no review contributes 0 to every result column) and
// assessedCount as the sum of the three assessed-by-severity counts.
const LIVE_EXPR = {
  ruleCount: 'SUM(r.ruleCount)',
  assessedCount: 'SUM(IFNULL(sa.assessedHighCount,0)+IFNULL(sa.assessedMediumCount,0)+IFNULL(sa.assessedLowCount,0))',
}
const LIVE_SUMS = [
  ...SNAPSHOT_COUNTERS.map(c => `${LIVE_EXPR[c] ?? `SUM(IFNULL(sa.${c},0))`} AS ${c}`),
  'SUM(IFNULL(r.highCount,0)) AS assignedHighCount',
  'SUM(IFNULL(r.mediumCount,0)) AS assignedMediumCount',
  'SUM(IFNULL(r.lowCount,0)) AS assignedLowCount',
  ...Object.entries(SNAPSHOT_TS).map(([c, fn]) => `${fn}(sa.${c}) AS ${c}`),
].join(',\n    ')

async function getCurrentCollectionRow ({ collectionId, label }) {
  const cohort = dbUtils.sqlLabelAssetIds({ ...cohortArgs({ collectionId, ...label }), assetTableAlias: 'sa' })
  const sql =
    `SELECT UTC_TIMESTAMP() AS snapshotAt, CAST(c.collectionId AS CHAR) AS collectionId, c.name AS collectionName,
        COUNT(DISTINCT sa.assetId) AS assetCount,
        COUNT(DISTINCT sa.benchmarkId) AS stigCount,
        COUNT(*) AS checklistCount,
        ${LIVE_SUMS}, 1 AS isCurrent
     ${liveFrom()} AND ${cohort.statement}
     GROUP BY c.collectionId, c.name`
  const [rows] = await dbUtils.pool.query(sql, [collectionId, ...cohort.binds])
  return rows[0] || null
}

async function getCurrentStigRows ({ collectionId, benchmarkId, assetId, label }) {
  const scope = optionalPredicates({ 'sa.benchmarkId': benchmarkId, 'sa.assetId': assetId })
  const cohort = dbUtils.sqlLabelAssetIds({ ...cohortArgs({ collectionId, ...label }), assetTableAlias: 'sa' })
  const sql =
    `SELECT UTC_TIMESTAMP() AS snapshotAt,
        sa.benchmarkId, r.revisionStr,
        COUNT(DISTINCT sa.assetId) AS assetCount,
        ${LIVE_SUMS}, 1 AS isCurrent
     ${liveFrom()} ${andClauses([...scope.statements, cohort.statement])}
     GROUP BY sa.benchmarkId, r.revisionStr
     ORDER BY sa.benchmarkId ASC`
  const [rows] = await dbUtils.pool.query(sql, [collectionId, ...scope.binds, ...cohort.binds])
  return rows
}

// The index powers the Timeline pickers, which describe the PRESENT roster:
// the Assets in the Collection now and the STIGs assigned now, because those
// are what a user drills into -- history is what gets charted, not what gets
// picked. So the STIG and Asset lists read the LIVE tables (milliseconds at
// any scale, zero capture staleness) and no getIndex query touches the
// fine-grain snapshot table. Departed Assets/STIGs leave the pickers but keep
// contributing to every aggregate series -- documented behavior, not a leak.
// An Asset added since the last capture appears with no history yet (an
// up-to-now range still charts its live current-state point); names are
// live, not frozen. Under a Label filter the roster is the cohort (today's
// membership, as for the series reads), so the Asset picker lists only the
// Assets being charted.
exports.getIndex = async function ({ collectionId, labelId, labelName, labelMatch }) {
  const metaQuery = dbUtils.pool.query(
    `SELECT MIN(snapshotAt) AS earliestSnapshotAt,
            MAX(snapshotAt) AS latestSnapshotAt,
            COUNT(DISTINCT snapshotAt) AS snapshotCount
     FROM metrics_snapshot_collection
     WHERE collectionId = ?`, [collectionId])

  // stigCount/benchmarkIds power the Asset picker's STIGs column + popup. The
  // benchmarkId list is comma-joined (STIG ids never contain commas) and split
  // back to an array; GROUP_CONCAT default cap (1024 chars) is ample.
  const cohort = dbUtils.sqlLabelAssetIds(cohortArgs({ collectionId, labelId, labelName, labelMatch }))
  const assetQuery = dbUtils.pool.query(
    `SELECT CAST(a.assetId AS CHAR) AS assetId, a.name,
            COUNT(sa.benchmarkId) AS stigCount,
            GROUP_CONCAT(sa.benchmarkId ORDER BY sa.benchmarkId SEPARATOR ',') AS benchmarkIdsCsv
     FROM enabled_asset a
       INNER JOIN stig_asset_map sa ON sa.assetId = a.assetId
     WHERE a.collectionId = ? AND ${cohort.statement}
     GROUP BY a.assetId, a.name
     ORDER BY a.name`, [collectionId, ...cohort.binds])

  const [[[meta]], [aRows]] = await Promise.all([metaQuery, assetQuery])

  const assets = aRows.map(r => ({
    assetId: r.assetId,
    name: r.name,
    stigCount: Number(r.stigCount || 0),
    benchmarkIds: r.benchmarkIdsCsv ? r.benchmarkIdsCsv.split(',') : [],
  }))
  return {
    earliestSnapshotAt: meta.earliestSnapshotAt,
    latestSnapshotAt:   meta.latestSnapshotAt,
    snapshotCount:      meta.snapshotCount || 0,
    // The distinct STIGs assigned now, derived from the per-Asset lists.
    benchmarkIds: [...new Set(assets.flatMap(a => a.benchmarkIds))].sort(),
    assets,
  }
}

// --- Period-representative snapshots -------------------------------------------
// daily plots every captured snapshot in the window; weekly/monthly keep only
// the last snapshot of each ISO week / calendar month. Returns a predicate on
// <alias>.snapshotAt plus its binds. Every capture writes all tiers in one
// transaction with one shared snapshotAt, so the set of snapshotAt values is
// identical across tiers; the bucket query therefore reads the pre-rolled
// collection table (a few hundred rows) by default instead of re-scanning the
// table being queried. The exception is a pair-scoped read (the stigAsset
// series): its extra statements narrow the buckets so a pair absent from the
// latest collection-wide capture of a period still yields its own last row,
// which requires bucketing on the fine grain itself (index-cheap for one pair).
//
// The bucket dates are resolved by their own query and bound as a literal
// list, not embedded as an IN (subquery). An IN (subquery) is not a range
// condition, so under it the optimizer cannot walk the (collectionId,
// assetId, snapshotAt) index cohort-first and instead reads every row at each
// bucket date through the bare snapshotAt index, across all Collections. With
// literal dates a Label-cohort weekly read costs cohort x buckets point
// lookups, a fraction of the daily read instead of a multiple of it.
const PERIOD_EXPRESSIONS = {
  weekly: 'YEARWEEK(snapshotAt, 3)',
  monthly: `DATE_FORMAT(snapshotAt, '%Y-%m')`,
}

async function snapshotAtPredicate ({ resolution, collectionId, range,
  bucketTable = 'metrics_snapshot_collection', alias = 'mssa', extra = { statements: [], binds: [] } }) {
  if (resolution === 'daily') {
    return { statement: `${alias}.snapshotAt BETWEEN ? AND ?`, binds: [range.from, range.to] }
  }
  const period = PERIOD_EXPRESSIONS[resolution]
  // Formatted server-side so the values round-trip as the exact stored
  // DATETIME text rather than through a JS Date.
  const [buckets] = await dbUtils.pool.query(
    `SELECT DATE_FORMAT(MAX(snapshotAt), '%Y-%m-%d %H:%i:%s') AS lastAt
     FROM ${bucketTable}
     WHERE collectionId = ? AND snapshotAt BETWEEN ? AND ? ${andClauses(extra.statements)}
     GROUP BY ${period}`,
    [collectionId, range.from, range.to, ...extra.binds])
  if (!buckets.length) return { statement: 'false', binds: [] }
  return { statement: `${alias}.snapshotAt IN (?)`, binds: [buckets.map(b => b.lastAt)] }
}

// --- Series query builder --------------------------------------------------
// One builder serves every series read of the fine-grain snapshot table, in
// the manner of MetricsService.queryMetrics: assemble the
// ctes/columns/joins/predicates matrix per aggregation, then hand it to
// dbUtils.makeQueryString. Period selection enters as a predicate regardless
// of aggregation, so no dimension carries its own copy of the query. Two kinds
// of read remain on the fine grain: the pair-scoped reads (the stigAsset series
// and the assetId-scoped stig series) and the Label-cohort reads (a collection
// or stig series under a label filter); every other collection-wide read has a
// rollup tier.
async function querySnapshotSeries ({ collectionId, range, resolution, aggregation, benchmarkId, assetId, label }) {
  const columns = ['mssa.snapshotAt']
  // A label filter restricts every aggregation to today's cohort, joined as a
  // derived table (see the Label cohort filter notes above); the stigAsset
  // series never carries one. Joins render before predicates, so the cohort
  // binds lead.
  const cohort = dbUtils.sqlLabelAssetIdsSelect(cohortArgs({ collectionId, ...label }))
  const joins = cohort.sql
    ? [`(${cohort.sql}) cohort`, 'INNER JOIN metrics_snapshot_stig_asset mssa ON mssa.assetId = cohort.assetId']
    : ['metrics_snapshot_stig_asset mssa']
  const predicates = {
    statements: ['mssa.collectionId = ?'],
    binds: [collectionId],
  }
  const groupBy = []
  const orderBy = ['mssa.snapshotAt ASC']
  // Extra filters for the weekly/monthly bucket subquery (collection-wide
  // buckets unless an aggregation narrows them).
  const bucketExtra = { statements: [], binds: [] }

  switch (aggregation) {
    case 'collection':
      // One line for the whole (cohort of the) Collection, shaped like the
      // rollup tier's MetricsSnapshotCollectionRow: the identity columns are
      // constant within a capture, the counts are re-derived from the pairs.
      columns.push(
        'CAST(mssa.collectionId AS CHAR) AS collectionId',
        'MAX(mssa.collectionName) AS collectionName',
        'COUNT(DISTINCT mssa.assetId) AS assetCount',
        'COUNT(DISTINCT mssa.benchmarkId) AS stigCount',
        'COUNT(*) AS checklistCount',
        ...SNAPSHOT_SUMS)
      groupBy.push('mssa.snapshotAt', 'mssa.collectionId')
      break
    case 'stig':
      // assetId scopes the per-STIG aggregation to a single Asset (powers the
      // Asset view, which charts one line per STIG for the chosen Asset).
      // Rows carry only their own dimension identity (slim-row convention,
      // matching the metrics endpoints): the caller supplied the collectionId.
      // assetCount is COUNT(*), not the usual COUNT(DISTINCT assetId): the
      // unique key (collectionId, benchmarkId, assetId, snapshotAt) allows one
      // row per Asset in each (capture, STIG) group, so the counts are equal,
      // and DISTINCT would make MySQL sort every input row instead of
      // hash-aggregating, a cost that shows on a Label-cohort read of
      // millions of rows.
      columns.push(
        'mssa.benchmarkId',
        'mssa.revisionStr',
        'COUNT(*) AS assetCount',
        ...SNAPSHOT_SUMS)
      groupBy.push('mssa.snapshotAt', 'mssa.benchmarkId', 'mssa.revisionStr')
      orderBy.push('mssa.benchmarkId ASC')
      {
        const scope = optionalPredicates({ 'mssa.benchmarkId': benchmarkId, 'mssa.assetId': assetId })
        predicates.statements.push(...scope.statements)
        predicates.binds.push(...scope.binds)
      }
      break
    case 'stigAsset':
      // Unaggregated rows for one (Asset, STIG) pair. Explicit column list so
      // the response matches MetricsSnapshotStigAssetRow: the internal
      // snapshotId surrogate is not returned.
      columns.push(
        'CAST(mssa.assetId AS CHAR) AS assetId',
        'mssa.assetName',
        'mssa.benchmarkId',
        'mssa.revisionStr',
        rowCols('mssa'))
      predicates.statements.push('mssa.benchmarkId = ?', 'mssa.assetId = ?')
      predicates.binds.push(benchmarkId, assetId)
      // Buckets follow the pair itself, so a pair absent from the latest
      // collection-wide capture of a period still yields its own last row.
      bucketExtra.statements.push('benchmarkId = ?', 'assetId = ?')
      bucketExtra.binds.push(benchmarkId, assetId)
      break
  }

  // Pair-scoped buckets (stigAsset) must come from the fine grain so the
  // pair filter applies; everything else buckets on the collection tier.
  const snapshotAt = await snapshotAtPredicate({
    resolution, collectionId, range,
    ...(bucketExtra.statements.length ? { bucketTable: 'metrics_snapshot_stig_asset' } : {}),
    extra: bucketExtra,
  })
  predicates.statements.push(snapshotAt.statement)
  predicates.binds.push(...snapshotAt.binds)

  const sql = dbUtils.makeQueryString({ columns, joins, predicates, groupBy, orderBy })
  const [rows] = await dbUtils.pool.query(sql, [...cohort.binds, ...predicates.binds])
  return rows
}

exports.getCollectionSeries = async function ({ collectionId, from, to, resolution = 'daily', includeCurrent = true, labelId, labelName, labelMatch }) {
  const range = resolveRange(from, to)
  const label = { labelId, labelName, labelMatch }

  let history
  if (hasLabelFilter(label)) {
    // The rollup tier has no per-Asset dimension, so a Label-cohort read
    // re-aggregates the fine grain restricted to the cohort.
    history = querySnapshotSeries({ collectionId, range, resolution, aggregation: 'collection', label })
  }
  else {
    // A pure range scan of the pre-rolled collection table. Explicit column
    // list so the response matches MetricsSnapshotCollectionRow (no
    // snapshotId); the assigned* denominators were frozen at capture time.
    const snapshotAt = await snapshotAtPredicate({ resolution, collectionId, range, alias: 'msc' })
    const sql = `SELECT msc.snapshotAt, CAST(msc.collectionId AS CHAR) AS collectionId, msc.collectionName,
           msc.assetCount, msc.stigCount, msc.checklistCount,
           ${rowCols('msc')}
         FROM metrics_snapshot_collection msc
         WHERE msc.collectionId = ? AND ${snapshotAt.statement}
         ORDER BY msc.snapshotAt ASC`
    history = dbUtils.pool.query(sql, [collectionId, ...snapshotAt.binds]).then(([rows]) => rows)
  }
  return withLivePoint({ includeCurrent, to }, history, () => getCurrentCollectionRow({ collectionId, label }))
}

exports.getStigSeries = async function ({ collectionId, from, to, resolution = 'daily', benchmarkId, assetId, includeCurrent = true, labelId, labelName, labelMatch }) {
  const range = resolveRange(from, to)
  const label = { labelId, labelName, labelMatch }

  let history
  if (assetId || hasLabelFilter(label)) {
    // The pre-rolled tier has no per-Asset dimension, so the assetId-scoped
    // variant (the Asset view: one line per STIG for the chosen Asset) and
    // the Label-cohort variant keep the fine-grain path: pair-scoped or
    // cohort-scoped, and index-cheap either way.
    history = querySnapshotSeries({ collectionId, range, resolution, aggregation: 'stig', benchmarkId, assetId, label })
  }
  else {
    // A pure range scan of the pre-rolled per-STIG table. Explicit column
    // list so the response matches MetricsSnapshotStigRow (no snapshotId, no
    // collectionId); the assigned* denominators were frozen at capture time,
    // so no revision join.
    const snapshotAt = await snapshotAtPredicate({ resolution, collectionId, range, alias: 'mss' })
    const scope = optionalPredicates({ 'mss.benchmarkId': benchmarkId })
    const sql = `SELECT mss.snapshotAt, mss.benchmarkId, mss.revisionStr,
           mss.assetCount,
           ${rowCols('mss')}
         FROM metrics_snapshot_stig mss
         WHERE mss.collectionId = ? ${andClauses(scope.statements)} AND ${snapshotAt.statement}
         ORDER BY mss.snapshotAt ASC, mss.benchmarkId ASC`
    history = dbUtils.pool.query(sql, [collectionId, ...scope.binds, ...snapshotAt.binds]).then(([rows]) => rows)
  }
  return withLivePoint({ includeCurrent, to }, history, () => getCurrentStigRows({ collectionId, benchmarkId, assetId, label }))
}

exports.getStigAssetSeries = async function ({ collectionId, from, to, resolution = 'daily', benchmarkId, assetId }) {
  const range = resolveRange(from, to)

  return querySnapshotSeries({ collectionId, range, resolution, aggregation: 'stigAsset', benchmarkId, assetId })
}

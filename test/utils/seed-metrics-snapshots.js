#!/usr/bin/env node
// Backfills synthetic nightly snapshots of metrics for dev and demo.
// Never run this against production: the rows it writes are not real measurements.
//
// Usage:
//   node test/utils/seed-metrics-snapshots.js [--days N] [--collections id,id] [--noise f] [--clear] [--no-rev-bumps]
//
// Defaults: --days 90, --noise 0.08, --collections=<all eligible>, --clear=false,
// revision bumps enabled.
//
// Strategy:
//   1. Read each (asset, STIG) row from stig_asset_map joined to its default revision.
//      The current values become the END of the synthetic series.
//   2. For each day from (today - days) to today, scale every counter by one
//      bounded progress fraction (a sigmoid 0 -> 1) — improvement metrics climb
//      toward the endpoint, regression metrics (findings, saved) start higher
//      and decline. All counts share the day's fraction and are capped at
//      ruleCount, so they stay mutually consistent (e.g. assessed <= ruleCount).
//      A mean-0 per-(collection, day) wobble nudges the fraction so the series
//      stays visibly noisy without changing the long-run "better" direction.
//      Because the wobble is shared by every row in a day it survives the
//      rollup, unlike the per-row noise, which averages out once summed.
//   3. Where the STIG library holds an older revision of a captured STIG, one
//      mid-history revision bump is synthesized per (collection, STIG): days
//      before the bump carry the real prior revisionStr (and its ruleCount and
//      assigned-severity counts), and the
//      bump knocks 10-20% off the progress fraction, recovering over ~3 weeks
//      — findings jump and assessments dip, the way real benchmark churn reads.
//      Disable with --no-rev-bumps.
//   4. Aggregate the per-day stig_asset rows in JS to produce the matching
//      per-STIG and collection-level rollup rows (preserves the invariant the
//      capture SP enforces: every tier is an aggregation of the same fine grain).
//
// snapshotAt is set to 00:05:00 UTC each day, matching a typical nightly cadence.

import {
  ASSIGNED_COLUMNS,
  SNAPSHOT_COUNTERS,
  createSnapshotPool,
  getEligibleSnapshotCollectionIds,
  insertCollectionSnapshots,
  insertStigSnapshots,
  insertStigAssetSnapshots,
  clearSnapshots,
} from './metrics-snapshots-db.js'

function parseArgs (argv) {
  const args = { days: 90, collections: null, noise: 0.08, clear: false, revBumps: true }
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === '--days') args.days = parseInt(argv[++i], 10)
    else if (argv[i] === '--collections') args.collections = argv[++i].split(',').map(s => parseInt(s, 10))
    else if (argv[i] === '--noise') args.noise = parseFloat(argv[++i])
    else if (argv[i] === '--clear') args.clear = true
    else if (argv[i] === '--no-rev-bumps') args.revBumps = false
    else if (argv[i] === '--help' || argv[i] === '-h') {
      console.log(`Usage: seed-metrics-snapshots.js [--days N] [--collections id,id] [--noise 0..1] [--clear] [--no-rev-bumps]`)
      process.exit(0)
    }
  }
  if (!Number.isFinite(args.days) || args.days < 1) throw new Error(`--days must be a positive integer`)
  if (!Number.isFinite(args.noise) || args.noise < 0 || args.noise > 1) throw new Error(`--noise must be in [0, 1]`)
  return args
}

function sigmoid (x) {
  return 1 / (1 + Math.exp(-x))
}

// progress(0..1) climbs from ~0.05 to ~1.0 in an S-curve over the [0..1] day range
function progressAt (dayIndex, totalDays) {
  const t = dayIndex / Math.max(totalDays - 1, 1)
  return sigmoid((t - 0.5) * 6) // steepness 6 gives a recognizable S-curve over 90 days
}

// Mean-0 offset on the progress factor, shared by every row in one (collection, day).
// Two slow sine waves give an organic drift; collection-derived phases let collections
// wander independently. A small random term roughens it. Amplitude scales with --noise.
// Returns ~0 on average and stays within roughly +/- 1.4 * noise, so the trend dominates.
function dayWobbleOffset (collectionId, dayIndex, noise) {
  if (noise <= 0) return 0
  const phase1 = (collectionId * 1.7) % (Math.PI * 2)
  const phase2 = (collectionId * 3.1) % (Math.PI * 2)
  const wave = 0.6 * Math.sin((Math.PI * 2 / 11) * dayIndex + phase1)
             + 0.4 * Math.sin((Math.PI * 2 / 29) * dayIndex + phase2)
  const white = (Math.random() - 0.5) * 0.8
  return noise * (wave + white)
}

// Synthesize a row for a given day from an endpoint row's current values.
// Improvement counters scale up; finding counters scale down toward the endpoint.
// wobble is a mean-0 offset on the progress factor, shared across the collection's rows
// for this day (see dayWobbleOffset) — it nudges a whole day ahead of or behind trend
// without changing the long-run direction, so the series stays noisy but trends "better".
// `bump` (optional): the (collection, STIG) revision-bump plan. Days at or past
// the bump take a decaying penalty on the progress fraction — assessments dip,
// findings jump — and pre-bump days use the prior revision's ruleCount ceiling.
function synthRowAtDay (endpoint, dayIndex, totalDays, noise, wobble = 0, bump = null) {
  const base = progressAt(dayIndex, totalDays)         // 0..1: monotonic trend toward "today"
  const penalty = bumpPenalty(bump, dayIndex)
  const p = Math.min(1, Math.max(0.02, base + wobble - penalty))

  // Per-row noise scales the progress *fraction*, not each counter on its own.
  // Jittering every count independently let an improving counter run past its
  // cap (assessed > ruleCount, or submitted + accepted > total); one bounded
  // fraction keeps the counts mutually consistent and inside [0, ruleCount].
  const wob = noise > 0 ? (Math.random() - 0.5) * 2 * noise : 0
  const fwd = Math.min(1, Math.max(0, p * (1 + wob)))  // improvement: 0..1, never above the endpoint
  const rev = Math.max(0, (2 - p) * (1 + wob))         // regression: higher earlier, declines to today

  const rule = (bump && dayIndex < bump.bumpDay ? bump.prior.ruleCount : endpoint.ruleCount) || 0
  const cap  = n => Math.min(rule, Math.max(0, Math.round(n)))
  const up   = v => cap((v || 0) * fwd)                // bounded by the endpoint and ruleCount
  const down = v => cap((v || 0) * rev)                // capped at ruleCount

  // Assessed-by-severity climbs toward the endpoint. An open finding is an
  // assessed fail, so a severity's finding count can never exceed the rules
  // assessed at that severity — cap each finding accordingly. assessedCount is
  // their sum, so it stays consistent with the per-severity assessed counts.
  const assessedHigh = up(endpoint.assessedHighCount)
  const assessedMedium = up(endpoint.assessedMediumCount)
  const assessedLow = up(endpoint.assessedLowCount)

  return {
    ruleCount:     rule, // invariant across time; the ceiling for every other count
    assessedCount: assessedHigh + assessedMedium + assessedLow,
    pass:          up(endpoint.pass),
    fail:          up(endpoint.fail),
    notapplicable: up(endpoint.notapplicable),
    notchecked:    up(endpoint.notchecked),
    notselected:   up(endpoint.notselected),
    informational: up(endpoint.informational),
    error:         up(endpoint.error),
    unknown:       up(endpoint.unknown),
    fixed:         up(endpoint.fixed),
    saved:         down(endpoint.saved),     // "still pending" — declines as work gets submitted
    submitted:     up(endpoint.submitted),
    accepted:      up(endpoint.accepted),
    rejected:      down(endpoint.rejected),  // rejection rate decreases with maturity
    // A finding is an assessed fail, so it can never exceed the assessed count
    // at its severity (findings still decline over time toward the endpoint).
    highCount:     Math.min(down(endpoint.highCount), assessedHigh),
    mediumCount:   Math.min(down(endpoint.mediumCount), assessedMedium),
    lowCount:      Math.min(down(endpoint.lowCount), assessedLow),
    assessedHighCount:   assessedHigh,
    assessedMediumCount: assessedMedium,
    assessedLowCount:    assessedLow,
    minTs:      endpoint.minTs,
    maxTs:      endpoint.maxTs,
    maxTouchTs: endpoint.maxTouchTs,
  }
}


// The counters stored on the pair rows (every one but the two derived from
// the revision and the assessed-by-severity counts, selected below).
const PAIR_COUNTER_COLS = SNAPSHOT_COUNTERS
  .filter(c => c !== 'ruleCount' && c !== 'assessedCount')
  .map(c => `IFNULL(sa.${c},0) AS ${c}`)
  .join(', ')

async function fetchEndpointRows (pool, collectionIds) {
  // Reads current (asset, STIG) rollups joined to default revision and collection/asset metadata.
  const [rows] = await pool.query(
    `SELECT c.collectionId, c.name AS collectionName,
            a.assetId, a.name AS assetName,
            sa.benchmarkId, r.revisionStr, r.revId,
            -- Total rules come from the STIG revision, not from summing review
            -- results: a rule with no review contributes 0 to every result
            -- column, so summing them undercounts (and is 0 for an unreviewed
            -- STIG). This mirrors MetricsService (rev.ruleCount AS assessments).
            r.ruleCount AS ruleCount,
            IFNULL(sa.assessedHighCount,0)+IFNULL(sa.assessedMediumCount,0)
              +IFNULL(sa.assessedLowCount,0)                                     AS assessedCount,
            ${PAIR_COUNTER_COLS},
            IFNULL(r.highCount,0) AS assignedHighCount,
            IFNULL(r.mediumCount,0) AS assignedMediumCount,
            IFNULL(r.lowCount,0) AS assignedLowCount,
            sa.minTs, sa.maxTs, sa.maxTouchTs
     FROM stig_asset_map sa
       -- enabled_asset excludes soft-deleted assets whose cleanup has not run
       -- yet; the collection is filtered to 'enabled' below for the same reason.
       INNER JOIN enabled_asset a ON a.assetId = sa.assetId
       INNER JOIN collection c ON c.collectionId = a.collectionId
       INNER JOIN default_rev dr ON dr.collectionId = c.collectionId AND dr.benchmarkId = sa.benchmarkId
       INNER JOIN revision r ON r.revId = dr.revId
     WHERE c.state = 'enabled'
       AND c.collectionId IN (?)
     ORDER BY c.collectionId, a.assetId, sa.benchmarkId`,
    [collectionIds]
  )
  return rows
}

function formatSnapshotAt (date) {
  // YYYY-MM-DD 00:05:00
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${d} 00:05:00`
}

// `active` is the revision in effect that day; its revisionStr and
// assigned-by-severity counts are frozen on the row as the capture SP does.
function buildSaRow (snapshotAt, ep, day, active) {
  const row = {
    snapshotAt,
    collectionId: ep.collectionId,
    collectionName: ep.collectionName,
    assetId: ep.assetId,
    assetName: ep.assetName,
    benchmarkId: ep.benchmarkId,
    revisionStr: active.revisionStr,
    ...day,
  }
  for (const k of ASSIGNED_COLUMNS) row[k] = Number(active[k]) || 0
  return row
}

// --- Synthetic mid-history revision bumps --------------------------------------
// One bump per (collection, STIG) that has an OLDER revision in the library:
// days before the bump carry the real prior revisionStr and its revision-derived
// values (ruleCount, assigned-severity counts), so the CORA denominators of the
// pre-bump era are the ones a capture would have frozen then. Made-up revision
// labels would zero those out.

const REV_BUMP_RECOVERY_DAYS = 21

async function planRevisionBumps (pool, endpointRows, days) {
  // Need room for a visible before/after; skip short histories.
  if (days < 14) return new Map()
  const benchmarkIds = [...new Set(endpointRows.map(ep => ep.benchmarkId))]
  const [revs] = await pool.query(
    `SELECT benchmarkId, revId, revisionStr, ruleCount,
            IFNULL(highCount,0) AS assignedHighCount,
            IFNULL(mediumCount,0) AS assignedMediumCount,
            IFNULL(lowCount,0) AS assignedLowCount
     FROM revision WHERE benchmarkId IN (?)`,
    [benchmarkIds]
  )
  const byBenchmark = new Map()
  for (const r of revs) {
    if (!byBenchmark.has(r.benchmarkId)) byBenchmark.set(r.benchmarkId, [])
    byBenchmark.get(r.benchmarkId).push(r)
  }

  const plans = new Map()
  for (const ep of endpointRows) {
    const key = `${ep.collectionId}:${ep.benchmarkId}`
    if (plans.has(key)) continue
    // Prior = the newest library revision older than the pinned default.
    const prior = (byBenchmark.get(ep.benchmarkId) ?? [])
      .filter(r => r.revId < ep.revId)
      .sort((a, b) => b.revId - a.revId)[0]
    if (!prior) continue
    plans.set(key, {
      // Bump lands in the middle half of the range so both eras are visible.
      bumpDay: Math.floor(days * (0.25 + Math.random() * 0.5)),
      drop: 0.10 + Math.random() * 0.10,
      prior,
    })
  }
  return plans
}

// Progress penalty in effect at dayIndex: the full drop at the bump, decaying
// linearly back to the underlying trend over the recovery window.
function bumpPenalty (bump, dayIndex) {
  if (!bump || dayIndex < bump.bumpDay) return 0
  return bump.drop * Math.max(0, 1 - (dayIndex - bump.bumpDay) / REV_BUMP_RECOVERY_DAYS)
}

// A rollup accumulator (per Collection or per STIG): zeroed counters and
// assigned-by-severity sums, the contributing-Asset set, and the activity
// timestamp bounds, plus any identity fields.
function newAgg (identity = {}) {
  const agg = { ...identity, assetCount: new Set(), minTs: null, maxTs: null, maxTouchTs: null }
  for (const k of SNAPSHOT_COUNTERS) agg[k] = 0
  for (const k of ASSIGNED_COLUMNS) agg[k] = 0
  return agg
}

// Fold one synthetic (asset, STIG) day row into an accumulator. Assigned-by-
// severity is a property of the revision in effect (`active`), so it steps at
// a bump day rather than tracking the synthetic trend; the endpoint timestamps
// pass through as the most recent activity touches.
function accumulate (agg, day, active, ep) {
  for (const k of SNAPSHOT_COUNTERS) agg[k] += day[k] || 0
  for (const k of ASSIGNED_COLUMNS) agg[k] += Number(active[k]) || 0
  agg.assetCount.add(ep.assetId)
  if (ep.minTs && (!agg.minTs || new Date(ep.minTs) < new Date(agg.minTs))) agg.minTs = ep.minTs
  if (ep.maxTs && (!agg.maxTs || new Date(ep.maxTs) > new Date(agg.maxTs))) agg.maxTs = ep.maxTs
  if (ep.maxTouchTs && (!agg.maxTouchTs || new Date(ep.maxTouchTs) > new Date(agg.maxTouchTs))) agg.maxTouchTs = ep.maxTouchTs
}

async function main () {
  const args = parseArgs(process.argv)
  const pool = createSnapshotPool()

  try {
    // Resolve target collection list.
    // Default to the Collections the capture procedure would snapshot.
    const collectionIds = args.collections ?? await getEligibleSnapshotCollectionIds(pool)
    if (collectionIds.length === 0) {
      console.log('[seed] no eligible collections; nothing to do')
      return
    }

    if (args.clear) {
      console.log(`[seed] clearing snapshot tables for collections ${collectionIds.join(',')}`)
      await clearSnapshots(pool, collectionIds)
    }

    // Read endpoint rows once.
    console.log(`[seed] fetching live rollups for ${collectionIds.length} collection(s)`)
    const endpoints = await fetchEndpointRows(pool, collectionIds)
    if (endpoints.length === 0) {
      console.log('[seed] no (asset, STIG) rows in stig_asset_map for the selected collections; nothing to do')
      return
    }
    console.log(`[seed] ${endpoints.length} (asset, STIG) endpoint rows loaded`)

    // Plan one mid-history revision bump per (collection, STIG) where the
    // library holds an older revision.
    const bumpPlans = args.revBumps ? await planRevisionBumps(pool, endpoints, args.days) : new Map()
    console.log(`[seed] revision bumps planned for ${bumpPlans.size} (collection, STIG) pair(s)`)

    const today = new Date()
    today.setUTCHours(0, 5, 0, 0)
    const startDate = new Date(today.getTime() - args.days * 86400000)

    // Group endpoints by collection for the aggregation step.
    const byCollection = new Map()
    for (const ep of endpoints) {
      if (!byCollection.has(ep.collectionId)) byCollection.set(ep.collectionId, [])
      byCollection.get(ep.collectionId).push(ep)
    }

    let totalSa = 0
    let totalStig = 0
    let totalColl = 0

    // For each day from oldest to newest, generate per-(asset,STIG) rows then aggregate per-Collection.
    for (let dayIndex = 0; dayIndex < args.days; dayIndex++) {
      const dayDate = new Date(startDate.getTime() + dayIndex * 86400000)
      const snapshotAt = formatSnapshotAt(dayDate)

      // Build all stig_asset rows for this day across all selected collections.
      const saRows = []
      // Per-collection aggregation accumulator
      const collAgg = new Map()
      // Per-(collection, STIG) rollup accumulator; the revision era is uniform
      // across a (collection, STIG) on a given day, so one row per key.
      const stigAgg = new Map()
      for (const [collectionId, eps] of byCollection) {
        const collName = eps[0].collectionName
        const agg = newAgg({ stigCount: new Set(), checklistCount: 0 })

        const wobble = dayWobbleOffset(collectionId, dayIndex, args.noise)
        for (const ep of eps) {
          const bump = bumpPlans.get(`${ep.collectionId}:${ep.benchmarkId}`) ?? null
          // Revision in effect this day: the real prior revision before the
          // bump, the pinned default from the bump on.
          const active = bump && dayIndex < bump.bumpDay ? bump.prior : ep
          const day = synthRowAtDay(ep, dayIndex, args.days, args.noise, wobble, bump)
          saRows.push(buildSaRow(snapshotAt, ep, day, active))

          accumulate(agg, day, active, ep)
          agg.stigCount.add(ep.benchmarkId)
          agg.checklistCount += 1

          // Per-STIG rollup for the same day, mirroring the capture SP's
          // per-STIG INSERT: counters summed, assetCount as the contributing-
          // asset set, assigned* and revisionStr from the revision era in effect.
          const sKey = `${collectionId}:${ep.benchmarkId}`
          let sAgg = stigAgg.get(sKey)
          if (!sAgg) {
            sAgg = newAgg({ collectionId, collectionName: collName, benchmarkId: ep.benchmarkId, revisionStr: active.revisionStr })
            stigAgg.set(sKey, sAgg)
          }
          accumulate(sAgg, day, active, ep)
        }
        agg.assetCount = agg.assetCount.size
        agg.stigCount = agg.stigCount.size
        collAgg.set(collectionId, { name: collName, agg })
      }

      // Bulk insert stig_asset rows for this day.
      await insertStigAssetSnapshots(pool, saRows)
      totalSa += saRows.length

      // Bulk insert per-STIG rollup rows for this day.
      const stigRows = []
      for (const sAgg of stigAgg.values()) {
        const { assetCount, ...rest } = sAgg
        stigRows.push({ snapshotAt, ...rest, assetCount: assetCount.size })
      }
      await insertStigSnapshots(pool, stigRows)
      totalStig += stigRows.length

      // Bulk insert collection rows for this day.
      const collRows = []
      for (const [collectionId, { name, agg }] of collAgg) {
        collRows.push({ snapshotAt, collectionId, collectionName: name, ...agg })
      }
      await insertCollectionSnapshots(pool, collRows)
      totalColl += collRows.length

      if ((dayIndex + 1) % 30 === 0 || dayIndex === args.days - 1) {
        console.log(`[seed] day ${dayIndex + 1}/${args.days}: ${snapshotAt} (${saRows.length} sa rows, ${stigRows.length} stig rows, ${collRows.length} coll rows)`)
      }
    }

    console.log(`[seed] inserted ${totalSa} metrics_snapshot_stig_asset rows`)
    console.log(`[seed] inserted ${totalStig} metrics_snapshot_stig rows`)
    console.log(`[seed] inserted ${totalColl} metrics_snapshot_collection rows`)
    console.log(`[seed] done`)
  } finally {
    await pool.end()
  }
}

main().catch(err => {
  console.error('[seed] error:', err)
  process.exit(1)
})

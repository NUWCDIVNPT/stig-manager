import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import { iterations } from '../iterations.js'
import reference from '../referenceData.js'
import { expect } from 'chai'
import { requestBodies } from '../data/collection/requestBodies.js'
import {
  SNAPSHOT_TABLES,
  createSnapshotPool,
  clearSnapshots,
  countSnapshotRows,
  getDistinctSnapshotAts,
  getEligibleSnapshotCollectionIds,
  insertCollectionSnapshots,
  insertStigSnapshots,
  insertStigAssetSnapshots,
  setCollectionMetricsSnapshotsEnabled,
} from '../../../utils/metrics-snapshots-db.js'

// ---- tokens ----------------------------------------------------------------
const adminToken = config.adminToken
const collectioncreatorToken = iterations.find(i => i.name === 'collectioncreator').token

// ---- test collection/asset constants from reference data -------------------
const TEST_COLLECTION_ID = reference.testCollection.collectionId  // '21'
const TEST_ASSET_ID = reference.testCollection.testAssetId         // '42'

// ---- the snapshot endpoints of the test Collection --------------------------
const base = `${config.baseUrl}/collections/${TEST_COLLECTION_ID}/metrics/snapshots`

// ---- Service Jobs API helpers (shared with job.test.js idiom) ---------------
const { getRunOutputMessages, runTask, deleteTestJobs } = utils

// ---- retention-test date helpers --------------------------------------------
/** 'YYYY-MM-DD 06:00:00' for the local date n days before today. */
function daysAgoAt6 (n) {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const pad = v => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 06:00:00`
}

/** ISO-8601 week key ('YYYY-Www') via the Thursday-of-the-week trick,
 *  matching MySQL YEARWEEK(ts, 3). */
function isoWeekKey (date) {
  const d = new Date(date)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7))
  const jan4 = new Date(d.getFullYear(), 0, 4)
  const week = 1 + Math.round(((d - jan4) / 86_400_000 - 3 + ((jan4.getDay() + 6) % 7)) / 7)
  return `${d.getFullYear()}-W${week}`
}

/** The captures metrics_snapshots_retain keeps (by default daily 30 / weekly
 *  180 / total 366) out of one Collection's captures, ascending: everything newer than
 *  the daily horizon, the last capture of each ISO week or month in the weekly
 *  zone, the last capture of each month in the monthly zone. Keepers are the
 *  max capture of each period among the Collection's own captures. */
function expectedRetainSurvivors (ats, { dailyDays, weeklyDays, totalDays } = { dailyDays: 30, weeklyDays: 180, totalDays: 366 }) {
  const weekKeepers = new Set(groupMax(ats, at => isoWeekKey(new Date(at.replace(' ', 'T')))))
  const monthKeepers = new Set(groupMax(ats, at => at.slice(0, 7)))
  const dailyCutoff = daysAgoAt6(dailyDays).slice(0, 10) + ' 00:00:00'
  const weeklyCutoff = daysAgoAt6(weeklyDays).slice(0, 10) + ' 00:00:00'
  const totalCutoff = daysAgoAt6(totalDays).slice(0, 10) + ' 00:00:00'
  return ats.filter(at =>
    at < totalCutoff ? false
      : at >= dailyCutoff ? true
        : at >= weeklyCutoff ? (weekKeepers.has(at) || monthKeepers.has(at)) : monthKeepers.has(at)
  ).sort()
}

/** The maximum value of each group: [maxOfGroup1, maxOfGroup2, ...] */
function groupMax (values, keyFn) {
  const maxByKey = new Map()
  for (const v of values) {
    const k = keyFn(v)
    if (!maxByKey.has(k) || v > maxByKey.get(k)) maxByKey.set(k, v)
  }
  return [...maxByKey.values()]
}

// ---- synthetic snapshot row builders ----------------------------------------
// One counter block shared by every tier, so the tiers agree by construction.
const BASE_COUNTERS = {
  ruleCount: 10,
  assessedCount: 5,
  pass: 3,
  fail: 2,
  notapplicable: 0,
  notchecked: 5,
  notselected: 0,
  informational: 0,
  error: 0,
  unknown: 0,
  fixed: 0,
  saved: 2,
  submitted: 3,
  accepted: 0,
  rejected: 0,
  highCount: 1,
  mediumCount: 5,
  lowCount: 4,
  assessedHighCount: 0,
  assessedMediumCount: 3,
  assessedLowCount: 2,
  minTs: '2025-01-01 00:00:00',
  maxTs: '2025-01-01 00:00:00',
  maxTouchTs: '2025-01-01 00:00:00'
}
// Every tier freezes the assigned-by-severity denominators at capture.
const ASSIGNED_COUNTERS = { assignedHighCount: 4, assignedMediumCount: 4, assignedLowCount: 2 }

/** Build a minimal snapshot row for metrics_snapshot_collection */
function makeCollectionRow (collectionId, snapshotAt) {
  return {
    snapshotAt,
    collectionId,
    collectionName: 'Collection X',
    assetCount: 3,
    stigCount: 2,
    checklistCount: 6,
    ...BASE_COUNTERS,
    ...ASSIGNED_COUNTERS
  }
}

/** Build a minimal snapshot row for metrics_snapshot_stig (the per-STIG
 *  rollup tier read by the unrestricted stig series). */
function makeStigRow (collectionId, benchmarkId, revisionStr, snapshotAt, overrides = {}) {
  return {
    snapshotAt,
    collectionId,
    collectionName: 'Collection X',
    benchmarkId,
    revisionStr,
    assetCount: 1,
    ...BASE_COUNTERS,
    ...ASSIGNED_COUNTERS,
    ...overrides
  }
}

/** Build a minimal snapshot row for metrics_snapshot_stig_asset */
function makeStigAssetRow (collectionId, assetId, benchmarkId, revisionStr, snapshotAt) {
  return {
    snapshotAt,
    collectionId,
    collectionName: 'Collection X',
    assetId,
    assetName: `asset-${assetId}`,
    benchmarkId,
    revisionStr,
    ...BASE_COUNTERS,
    ...ASSIGNED_COUNTERS
  }
}

describe('Metrics Snapshots', function () {
  // Backdated seed rows have no API surface, so this suite keeps a db pool
  // for that setup and for cross-collection row inspection.
  // Everything else (capture/prune/wipe tasks, series reads) goes through the
  // HTTP API. The pool is scoped to this describe.
  let pool

  before(function () {
    pool = createSnapshotPool()
  })

  after(async function () {
    if (pool) await pool.end()
  })

  afterEach(deleteTestJobs)

  /** Seed every tier the way a capture run persists it: one Collection row per
   *  day, one per-STIG rollup row per (day, benchmark), and one fine-grain row
   *  per (day, benchmark, asset). `stigAssetRow` adjusts each fine-grain row. */
  async function seedTiers ({ collectionId, days, benchmarks, assetIds, stigAssetRow = r => r }) {
    const collectionRows = []
    const stigRows = []
    const stigAssetRows = []
    for (const ts of days) {
      collectionRows.push(makeCollectionRow(collectionId, ts))
      for (const { benchmarkId, revisionStr } of benchmarks) {
        stigRows.push(makeStigRow(collectionId, benchmarkId, revisionStr, ts))
        for (const assetId of assetIds) {
          stigAssetRows.push(stigAssetRow(makeStigAssetRow(collectionId, assetId, benchmarkId, revisionStr, ts)))
        }
      }
    }
    await Promise.all([
      insertCollectionSnapshots(pool, collectionRows),
      insertStigSnapshots(pool, stigRows),
      insertStigAssetSnapshots(pool, stigAssetRows),
    ])
  }

  /** { table: [snapshotAt, ...] } for every tier, read concurrently. */
  async function getAllTierSnapshotAts () {
    const ats = await Promise.all(SNAPSHOT_TABLES.map(t => getDistinctSnapshotAts(pool, t)))
    return Object.fromEntries(SNAPSHOT_TABLES.map((t, i) => [t, ats[i]]))
  }

  // ==========================================================================
  // A. capture_metrics_snapshot SP (via CaptureMetricsSnapshot task)
  // ==========================================================================
  describe('SP capture_metrics_snapshot', function () {
    this.timeout(60_000)

    before(async function () {
      this.timeout(120_000)
      await utils.loadAppData()
      await clearSnapshots(pool)
    })

    it('all three tables have rows after the CaptureMetricsSnapshot task runs', async function () {
      const runId = await runTask('CaptureMetricsSnapshot')

      // The capture summary reports the ROW_COUNT of each INSERT; the tables
      // were empty, so these are the table row counts.
      const messages = await getRunOutputMessages(runId)
      const summary = messages
        .map(m => /captured (\d+) Collection rows, (\d+) STIG rows, (\d+) Asset by STIG rows/.exec(m))
        .find(match => match)
      expect(summary, 'output should contain the capture summary').to.exist
      const collectionRowCount = Number(summary[1])
      const stigRowCount = Number(summary[2])
      const stigAssetRowCount = Number(summary[3])
      expect(collectionRowCount).to.be.greaterThan(0)
      expect(stigRowCount).to.be.greaterThan(0)
      expect(stigAssetRowCount).to.be.greaterThan(0)

      // Collection row count should match distinct collectionIds from eligible stig_asset_map
      const eligibleCollectionIds = await getEligibleSnapshotCollectionIds(pool)
      expect(collectionRowCount).to.equal(eligibleCollectionIds.length)
    })

    it('all rows from one capture share the same snapshotAt', async function () {
      const ats = await getAllTierSnapshotAts()
      for (const [table, tableAts] of Object.entries(ats)) {
        expect(tableAts.length).to.equal(1, `${table} should have one distinct snapshotAt`)
      }
    })

    // The API reads every DATETIME as UTC, so a capture stamped in the database
    // server local time would be charted hours away from when it ran.
    it('stamps the capture and the live point in UTC, whatever the database time zone', async function () {
      const res = await utils.executeRequest(
        `${base}/collection`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.have.lengthOf(2, 'the capture and the live point')
      for (const row of res.body) {
        const minutesFromNow = Math.abs(Date.now() - new Date(row.snapshotAt).getTime()) / 60_000
        expect(minutesFromNow, `snapshotAt ${row.snapshotAt}`).to.be.lessThan(10)
      }
    })

    it('per-STIG rollup tier agrees with a re-aggregation of the fine grain', async function () {
      // The unrestricted stig endpoint reads metrics_snapshot_stig; the fine
      // grain is the audit trail it must always agree with. Aggregate the
      // captured fine-grain rows directly and compare per benchmark.
      const from = encodeURIComponent(new Date(Date.now() - 86400000).toISOString())
      const to = encodeURIComponent(new Date(Date.now() + 3600000).toISOString())
      const res = await utils.executeRequest(
        `${base}/stig?from=${from}&to=${to}`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').that.is.not.empty

      const [agg] = await pool.query(
        `SELECT benchmarkId, revisionStr, COUNT(DISTINCT assetId) AS assetCount,
                SUM(ruleCount) AS ruleCount, SUM(assessedCount) AS assessedCount,
                SUM(pass) AS pass, SUM(fail) AS fail
         FROM metrics_snapshot_stig_asset
         WHERE collectionId = ?
         GROUP BY benchmarkId, revisionStr`, [TEST_COLLECTION_ID])
      expect(res.body.length).to.equal(agg.length, 'one API row per captured (benchmark, revision)')
      for (const expected of agg) {
        const row = res.body.find(r => r.benchmarkId === expected.benchmarkId)
        expect(row, `stig endpoint row for ${expected.benchmarkId}`).to.exist
        expect(row.revisionStr).to.equal(expected.revisionStr)
        expect(Number(row.assetCount)).to.equal(Number(expected.assetCount))
        expect(Number(row.ruleCount)).to.equal(Number(expected.ruleCount))
        expect(Number(row.assessedCount)).to.equal(Number(expected.assessedCount))
        expect(Number(row.pass)).to.equal(Number(expected.pass))
        expect(Number(row.fail)).to.equal(Number(expected.fail))
      }
    })

    it('Collection excluded via metricsSnapshotsEnabled=false is not captured', async function () {
      // Disable for testCollection (direct write: see the helper for why)
      await setCollectionMetricsSnapshotsEnabled(pool, TEST_COLLECTION_ID, false)
      try {
        // Wipe and re-capture
        await clearSnapshots(pool)
        await runTask('CaptureMetricsSnapshot')

        const res = await utils.executeRequest(
          `${base}/index`,
          'GET', adminToken
        )
        expect(res.status).to.equal(200)
        expect(Number(res.body.snapshotCount)).to.equal(0, 'excluded Collection should have no snapshots')
      } finally {
        // Restore settings
        await setCollectionMetricsSnapshotsEnabled(pool, TEST_COLLECTION_ID, null)
      }
    })
  })

  // ==========================================================================
  // B. metrics_snapshots_retain SP (via the RetainMetricsSnapshots task:
  //    daily 30 / weekly 180 / total 366). Removes captures past the total
  //    horizon and thins aging captures to weekly and monthly keepers.
  // ==========================================================================
  describe('SP metrics_snapshots_retain', function () {
    this.timeout(120_000)

    it('removes expired captures and thins aging ones to weekly and monthly keepers across all tiers', async function () {
      await clearSnapshots(pool)

      // Daily 06:00 captures in four zones of the retention horizons:
      //   recent (< 30 days old): kept as-is
      //   weekly zone (30-180 days old): last capture of each ISO week survives,
      //     and so does the last capture of each month (the monthly keeper is
      //     kept through the weekly zone rather than lost at a month boundary)
      //   monthly zone (180-366 days old): last capture of each month survives
      //   expired (> 366 days old): removed
      // Blocks sit >= 10 days from every zone boundary so a timezone skew
      // between this process and the DB cannot change a day's zone.
      const seededAts = [
        ...[3, 4, 5],                                            // recent
        ...Array.from({ length: 40 }, (_, i) => 80 + i),         // weekly zone (always spans a month end)
        ...Array.from({ length: 40 }, (_, i) => 220 + i),        // monthly zone
        ...Array.from({ length: 6 }, (_, i) => 380 + i),         // expired
      ].map(daysAgoAt6)

      await seedTiers({ collectionId: TEST_COLLECTION_ID, days: seededAts, benchmarks: [{ benchmarkId: 'VPN_SRG_TEST', revisionStr: 'V1R1' }], assetIds: [TEST_ASSET_ID] })

      const runId = await runTask('RetainMetricsSnapshots')

      // Expected survivors, replicating the SP rule: keepers are the max
      // seeded capture of each ISO week / calendar month
      const expected = expectedRetainSurvivors(seededAts)
      const totalCutoff = daysAgoAt6(366).slice(0, 10) + ' 00:00:00'
      const expired = seededAts.filter(at => at < totalCutoff).length
      expect(expired, 'seed layout should produce expired captures').to.be.greaterThan(0)

      // Every tier is thinned by the same snapshotAt set
      const survivors = await getAllTierSnapshotAts()
      for (const [table, tableAts] of Object.entries(survivors)) {
        expect(tableAts, table).to.deep.equal(expected)
      }

      const messages = await getRunOutputMessages(runId)
      const removed = seededAts.length - expected.length
      expect(removed - expired, 'seed layout should produce something to thin').to.be.greaterThan(0)
      expect(messages.some(m => new RegExp(`removed ${removed} Collection captures from ${removed} capture times \\(${expired} past the retention horizon\\):`).test(m)),
        `output should report removing ${removed} captures, ${expired} expired`).to.be.true
    })

    it('chooses keepers per Collection, so a Collection whose captures stop keeps its own last capture of each period', async function () {
      await clearSnapshots(pool)
      const OTHER_COLLECTION_ID = reference.scrapCollection.collectionId

      // Collection 21 is captured daily across the weekly zone. The other
      // Collection is captured on the same days until it stops (opted out, say)
      // partway through an ISO week, so its last capture of that week is
      // earlier than Collection 21's. The stop day is the first one from 100
      // days back that is not a Sunday (a Monday-Saturday day always has a
      // later day in its ISO week) and not the last day of a month (whose
      // capture Collection 21 also keeps, as its monthly keeper).
      const allDays = Array.from({ length: 40 }, (_, i) => 80 + i)
      const stopDay = [100, 101, 102].find(n =>
        new Date(daysAgoAt6(n).replace(' ', 'T')).getDay() !== 0 &&
        daysAgoAt6(n).slice(0, 7) === daysAgoAt6(n - 1).slice(0, 7))
      const ats21 = allDays.map(daysAgoAt6)
      const atsOther = allDays.filter(n => n >= stopDay).map(daysAgoAt6)
      const benchmarks = [{ benchmarkId: 'VPN_SRG_TEST', revisionStr: 'V1R1' }]
      await seedTiers({ collectionId: TEST_COLLECTION_ID, days: ats21, benchmarks, assetIds: [TEST_ASSET_ID] })
      await seedTiers({ collectionId: OTHER_COLLECTION_ID, days: atsOther, benchmarks, assetIds: [TEST_ASSET_ID] })

      await runTask('RetainMetricsSnapshots')

      const expected21 = expectedRetainSurvivors(ats21)
      const expectedOther = expectedRetainSurvivors(atsOther)
      // The layout has to exercise the rule: the other Collection's last
      // capture is a keeper for it but not for Collection 21
      const stopAt = daysAgoAt6(stopDay)
      expect(expectedOther, 'stop-day capture is the other Collection\'s week keeper').to.include(stopAt)
      expect(expected21, 'stop-day capture is not Collection 21\'s keeper').to.not.include(stopAt)

      for (const table of SNAPSHOT_TABLES) {
        for (const [collectionId, expected] of [[TEST_COLLECTION_ID, expected21], [OTHER_COLLECTION_ID, expectedOther]]) {
          const [rows] = await pool.query(
            `SELECT DISTINCT DATE_FORMAT(snapshotAt, '%Y-%m-%d %H:%i:%s') AS at FROM ${table}
             WHERE collectionId = ? ORDER BY at`, [collectionId])
          expect(rows.map(r => r.at), `${table}, Collection ${collectionId}`).to.deep.equal(expected)
        }
      }
    })

    it('applies a Collection\'s own retention to that Collection only', async function () {
      await clearSnapshots(pool)
      const OTHER_COLLECTION_ID = reference.scrapCollection.collectionId
      const url = `${config.baseUrl}/collections/${TEST_COLLECTION_ID}`
      const retention = { dailyDays: 60, weeklyDays: 100, totalDays: 250 }
      const patched = await utils.executeRequest(url, 'PATCH', adminToken,
        { settings: { ...requestBodies.resetTestCollection.settings, metricsSnapshotsRetention: retention } })
      expect(patched.status).to.equal(200)

      // Blocks on each side of where the two policies differ: 40-49 days is
      // thinned only by the default daily age, 120-159 falls in the monthly
      // zone only under the custom weekly age, and 270-309 survives only
      // under the default total. 400-405 is expired for both.
      const ats = [
        ...Array.from({ length: 10 }, (_, i) => 40 + i),
        ...Array.from({ length: 40 }, (_, i) => 120 + i),
        ...Array.from({ length: 40 }, (_, i) => 270 + i),
        ...Array.from({ length: 6 }, (_, i) => 400 + i),
      ].map(daysAgoAt6)
      const benchmarks = [{ benchmarkId: 'VPN_SRG_TEST', revisionStr: 'V1R1' }]
      await seedTiers({ collectionId: TEST_COLLECTION_ID, days: ats, benchmarks, assetIds: [TEST_ASSET_ID] })
      await seedTiers({ collectionId: OTHER_COLLECTION_ID, days: ats, benchmarks, assetIds: [TEST_ASSET_ID] })

      const runId = await runTask('RetainMetricsSnapshots')

      const custom = expectedRetainSurvivors(ats, retention)
      const byDefault = expectedRetainSurvivors(ats)
      expect(custom).to.not.deep.equal(byDefault)
      for (const table of SNAPSHOT_TABLES) {
        for (const [collectionId, expected] of [[TEST_COLLECTION_ID, custom], [OTHER_COLLECTION_ID, byDefault]]) {
          const [rows] = await pool.query(
            `SELECT DISTINCT DATE_FORMAT(snapshotAt, '%Y-%m-%d %H:%i:%s') AS at FROM ${table}
             WHERE collectionId = ? ORDER BY at`, [collectionId])
          expect(rows.map(r => r.at), `${table}, Collection ${collectionId}`).to.deep.equal(expected)
        }
      }
      const messages = await getRunOutputMessages(runId)
      expect(messages.some(m => /^1 Collection\(s\) use their own retention setting/.test(m))).to.be.true
    })

    it('is idempotent: a second run removes nothing', async function () {
      const before = await getDistinctSnapshotAts(pool, 'metrics_snapshot_collection')

      const runId = await runTask('RetainMetricsSnapshots')

      expect(await getDistinctSnapshotAts(pool, 'metrics_snapshot_collection')).to.deep.equal(before)
      const messages = await getRunOutputMessages(runId)
      expect(messages.some(m => /no captures eligible for removal/.test(m)),
        'output should report nothing eligible').to.be.true
    })
  })

  // ==========================================================================
  // Opt-out durability: clients that do not know the setting save the
  // settings object without it. The next describe reloads appdata.
  // ==========================================================================
  describe('metricsSnapshotsEnabled survives settings saves that omit it', function () {
    const url = `${config.baseUrl}/collections/${TEST_COLLECTION_ID}`
    const settingsWithoutKey = requestBodies.resetTestCollection.settings

    async function storedSetting () {
      const res = await utils.executeRequest(url, 'GET', adminToken)
      expect(res.status).to.equal(200)
      return res.body.settings.metricsSnapshotsEnabled
    }

    before(async function () {
      const res = await utils.executeRequest(url, 'PATCH', adminToken,
        { settings: { ...settingsWithoutKey, metricsSnapshotsEnabled: false } })
      expect(res.status).to.equal(200)
      expect(res.body.settings.metricsSnapshotsEnabled).to.equal(false)
    })

    it('PATCH of settings without the key keeps the stored opt-out', async function () {
      const res = await utils.executeRequest(url, 'PATCH', adminToken, { settings: settingsWithoutKey })
      expect(res.status).to.equal(200)
      expect(res.body.settings.metricsSnapshotsEnabled).to.equal(false)
      expect(await storedSetting()).to.equal(false)
    })

    it('PUT of a Collection without the key keeps the stored opt-out', async function () {
      const body = await utils.putCollection(TEST_COLLECTION_ID, requestBodies.resetTestCollection)
      expect(body.settings.metricsSnapshotsEnabled).to.equal(false)
      expect(await storedSetting()).to.equal(false)
    })

    it('an explicit value in the request still wins', async function () {
      const res = await utils.executeRequest(url, 'PATCH', adminToken,
        { settings: { ...settingsWithoutKey, metricsSnapshotsEnabled: true } })
      expect(res.status).to.equal(200)
      expect(res.body.settings.metricsSnapshotsEnabled).to.equal(true)
    })
  })

  describe('metricsSnapshotsRetention setting', function () {
    const url = `${config.baseUrl}/collections/${TEST_COLLECTION_ID}`
    const settingsWithoutKey = requestBodies.resetTestCollection.settings
    const retention = { dailyDays: 30, weeklyDays: 90, totalDays: 180 }
    const patchRetention = metricsSnapshotsRetention => utils.executeRequest(url, 'PATCH', adminToken,
      { settings: { ...settingsWithoutKey, metricsSnapshotsRetention } })

    it('is stored, and survives a PATCH and a PUT that omit it', async function () {
      const stored = await patchRetention(retention)
      expect(stored.status).to.equal(200)
      expect(stored.body.settings.metricsSnapshotsRetention).to.deep.equal(retention)

      const patched = await utils.executeRequest(url, 'PATCH', adminToken, { settings: settingsWithoutKey })
      expect(patched.status).to.equal(200)
      expect(patched.body.settings.metricsSnapshotsRetention).to.deep.equal(retention)

      const put = await utils.putCollection(TEST_COLLECTION_ID, requestBodies.resetTestCollection)
      expect(put.settings.metricsSnapshotsRetention).to.deep.equal(retention)
    })

    it('rejects ages out of order (422) or out of range (400)', async function () {
      expect((await patchRetention({ ...retention, dailyDays: 50, weeklyDays: 40 })).status).to.equal(422)
      expect((await patchRetention({ ...retention, weeklyDays: 150, totalDays: 120 })).status).to.equal(422)
      expect((await patchRetention({ ...retention, dailyDays: 0 })).status).to.equal(400)
      expect((await patchRetention({ ...retention, dailyDays: 61 })).status).to.equal(400)
      expect((await patchRetention({ ...retention, weeklyDays: 181, totalDays: 366 })).status).to.equal(400)
      expect((await patchRetention({ ...retention, totalDays: 367 })).status).to.equal(400)
      expect((await patchRetention({ dailyDays: 30 })).status).to.equal(400)
    })
  })

  // ==========================================================================
  // C. delete_disabled() snapshot cleanup (via WipeDeletedObjects task)
  // ==========================================================================
  describe('delete_disabled snapshot cleanup', function () {
    this.timeout(60_000)

    before(async function () {
      this.timeout(120_000)
      await utils.loadAppData()
    })

    it('removes snapshot rows for a Collection when it is disabled and the WipeDeletedObjects task runs', async function () {
      // Capture a snapshot so Collection 21 has rows
      await clearSnapshots(pool)
      await runTask('CaptureMetricsSnapshot')

      const indexRes = await utils.executeRequest(
        `${base}/index`,
        'GET', adminToken
      )
      expect(indexRes.status).to.equal(200)
      expect(Number(indexRes.body.snapshotCount)).to.be.greaterThan(0, 'should have snapshot rows before')

      // Disable the Collection
      const deleteRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${TEST_COLLECTION_ID}`, 'DELETE', adminToken
      )
      expect(deleteRes.status).to.equal(200)

      // Run delete_disabled — it also deletes the collection row itself, so
      // the snapshot read API can no longer address the Collection and the
      // removal is asserted against the tables.
      const runId = await runTask('WipeDeletedObjects')

      expect(await countSnapshotRows(pool, 'metrics_snapshot_collection', TEST_COLLECTION_ID))
        .to.equal(0, 'metrics_snapshot_collection rows should be removed')
      expect(await countSnapshotRows(pool, 'metrics_snapshot_stig', TEST_COLLECTION_ID))
        .to.equal(0, 'metrics_snapshot_stig rows should be removed')
      expect(await countSnapshotRows(pool, 'metrics_snapshot_stig_asset', TEST_COLLECTION_ID))
        .to.equal(0, 'metrics_snapshot_stig_asset rows should be removed')

      // The disabled collection rows are how the task finds the Collections
      // to purge, so the snapshots must go first: a run interrupted between
      // the two steps then retries the purge rather than orphaning the rows
      // run output is listed newest first; reverse it into run order
      const messages = (await getRunOutputMessages(runId)).reverse()
      const purgeAt = messages.findIndex(m => /^deleting metrics snapshots for \d+ Collections$/.test(m))
      const collectionsAt = messages.findIndex(m => /^deleting \d+ collections$/.test(m))
      expect(purgeAt, 'output should report the snapshot purge').to.be.at.least(0)
      expect(collectionsAt, 'output should report the collection delete').to.be.at.least(0)
      expect(purgeAt, 'snapshots are purged before the collection rows are deleted').to.be.lessThan(collectionsAt)
      // The collection itself is deleted by delete_disabled; loadAppData in block E restores DB state
    })
  })

  // ==========================================================================
  // E. GET /collections/{id}/metrics/snapshots/index
  // ==========================================================================
  describe('GET /collections/{collectionId}/metrics/snapshots/index', function () {
    this.timeout(30_000)

    before(async function () {
      this.timeout(120_000)
      await utils.loadAppData()
      await clearSnapshots(pool)

      // 3 synthetic snapshots with distinct snapshotAt values, 2 benchmarks x 2 assets
      await seedTiers({
        collectionId: TEST_COLLECTION_ID,
        days: ['2026-05-10 00:05:00', '2026-05-11 00:05:00', '2026-05-12 00:05:00'],
        benchmarks: [{ benchmarkId: 'VPN_SRG_TEST', revisionStr: 'V1R1' }, { benchmarkId: 'Windows_10_STIG_TEST', revisionStr: 'V1R23' }],
        assetIds: [42, 62],
      })
    })

    after(async function () {
      await clearSnapshots(pool, [TEST_COLLECTION_ID])
    })

    it('returns 200 with index shape including snapshotCount >= 3', async function () {
      const res = await utils.executeRequest(
        `${base}/index`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.have.property('earliestSnapshotAt')
      expect(res.body).to.have.property('latestSnapshotAt')
      expect(res.body).to.have.property('snapshotCount')
      expect(res.body).to.have.property('benchmarkIds').that.is.an('array')
      expect(res.body).to.have.property('assets').that.is.an('array')
      for (const asset of res.body.assets) expect(asset.assetId).to.be.a('string')
      expect(Number(res.body.snapshotCount)).to.be.at.least(3)
    })

    it('returns 403 for collectioncreator (no grant on Collection)', async function () {
      const res = await utils.executeRequest(
        `${base}/index`,
        'GET', collectioncreatorToken
      )
      expect(res.status).to.equal(403)
    })
  })

  // ==========================================================================
  // F. GET /collections/{id}/metrics/snapshots/collection
  // ==========================================================================
  describe('GET /collections/{collectionId}/metrics/snapshots/collection', function () {
    this.timeout(30_000)

    // We insert 10 rows for Jan 1-10 2026 into the test collection
    const COL_ID = parseInt(TEST_COLLECTION_ID)
    const snapshots10 = Array.from({ length: 10 }, (_, i) => {
      const day = String(i + 1).padStart(2, '0')
      return `2026-01-${day} 00:05:00`
    })

    before(async function () {
      await clearSnapshots(pool)
      await insertCollectionSnapshots(pool, snapshots10.map(ts => makeCollectionRow(COL_ID, ts)))
    })

    after(async function () {
      await clearSnapshots(pool, [COL_ID])
    })

    it('full range from=2026-01-01 to=2026-01-10 returns 10 rows ordered ASC', async function () {
      const res = await utils.executeRequest(
        `${base}/collection?from=2026-01-01T00%3A00%3A00Z&to=2026-01-10T23%3A59%3A59Z`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').with.lengthOf(10)
      for (const row of res.body) expect(row.collectionId).to.equal(TEST_COLLECTION_ID)
      // Verify ascending order
      for (let i = 1; i < res.body.length; i++) {
        expect(new Date(res.body[i].snapshotAt).getTime())
          .to.be.greaterThanOrEqual(new Date(res.body[i - 1].snapshotAt).getTime())
      }
    })

    it('from=2026-01-03 to=2026-01-05 returns 3 rows (inclusive boundaries)', async function () {
      const res = await utils.executeRequest(
        `${base}/collection?from=2026-01-03T00%3A00%3A00Z&to=2026-01-05T23%3A59%3A59Z`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').with.lengthOf(3)
    })

    it('resolution=weekly over 10-day range returns 2 rows', async function () {
      // Jan 1 is Thu of ISO week 1; Jan 8 starts ISO week 2
      const res = await utils.executeRequest(
        `${base}/collection?from=2026-01-01T00%3A00%3A00Z&to=2026-01-10T23%3A59%3A59Z&resolution=weekly`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').with.lengthOf(2)
    })

    it('range > 365 days returns 400', async function () {
      const res = await utils.executeRequest(
        `${base}/collection?from=2025-01-01T00%3A00%3A00Z&to=2026-06-01T00%3A00%3A00Z`,
        'GET', adminToken
      )
      expect(res.status).to.equal(400)
    })

    it('range with no matching snapshots returns 200 with empty array', async function () {
      const res = await utils.executeRequest(
        `${base}/collection?from=2025-01-01T00%3A00%3A00Z&to=2025-01-31T23%3A59%3A59Z`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').with.lengthOf(0)
    })
  })

  // ==========================================================================
  // G. GET /collections/{id}/metrics/snapshots/stig
  // ==========================================================================
  describe('GET /collections/{collectionId}/metrics/snapshots/stig', function () {
    this.timeout(30_000)

    const COL_ID = parseInt(TEST_COLLECTION_ID)
    const STIG_DAYS = ['2026-01-11 00:05:00', '2026-01-12 00:05:00', '2026-01-13 00:05:00']
    const STIG_BENCHMARKS = [
      { benchmarkId: 'VPN_SRG_TEST', revisionStr: 'V1R1' },
      { benchmarkId: 'Windows_10_STIG_TEST', revisionStr: 'V1R23' }
    ]
    const STIG_ASSET_ID = 42

    before(async function () {
      await clearSnapshots(pool)

      await seedTiers({ collectionId: COL_ID, days: STIG_DAYS, benchmarks: STIG_BENCHMARKS, assetIds: [STIG_ASSET_ID] })
    })

    after(async function () {
      await clearSnapshots(pool, [COL_ID])
    })

    it('returns one row per (snapshotAt, benchmarkId, revisionStr): 3 days x 2 benchmarks = 6 rows', async function () {
      const res = await utils.executeRequest(
        `${base}/stig?from=2026-01-11T00%3A00%3A00Z&to=2026-01-13T23%3A59%3A59Z`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').with.lengthOf(6)
    })

    it('benchmarkId filter narrows to 3 rows (one per day)', async function () {
      const res = await utils.executeRequest(
        `${base}/stig?from=2026-01-11T00%3A00%3A00Z&to=2026-01-13T23%3A59%3A59Z&benchmarkId=VPN_SRG_TEST`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').with.lengthOf(3)
      for (const row of res.body) {
        expect(row.benchmarkId).to.equal('VPN_SRG_TEST')
      }
    })

    it('every row has a non-null revisionStr', async function () {
      const res = await utils.executeRequest(
        `${base}/stig?from=2026-01-11T00%3A00%3A00Z&to=2026-01-13T23%3A59%3A59Z`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      for (const row of res.body) {
        expect(row.revisionStr).to.be.a('string').and.not.equal(null)
      }
    })
  })

  // ==========================================================================
  // H. GET /collections/{id}/metrics/snapshots/stigAsset
  // ==========================================================================
  describe('GET /collections/{collectionId}/metrics/snapshots/stigAsset', function () {
    this.timeout(30_000)

    const COL_ID = parseInt(TEST_COLLECTION_ID)
    const ASSET_ID = parseInt(TEST_ASSET_ID)
    const BENCHMARK = 'VPN_SRG_TEST'
    const REVISION = 'V1R1'
    const SA_DAYS = [
      '2026-01-14 00:05:00',
      '2026-01-15 00:05:00',
      '2026-01-16 00:05:00',
      '2026-01-17 00:05:00',
      '2026-01-18 00:05:00'
    ]

    before(async function () {
      await clearSnapshots(pool)
      await insertStigAssetSnapshots(
        pool,
        SA_DAYS.map(ts => makeStigAssetRow(COL_ID, ASSET_ID, BENCHMARK, REVISION, ts))
      )
    })

    after(async function () {
      await clearSnapshots(pool, [COL_ID])
    })

    it('returns 5 rows in date order for the exact (asset, benchmark) pair', async function () {
      const res = await utils.executeRequest(
        `${base}/stigAsset?from=2026-01-14T00%3A00%3A00Z&to=2026-01-18T23%3A59%3A59Z&benchmarkId=${BENCHMARK}&assetId=${ASSET_ID}`,
        'GET', adminToken
      )
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').with.lengthOf(5)
      for (const row of res.body) expect(row.assetId).to.equal(String(ASSET_ID))
      for (let i = 1; i < res.body.length; i++) {
        expect(new Date(res.body[i].snapshotAt).getTime())
          .to.be.greaterThanOrEqual(new Date(res.body[i - 1].snapshotAt).getTime())
      }
    })

    it('returns 400 when benchmarkId is omitted', async function () {
      const res = await utils.executeRequest(
        `${base}/stigAsset?from=2026-01-14T00%3A00%3A00Z&to=2026-01-18T23%3A59%3A59Z&assetId=${ASSET_ID}`,
        'GET', adminToken
      )
      expect(res.status).to.equal(400)
    })

    it('returns 400 when assetId is omitted', async function () {
      const res = await utils.executeRequest(
        `${base}/stigAsset?from=2026-01-14T00%3A00%3A00Z&to=2026-01-18T23%3A59%3A59Z&benchmarkId=${BENCHMARK}`,
        'GET', adminToken
      )
      expect(res.status).to.equal(400)
    })
  })

  // ==========================================================================
  // I. Label-cohort filter on the collection and stig series
  //    labelId/labelName/labelMatch resolve TODAY'S membership to a set of
  //    Assets and project it back through history (fine-grain re-aggregation
  //    restricted to the cohort). Membership is discovered through the API so
  //    the expectations follow the fixture rather than restate it.
  // ==========================================================================
  describe('Label-cohort filter on GET metrics/snapshots/{collection|stig}', function () {
    this.timeout(30_000)

    const COL_ID = parseInt(TEST_COLLECTION_ID)
    // Mon-Wed of ISO week 3, so weekly resolution collapses to one bucket.
    const DAYS = ['2026-01-12 00:05:00', '2026-01-13 00:05:00', '2026-01-14 00:05:00']
    const RANGE = 'from=2026-01-12T00%3A00%3A00Z&to=2026-01-14T23%3A59%3A59Z'
    const BENCHMARKS = [
      { benchmarkId: 'VPN_SRG_TEST', revisionStr: 'V1R1' },
      { benchmarkId: 'Windows_10_STIG_TEST', revisionStr: 'V1R23' }
    ]
    const SEEDED_ASSET_IDS = reference.testCollection.assetIds.map(Number)
    // Distinct per-Asset pass counts so a wrong cohort changes the sums, not
    // just assetCount.
    const passFor = assetId => assetId

    const LVL1_LABEL = reference.testCollection.lvl1Label
    const LVL1_LABEL_NAME = reference.testCollection.lvl1LabelName
    let lvl1Assets      // seeded assetIds carrying the lvl1 Label today
    let unlabeledAssets // seeded assetIds carrying no Label today
    let labeledAssets   // Set of every assetId in the Collection carrying any Label today

    async function labelAssetIds (labelId) {
      const res = await utils.executeRequest(
        `${config.baseUrl}/collections/${TEST_COLLECTION_ID}/labels/${labelId}/assets`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      return res.body.map(a => Number(a.assetId))
    }

    before(async function () {
      const labelsRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${TEST_COLLECTION_ID}/labels`, 'GET', adminToken)
      expect(labelsRes.status).to.equal(200)
      const labeled = new Set((await Promise.all(labelsRes.body.map(l => labelAssetIds(l.labelId)))).flat())
      labeledAssets = labeled
      lvl1Assets = (await labelAssetIds(LVL1_LABEL)).filter(id => SEEDED_ASSET_IDS.includes(id))
      unlabeledAssets = SEEDED_ASSET_IDS.filter(id => !labeled.has(id))
      expect(lvl1Assets, 'fixture: lvl1 Label on a seeded Asset').to.not.be.empty
      expect(unlabeledAssets, 'fixture: an unlabeled seeded Asset').to.not.be.empty

      await clearSnapshots(pool)
      await seedTiers({
        collectionId: COL_ID, days: DAYS, benchmarks: BENCHMARKS, assetIds: SEEDED_ASSET_IDS,
        stigAssetRow: row => ({ ...row, pass: passFor(row.assetId) }),
      })
    })

    after(async function () {
      await clearSnapshots(pool, [COL_ID])
    })

    const sumPass = assetIds => assetIds.reduce((sum, id) => sum + passFor(id), 0)

    it('index?labelId= lists only the Assets carrying that Label today', async function () {
      const res = await utils.executeRequest(`${base}/index?labelId=${LVL1_LABEL}`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      const cohort = await labelAssetIds(LVL1_LABEL)
      const ids = res.body.assets.map(a => Number(a.assetId))
      expect(ids).to.not.be.empty
      for (const id of ids) expect(cohort, `asset ${id} outside the Label cohort`).to.include(id)
      // Coverage is Collection-wide regardless of the filter
      expect(Number(res.body.snapshotCount)).to.equal(DAYS.length)
    })

    it('index?labelMatch=null lists only the unlabeled Assets', async function () {
      const res = await utils.executeRequest(`${base}/index?labelMatch=null`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      const ids = res.body.assets.map(a => Number(a.assetId))
      expect(ids).to.not.be.empty
      for (const id of ids) expect(labeledAssets.has(id), `asset ${id} carries a Label`).to.be.false
    })

    function expectCollectionCohort (rows, cohort) {
      expect(rows).to.be.an('array').with.lengthOf(DAYS.length)
      for (const row of rows) {
        expect(row.collectionId).to.equal(TEST_COLLECTION_ID)
        expect(row.collectionName).to.be.a('string')
        expect(row.assetCount).to.equal(cohort.length)
        expect(row.stigCount).to.equal(BENCHMARKS.length)
        expect(row.checklistCount).to.equal(cohort.length * BENCHMARKS.length)
        expect(Number(row.pass)).to.equal(sumPass(cohort) * BENCHMARKS.length)
        expect(row).to.not.have.property('isCurrent')
      }
    }

    it('collection?labelId= charts only the Assets carrying that Label today', async function () {
      const res = await utils.executeRequest(`${base}/collection?${RANGE}&labelId=${LVL1_LABEL}`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      expectCollectionCohort(res.body, lvl1Assets)
    })

    it('collection?labelName= selects the same cohort as labelId', async function () {
      const byId = await utils.executeRequest(`${base}/collection?${RANGE}&labelId=${LVL1_LABEL}`, 'GET', adminToken)
      const byName = await utils.executeRequest(`${base}/collection?${RANGE}&labelName=${encodeURIComponent(LVL1_LABEL_NAME)}`, 'GET', adminToken)
      expect(byName.status).to.equal(200)
      expect(byName.body).to.deep.equal(byId.body)
    })

    it('collection?labelMatch=null charts only the unlabeled Assets', async function () {
      const res = await utils.executeRequest(`${base}/collection?${RANGE}&labelMatch=null`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      expectCollectionCohort(res.body, unlabeledAssets)
    })

    it('collection?labelMatch=null&labelId= is the union of the two cohorts', async function () {
      const res = await utils.executeRequest(`${base}/collection?${RANGE}&labelMatch=null&labelId=${LVL1_LABEL}`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      expectCollectionCohort(res.body, [...new Set([...unlabeledAssets, ...lvl1Assets])])
    })

    it('collection without a label filter still reads the rollup tier', async function () {
      const res = await utils.executeRequest(`${base}/collection?${RANGE}`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      expect(res.body).to.have.lengthOf(DAYS.length)
      // makeCollectionRow seeds assetCount 3, which no seeded cohort produces.
      expect(res.body[0].assetCount).to.equal(makeCollectionRow(COL_ID, DAYS[0]).assetCount)
    })

    it('collection?labelId=&resolution=weekly buckets the cohort to one point', async function () {
      const [weekly, daily] = await Promise.all([
        utils.executeRequest(`${base}/collection?${RANGE}&resolution=weekly&labelId=${LVL1_LABEL}`, 'GET', adminToken),
        utils.executeRequest(`${base}/collection?${RANGE}&labelId=${LVL1_LABEL}`, 'GET', adminToken),
      ])
      expect(weekly.status).to.equal(200)
      expect(weekly.body).to.have.lengthOf(1)
      // The bucket keeps the last capture of the week.
      expect(weekly.body[0]).to.deep.equal(daily.body.at(-1))
    })

    it('stig?labelId= returns one row per (day, STIG) over the cohort', async function () {
      const res = await utils.executeRequest(`${base}/stig?${RANGE}&labelId=${LVL1_LABEL}`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      expect(res.body).to.have.lengthOf(DAYS.length * BENCHMARKS.length)
      for (const row of res.body) {
        expect(row.assetCount).to.equal(lvl1Assets.length)
        expect(Number(row.pass)).to.equal(sumPass(lvl1Assets))
        expect(row.revisionStr).to.be.a('string')
      }
    })

    it('stig?labelId=&benchmarkId= narrows to one STIG', async function () {
      const res = await utils.executeRequest(`${base}/stig?${RANGE}&labelId=${LVL1_LABEL}&benchmarkId=VPN_SRG_TEST`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      expect(res.body).to.have.lengthOf(DAYS.length)
      for (const row of res.body) {
        expect(row.benchmarkId).to.equal('VPN_SRG_TEST')
        expect(row.assetCount).to.equal(lvl1Assets.length)
      }
    })

    it('an up-to-now window appends a live point filtered to the same cohort', async function () {
      // The start is relative to today: a window from a fixed date to now
      // would grow past the range cap.
      const from = encodeURIComponent(new Date(Date.now() - 30 * 86400000).toISOString())
      const [series, live] = await Promise.all([
        utils.executeRequest(`${base}/collection?from=${from}&labelId=${LVL1_LABEL}`, 'GET', adminToken),
        utils.executeRequest(`${config.baseUrl}/collections/${TEST_COLLECTION_ID}/metrics/summary/collection?labelId=${LVL1_LABEL}`, 'GET', adminToken),
      ])
      expect(series.status).to.equal(200)
      expect(live.status).to.equal(200)
      const last = series.body.at(-1)
      expect(last.isCurrent).to.equal(1)
      expect(last.assetCount).to.equal(live.body.assets)
      expect(last.checklistCount).to.equal(live.body.checklists)
    })

    it('a label filter that matches no Asset returns an empty series', async function () {
      const res = await utils.executeRequest(`${base}/collection?${RANGE}&labelName=no-such-label`, 'GET', adminToken)
      expect(res.status).to.equal(200)
      expect(res.body).to.be.an('array').that.is.empty
    })
  })

  // ==========================================================================
  // I. Access gate — snapshot endpoints require a Full or higher Grant. A
  //    Restricted (roleId 1) caller is refused outright: the rollup tiers span
  //    every Asset and cannot be ACL-filtered, and filtering history through
  //    today's grants would chart a cohort that never existed. lvl1 holds a
  //    Restricted grant on Collection 21.
  // ==========================================================================
  describe('GET metrics/snapshots requires a Full or higher Grant', function () {
    this.timeout(30_000)

    const lvl1Token = iterations.find(i => i.name === 'lvl1').token
    const endpoints = ['index', 'collection', 'stig', 'stigAsset']

    // stigAsset requires its pair params, and request validation runs before
    // the grant check, so send them or the response is 400 rather than 403.
    const query = { stigAsset: '?benchmarkId=VPN_SRG_TEST&assetId=42' }

    for (const endpoint of endpoints) {
      it(`${endpoint}: Restricted caller receives 403`, async function () {
        const res = await utils.executeRequest(`${base}/${endpoint}${query[endpoint] ?? ''}`, 'GET', lvl1Token)
        expect(res.status).to.equal(403)
      })
    }

    it('responses are not stored by the browser, which would serve them without the Grant check', async function () {
      const res = await fetch(`${base}/index`, { headers: { Authorization: `Bearer ${adminToken}` } })
      expect(res.status).to.equal(200)
      expect(res.headers.get('cache-control')).to.equal('no-store')
    })

    it('index: an Owner is not gated', async function () {
      const res = await utils.executeRequest(`${base}/index`, 'GET', adminToken)
      expect(res.status).to.equal(200)
    })
  })
})

# Metrics Snapshots (Timeline) — Review Hand-off

**Branch:** `new-client-time-series-label-filters` → target `main`
**Scope:** 118 files, ~9.7k lines added vs `main`. Three snapshot tables, two stored procedures, four read endpoints, a clientV2 **Timeline** tab, a per-Collection switch in Manage > Tasks, integration + unit tests, admin guide.

> **Want to see it with real data?** The snapshot tables start empty until the nightly Job accumulates history. To demo the Timeline immediately, run the synthetic seeder against your own Collection data: `node test/utils/seed-metrics-snapshots.js` (dev/demo only; see **§9**). Or restore the demo database archive, which already holds 200 days of history for four Collections (see **§10**).

---

## 1. What it does

Records a nightly point-in-time snapshot of each Collection's `stig_asset_map` metrics and charts the history in a **Timeline** tab on `CollectionView`. Three storage tiers, all written in one transaction from the same source rows:

| Table | Grain | Serves |
| --- | --- | --- |
| `metrics_snapshot_collection` | one row per (Collection, capture) | Collection view, Timeline index |
| `metrics_snapshot_stig` | one row per (Collection, STIG, capture) | per-STIG view |
| `metrics_snapshot_stig_asset` | one row per (Collection, Asset, STIG, capture) | Asset × STIG view, Asset-scoped STIG view, Label-cohort reads |

Rows carry no FKs. Names (`collectionName`, `assetName`, `revisionStr`), `ruleCount` and the assigned-by-severity CORA denominators are frozen at capture on every tier, so no snapshot read joins `revision`. Each capture shares one `snapshotAt` across all three tables. 

**Live point.** When a series request omits `to`, the service appends the current state (read from `stig_asset_map`, same shape as a snapshot row, `isCurrent: true`) so an up-to-now chart ends at today even before tonight's capture.

**Label cohort filter.** The Collection and STIG series accept `labelId` / `labelName` / `labelMatch` (the shared trio behind `dbUtils.sqlLabelAssetIds`). Under a Label filter the series is re-aggregated from the fine grain over the Assets that carry the Label **today** (a multi-Label Asset counts once), joined as a materialized derived table rather than an `IN (subquery)` so each Asset's history is read once; with no filter the rollup tiers answer directly. Weekly and monthly resolution resolve their bucket dates with a separate query and bind them as literals, which keeps the cohort reads on the `(collectionId, assetId, snapshotAt)` index. The client sends `labelName` from the route-held Collection Label filter (`useLabelFilterQuery`, shared with the dashboard tabs and Collection Review); `labelId` stays available in the API. The `index` endpoint accepts the same trio for its Asset roster, but the client does not send it: the Timeline reads only the index's coverage fields, which do not depend on Labels.

## 2. Jobs, Tasks and the per-Collection switch

- **`Metrics Snapshots`** (system Job) runs two Tasks in order: **`CaptureMetricsSnapshot`** (`capture_metrics_snapshot()`), then **`RetainMetricsSnapshots`** (`metrics_snapshots_retain(30, 180, 366)`). One schedule therefore both records history and bounds its storage. The Job is seeded with an enabled recurring event, every day at 03:00 database server time, so history accumulates from the first night; admins move, pause or remove it in Service Jobs.
- The retention horizons (30 daily / 180 weekly / 366 total) are fixed in the seeded Task command. Task commands cannot take arguments and a system Job accepts no Task changes through the API, so the defaults have no admin-facing choice. A Collection overrides them with `collection.settings.metricsSnapshotsRetention` (`dailyDays` / `weeklyDays` / `totalDays`, saved from the same Manage > Configuration > Tasks panel as the opt-out, which offers four presets: 30/60/180, 30/90/180, 30/180/366 and 60/180/366; the API accepts any ordered ages within its bounds, and the panel shows a non-preset value as Custom); the SP reads it per Collection and clamps it by the same rules as its arguments. As with the opt-out, a settings PATCH or PUT that omits the key keeps the stored value.
- The capture SP logs a warning to the run output when `CaptureMetricsSnapshot` is mapped to more than one Job, or when no retention Task is mapped to any Job. The retain SP warns when more than one retention Task is mapped (the shortest horizons govern).
- **Per-Collection opt-out.** `collection.settings.metricsSnapshotsEnabled` (spec property on `CollectionSettings`; absent = enabled) is honored by the capture SP. It is exposed in **Manage > Configuration > Tasks**: `CaptureMetricsSnapshot` carries a `collectionConfig` pointer (`#/components/schemas/CollectionSettings/properties/metricsSnapshotsEnabled`), which is what the unelevated `GET /jobs/tasks` list filters on, so the Task appears in the panel beside Review Aging. The panel shows a Collection-scoped description, the Job's schedule, and a switch that saves the setting through the normal Collection PATCH (Manage or Owner). A Collection PATCH or PUT whose settings omit the key keeps a stored `false`: a client that does not know the setting (the legacy UI) sends the settings object without it, and absent means enabled, so the opt-out would otherwise be lost on its next save. Review Aging keeps its own config endpoints and rules table; the two are the only Tasks with per-Collection configuration.
- The Timeline tab is hidden for a Collection whose setting is `false` (and for Restricted users); a Timeline URL for such a Collection (e.g. the breadcrumb reopening the last tab) lands on the STIGs tab, and the graph icons on the STIGs and Assets tabs are gated on the same condition. Saving the switch emits `settings-changed` up through `CollectionManage`, and `CollectionView` refetches the Collection so the tab follows immediately.

## 3. Read order for the reviewer

| Layer | File |
| --- | --- |
| Schema, SPs, Job/Task seeding | `api/source/service/migrations/0053.js` (single migration; `sql/current` mirrors the DDL and seed rows) |
| Service (queries) | `api/source/service/MetricsSnapshotsService.js` |
| Controller (authz) | `api/source/controllers/MetricsSnapshots.js` |
| API contract | `api/source/specification/stig-manager.yaml` (`getMetricsSnapshotsIndex` / `Collection` / `Stig` / `StigAsset`) |
| Timeline tab | `clientV2/src/features/CollectionTimeline/` |
| Tasks panel | `clientV2/src/features/CollectionManage/components/Configuration/ManageTasks.vue` |
| Tests | `test/api/mocha/integration/metricsSnapshots.test.js`, `serviceJob.metricsSnapshots.test.js`, `job.test.js` (unelevated task list) |
| Admin docs | `docs/admin-guide/metrics-snapshots.rst` |

## 4. Migration and retention

**`0053.js`** creates the three tables, seeds the two Tasks and the `Metrics Snapshots` Job with its ordered `job_task_map` rows, creates `capture_metrics_snapshot()` and `metrics_snapshots_retain()`, and extends `delete_disabled()` to purge snapshots of hard-deleted Collections (the fine-grain tier in 10,000-row batches per Collection, like the procedure's other deletes). It is idempotent against the `sql/current` dump (DROP IF EXISTS + CREATE, `INSERT IGNORE`, `NOT EXISTS` wiring) because the dump's `_migrations` seed ends at 0051. No down-migration.

**Retention** (`metrics_snapshots_retain(daily, weekly, total)`): captures inside the daily horizon are all kept; between the daily and weekly horizons the last capture of each ISO week survives, and so does the last capture of each month (it is the monthly keeper once it ages past the weekly horizon, so a month end that is not also a week end is never lost); between the weekly and total horizons only the last capture of each month; beyond the total horizon captures are removed. The horizons are counted in UTC days, matching `snapshotAt`. The SP clamps out-of-range arguments (ceilings 60/180/366, floor 90 on the total so a bad edit cannot mass-expire). Design points a reviewer should hold onto:

- **Thinning keeps a designated capture per period; it never averages.** Rows are point-in-time states, and CORA is nonlinear; an averaged row describes a posture no one saw.
- **The keeper is defined by the read path.** Weekly/monthly resolution already selects `MAX(snapshotAt)` per `YEARWEEK` / month bucket, so weekly and monthly charts are identical before and after thinning. The rule is "last capture on or before the period end", robust to a missed night.
- **One doomed `snapshotAt` set, applied to all three tables.** Buckets derive from the collection tier; the SP computes the set there and deletes it per `snapshotAt` from the fine grain first and the collection tier last, so an interrupted run recomputes correctly.
- **Steady state is nightly-incremental.** Each run removes the days that newly crossed a threshold, normally one. The tables are not partitioned: under thinning a month holds a single capture by the time it expires, so partition drops would reclaim almost nothing. A heavy run only arises from a seeder-backfilled dev DB or a long-disabled Job.

## 5. Access model

Every snapshot endpoint requires a **Full or higher** Grant (`getCollectionInfoAndCheckPermission(req, Security.ROLES.Full)`, 403 for Restricted); the client hides the Timeline tab below Full. The rollup tiers span every Asset and cannot be ACL-filtered, and filtering history through the caller's *current* grants would chart a cohort that never existed on the charted days. The service carries no grant scoping. If a Restricted surface is ever wanted, the `stigAsset` series is the one endpoint where pair ACLs apply cleanly (a per-pair history widget in the Asset Review view is the natural consumer).

## 6. Timeline client

- **Toolbar:** range presets 7d / 30d / 60d (default) / 90d / 1y / custom (the picker clamps a custom window to 365 days between the picked dates, which is 366 calendar days once the request is extended to the end of the last day; the API cap is 367, leaving a day for a 25-hour day or clock skew; a longer window in the URL is clamped the same way); resolution daily / weekly / monthly; dimension **Collection**, **STIG**, **Asset × STIG**. A preset starts at local midnight N days back, so the window is the same all day and the first day's early-morning capture is inside the window. A range ending today omits `to`, so the live point is appended. The tab follows the route-held Collection Label filter (`useLabelFilterQuery`: label names, the unlabeled sentinel becomes `labelMatch=null`) that `CollectionView` carries across tabs; the Timeline's own URL state shares the query with it.
- **Tab state:** each toolbar filter is one URL query key held by the shared `useQuerySelection` composable (`dimension`, `resolution`, `range`, `from`, `to`, `asset`, `stig`; a key is left out at its default), the same model the other Collection tabs use for their selections. The router's tab memory (`router/lastViews.js`) restores the query when the tab is reopened, without the Label filter keys, so the Label filter is always the current one. `dimension`, `asset` and `stig` are declared `linkable`, which lets the graph icons on the STIGs and Assets tabs set them while the Timeline is mounted but hidden; filters a link leaves out keep the value the tab last showed.
- **Changing Collection:** `CollectionView` keeps the tab mounted when the route moves to another Collection, so nothing may hold the first Collection's id or data. The series and index fetchers take the Collection id as a getter and read it at fetch time; the Asset roster counts as "not loaded" unless it answers the current Collection and Label filter, so a chosen Asset is never judged against a previous roster. The Timeline route sets `meta.reopenAsLeft`, so the breadcrumb's Collection picker (`useAppBreadcrumb.navigateToCollection`) reopens the tab with the query that Collection was last left with (view, range, resolution, chosen Asset), or the defaults on a first visit. The other tabs do not set it and open fresh from the picker.
- **View state:** the views unmount for the loading skeleton on every series reload (range, resolution, Label filter or Asset change), so what the user chose in a view is held by the tab, per Collection and per view (`useViewChoices`, provided by `CollectionTimelineTab`): the charts added with "+ Add a chart", each chart's Count / % mode, and the STIG view's panel selection. It lasts as long as the tab; a page reload returns to the defaults.
- **Charts:** fixed counter charts from `lib/metricCatalog.js` (shared `SERIES_COLORS` palette), a Progress composition funnel (Saved → Submitted → Accepted, Rejected as setback), a CORA chart (lower is better), and "+ Add a chart" ad-hoc metrics. The catalog covers Review status, open Findings by CAT, check results (Pass / Fail / Not Applicable as counts or `% of Assessed`), Checks and inventory. Counter charts with a denominator toggle Count / %; the workflow-progress counters (Assessed, Submitted, Accepted, Rejected, Saved) open in %. Hovering any chart lists every line at the capture nearest the cursor (matched by date, since a STIG assigned partway through the range has a shorter line); a chart with one line per STIG lists them largest first, up to 20. The tooltip is a page element over the chart (`TimelineLineChart`), because the canvas clips a canvas-drawn tooltip and is about 10 rows tall. A click on the chart pins it: pinned, it lists every line with no cap, scrolls, can be selected, and has a Copy button (tab-separated lines); a second click, a click elsewhere, Esc or scrolling the page lets it go. On a percent or toggled chart it gives both figures (`85% (170 of 200)`, or `170 (85% of 200)` in Count mode). In % mode the Asset view's per-STIG charts add an Overall line: the whole Asset, summed across its STIGs. Revision bumps are marked on the line so benchmark churn is distinguishable from assessment work. Legends show each line's latest value, with a `v-tooltip` saying what it is; for a percent figure the tooltip gives the counts behind it (`189 of 864 checks at the latest point shown`).
- **Per-STIG view:** one line per STIG, opening with the largest 12 by Checks selected; a shared search/sort/select-all panel drives every chart. The view state above holds only the boxes the user checked or unchecked (`useGroupSelection`); every other STIG follows the default, which is worked out from the STIGs on hand, so it follows a change of range or Label filter. A STIG with history in the range that is not assigned at the latest point of the series (`keysAtLatestPoint`, the same rule the Asset view hides by) is listed under "No longer assigned" with the date of its last capture. It is unchecked by default, outside the largest-12 default and select-all, and never counted in the totals line; checking it plots its history. Line colors are assigned by position among the visible STIGs (`colorMapFor`), so up to a palette's worth of selected lines are distinct. A graph icon on the dashboard STIGs tab opens the Timeline with that STIG isolated (the `stig` URL key). The key leaves the URL the first time the user changes the panel selection, so a later reload restores that selection instead of isolating the STIG again.
- **Asset × STIG view:** an Asset picker beside the charts. The picker is a standard grid (`AssetPickerPanel`: Asset, Labels and STIGs columns, the shared search box and Filter button via `useGridSearch`, single selection); its roster comes from the metrics summary-by-Asset endpoint the Assets tab also reads (`useAssetRoster`: fetched only while the Asset view is showing, and again only when the Collection or Label filter changes). The tab fills its TabPanel with the toolbar fixed at the top. The STIG and Asset views share `TimelinePaneLayout`: the charts scroll in their own column and the side panel (STIG selection panel, Asset picker) stays whole on the right. The Collection view and the empty states scroll as one column. Under 900px wide the panel stacks above the charts and the whole tab scrolls. Export CSV sits in the toolbar's `actions` slot. The picker lists only Assets in the Label cohort; a chosen Asset that leaves the roster is dropped. The series for the chosen Asset is not Label-filtered (one explicitly picked Asset is its own scope). Plots only the STIGs the Asset carries at the most recent point.
- **CSV export** of the current series, with the leading classification Marking column and timestamps in the shared export format (in the Asset view the chosen Asset is named in the filename and in an Asset column, since the series rows do not carry it).
- **Empty states** distinguish "no snapshots ever" (the Job captures one each time it runs, nightly by default; admins get a link to Service Jobs) from "none in this range". The error banner's Retry reloads both the index and the series.
- Chart dataset builders are `computed()`s; `useSnapshotSeries` has stale-response guards and a debounce.

## 7. Tests

- `metricsSnapshots.test.js`: capture SP (including UTC stamping of the capture and the live point), the opt-out surviving a PATCH and a PUT that omit it, retain SP (thinning across tiers including the month keeper inside the weekly zone, idempotency), `delete_disabled` cleanup, the four endpoints, the Label-cohort filter on the series and the index (membership discovered via the Labels API, live point cross-checked against `metrics/summary`), and the Full+ gate. Backdated rows are seeded through `test/utils/metrics-snapshots-db.js` (`STIGMAN_DB_*` env).
- `serviceJob.metricsSnapshots.test.js`: the capture and retain Tasks end to end through Service Jobs.
- `job.test.js`: the unelevated task list includes both Collection-configurable Tasks.
- clientV2 vitest: Timeline filters, series rows, chart mode, CSV, revision markers, index/series/roster composables (including following a Collection change), the view choices surviving a remount, tab render and URL state; the Collection picker reopening the Timeline as left (`useAppBreadcrumb.test.js`, `router/navigationMatrix.test.js`); `ManageTasks` (switch vs rules per Task, save path, absent-means-on) and `ManageSettings`.
- Run recipe: mock OIDC on :8080, a throwaway API and DB (never the dev DB); `--timeout 180000` because every suite's `before` rebuilds the DB.

## 8. Open items

1. **The default retention horizons are fixed** (30 / 180 / 366; a Collection can set its own) until Tasks can take arguments: the Job is a system Job (`jobId < 100`) and the API only lets system Jobs be modified through event properties, so a different horizon would need a different seeded Task command. A user-created Job carrying another retention Task runs alongside, and the shortest horizons still govern (the SP warns).
2. **Jobs model.** The team is discussing whether user-created Jobs should exist at all, versus enable / disable / schedule on seeded Jobs only. That would also resolve the duplicate-capture and missing-retention cases the SP warnings cover. Deferred; bigger structural discussion.
3. **Storage footprint.** Measured on a populated database, a fine-grain row costs ~700 bytes with indexes (~200 data, ~500 index). The 24 per-pair counters are SMALLINT UNSIGNED (bounded by one revision's rule count; the rollup tiers stay INT). Frozen `collectionName` / `assetName` stay: they record what a thing was called on the capture day, which matters when a renamed or re-imported host produces odd metrics. Nothing has shipped, so further DDL changes are free until release. Remaining candidate: reorder the unique key to `(collectionId, assetId, benchmarkId, snapshotAt)` and drop `ix_mssa_collection_asset_at`, which removes an index; needs an EXPLAIN and timing of the Label-cohort reads on the big-data database first, since that index was measured in.
4. **API surface kept for later consumers.** The `stigAsset` endpoint has no client caller yet; it is the pair-scoped series an Asset Review history widget would read, and the one endpoint where pair ACLs apply cleanly. The index endpoint's per-Asset `benchmarkIds` (~1.4 MB for a 10k-Asset Collection) and the per-Asset roster itself have no client reader (the Asset picker reads the metrics summary); the client uses only the index's coverage fields and sends the endpoint no Label params. The `includeCurrent` parameter (default `true`) is never sent by the client.
5. **Breadcrumb Collection picker.** The team is considering removing the picker, which is why it was never made to reopen tabs as last left. The Timeline is the only tab that opts in (`meta.reopenAsLeft`). If the picker is removed, that flag and the branch reading it in `navigateToCollection` go with it; if it stays, dropping the flag would give every Collection tab the same behaviour.

## 9. Synthetic data seeder

`test/utils/seed-metrics-snapshots.js` backfills synthetic history so a fresh instance has a populated Timeline. **Never run it against production**; the rows are not real measurements. It reads today's live per-(Asset, STIG) metrics as the end of each series, walks backward day by day scaling counters by a sigmoid progress factor (improvement rises toward today, findings decline), adds a per-(Collection, day) wobble that survives rollup, re-aggregates each day into the STIG and Collection tiers (preserving the capture SP's invariant), and optionally inserts revision bumps.

```bash
# ~90 days for all eligible Collections (defaults)
node test/utils/seed-metrics-snapshots.js

# 1 year for specific Collections, wiping existing snapshots first
node test/utils/seed-metrics-snapshots.js --days 365 --collections 21,42 --clear
```

Flags: `--days N` (90), `--collections id,id` (all eligible), `--noise f` (0..1, 0.08; `0` is a clean curve), `--clear`, `--no-rev-bumps`. Connection from `STIGMAN_DB_*`, defaulting to `127.0.0.1:3306`, `stigman`/`stigman`, db `stigman`.

## 10. Demo database archive

`stigman-mysql-timeline-demo-mysql-8.4.10-20261207-1527.tar.zst` is a MySQL 8.4.10 data directory, supplied separately from the repo (1.4 GB, 12.2 GB restored). It holds four Collections with 200 daily captures of seeded snapshot history (2026-05-21 to 2026-12-06), so every Timeline view has data at each range and resolution. The archive predates the renumbering of this feature's migration from `0051` to `0053`; see the step before starting the API below.

sha256: `cef2c1e36851be759528836cf494bfc80bbd409c8d51b985b89421e6ee62d5d8`

| Collection | Assets |
| --- | --- |
| Quahog-Prod-DB (mature: mostly assessed and accepted) | 200 |
| Quahog-DMZ-Web | 200 |
| Miskatonic-Campus-Linux | 1,000 |
| Oldport-Enterprise-Windows | 5,000 |

**Restore.** The files in the archive are owned by uid 999 (the image's `mysql` user), so extract as root and keep the numeric owners. Needs `zstd`.

```bash
mkdir -p ~/volumes/mysql/timeline-demo
zstd -dc stigman-mysql-timeline-demo-mysql-8.4.10-20261207-1527.tar.zst \
  | sudo tar -C ~/volumes/mysql/timeline-demo --numeric-owner -xpf -

docker run -d --name stigman-mysql-timeline-demo -p 3311:3306 \
  -v ~/volumes/mysql/timeline-demo:/var/lib/mysql \
  mysql:8.4.10 --innodb-buffer-pool-size=4G --skip-log-bin
```

Without sudo, extract into a named volume through a container and mount that volume instead (`-v timeline-demo:/var/lib/mysql`):

```bash
docker volume create timeline-demo
zstd -dc stigman-mysql-timeline-demo-mysql-8.4.10-20261207-1527.tar.zst \
  | docker run --rm -i -v timeline-demo:/var/lib/mysql alpine:3.20 \
      tar -C /var/lib/mysql --numeric-owner -xpf -
```

**Before starting the API**, record the renumbered migration. The archive ran this feature's migration as `0051.js`, which is now `0053.js`; `0051.js` is now an index change on `review`. Without this step the API runs `0053`, which drops and recreates the snapshot tables, and the seeded history is lost. Apply the index change, then record `0053.js` as already run:

```bash
docker exec stigman-mysql-timeline-demo mysql -h127.0.0.1 -ustigman -pstigman stigman -e "
  ALTER TABLE review DROP INDEX idx_asset_vcd,
    ADD INDEX idx_asset_vcd (assetId, version, checkDigest, resultId, statusId);
  INSERT INTO _migrations (name) VALUES ('0053.js');"
```

Run it once. Any other database that ran this branch while the migration was `0052.js` needs its record renamed before the API starts. Otherwise the API runs `0053`, which drops and recreates the snapshot tables, and it skips the unrelated migration that takes the number `0052`:

```bash
mysql ... -e "UPDATE _migrations SET name = '0053.js' WHERE name = '0052.js';"
```

The stored procedures stay as they were; to pick up later changes to them, run their `DROP PROCEDURE` and `CREATE PROCEDURE` statements from `0053.js` by hand.

Then start the API with `STIGMAN_DB_PORT=3311`.

- **Credentials come from the archive.** Connect as `stigman` / `stigman`, schema `stigman`. The image skips initialization when the data directory exists, so `MYSQL_USER`, `MYSQL_PASSWORD` and `MYSQL_ROOT_PASSWORD` on the new container are ignored.
- **Image.** `mysql:8.4.10`, or a later 8.4 release. The buffer pool size is a server flag, not part of the data; set it to what the host can spare.
- **Application users** in the data: `stigmanadmin`, `admin` and `user01` to `user10`, for use with the dev OIDC mock.
- **The Metrics Snapshots Job is enabled** (03:00 UTC). Its first run adds a capture and then thins the seeded history to the retention horizons, leaving about 57 of the 200 captures (every day for 30 days, weekly to 180, monthly beyond). Disable the Job in Service Jobs first to keep every daily point; leave it on to watch retention work.

# Metrics Snapshots — performance analysis at scale

Analysis of the 2026-08-06 stress test (`scratch/stig-manager-appinfo_2026-08-06T2208Z-BIG-DATA-w-time-series.json`): 12 Collections including two at 10,000 Assets × 12 STIGs, seeded with 365 days of daily snapshot history.

## Test corpus

- `metrics_snapshot_stig_asset`: **~57.7M rows** (158k (Asset, STIG) pairs captured per day × 365), roughly 9 GB with indexes.
- `metrics_snapshot_collection`: 3,645 rows.
- Review tables alongside: `review` ≈ 9.5 GB, `review_history` ≈ 11.6 GB.
- MySQL: 8 GB InnoDB buffer pool (7,095 of 524k pages free — saturated), 32-core host.

## Observed endpoint latency

| Endpoint | Max | Read path |
|---|---|---|
| `getMetricsSnapshotsStig` | **215 s** | re-aggregates fine grain: ~22M rows scanned/grouped to return 12 STIGs × 365 points |
| `getMetricsSnapshotsIndex` | **132 s** | asset-picker query does `GROUP BY assetId` over the Collection's entire history |
| `getMetricsSnapshotsLabels` (endpoint since removed) | 27 s | same fine-grain re-aggregation plus label joins |
| `getMetricsSnapshotsCollection` | 4.3 s | pre-rolled table; history size is irrelevant |

The contrast is the whole story: **cost tracks rows scanned, not rows returned**. The pre-rolled Collection tier already demonstrates the fix.

Two aggravators to rule out before trusting absolute numbers:

1. **Stale optimizer statistics.** `information_schema` reported `tableRows: 0` for both snapshot tables (recreated same day, never analyzed). Run `ANALYZE TABLE metrics_snapshot_collection, metrics_snapshot_stig_asset` after any bulk seed and re-measure; some pathology may be plan choice, not raw work.
2. **Buffer pool saturation.** ~20 GB of hot data vs an 8 GB pool; every fine-grain scan evicts the review working set (and vice versa).

## Measured results (fixes 1–3 implemented 2026-08-08)

Re-measured by direct SQL against the same corpus reseeded to 365 days (60M
fine-grain rows, 52,560 per-STIG rollup rows), `ANALYZE TABLE` run before both
sides so stale statistics are out of the comparison. Collection 12
(10,000 Assets × 12 STIGs, ~22M fine-grain rows in range):

| Read path | Before | After | Change |
|---|---|---|---|
| Per-STIG series, daily, unrestricted (4,380 points) | 189.7 s | < 0.01 s | ~20,000× |
| `getIndex` (meta + STIG picker + 10,000-Asset picker) | 60.2 s | ~0.25 s | ~240× |
| Per-STIG series, weekly, unrestricted | 73.2 s | < 0.01 s | — |
| Fine-grain weekly (Restricted-class path, fix 3 only) | 73.2 s | 7.1 s | ~10× |

The capture SP now writes all three tiers in one transaction; a live run against
the 12-collection corpus produced exact tier parity (per-STIG rollup sums equal
the fine-grain re-aggregation row-for-row, `assetCount` and frozen `assigned*`
included). The remaining multi-second path is the Restricted/label fine-grain
re-aggregation, which is what resolution guardrails (fix 4, not yet built) would
protect.

### Labels: still unfixed, and worse than the appinfo number suggested

The label series cannot use any pre-rolled tier because membership is applied
retroactively from the current `collection_label_asset_map` at read time. On
collection 12 (10,000 Assets, 15 Labels, ~3.8 Labels per labeled Asset — the
join fans the 22M-row scan out to ~75M rows before grouping):

| Label query shape | Daily, 1 yr | Weekly, 1 yr |
|---|---|---|
| Current shape (fine grain × label fan-out) | **697 s** | 57 s |
| Two-phase (collapse to per-Asset-day sums, then label fan-out) | 384 s | **8.4 s** |

The appinfo baseline (27 s) was measured against a smaller labeled Collection;
at 10k-Asset scale the retroactive daily path is minutes. The two-phase rewrite
is a pure SQL change and wins ~7× at weekly, but daily-over-a-year retroactive
label aggregation has an arithmetic floor of millions of scanned rows — no
read-time shape reaches interactive latency.

**Decision (2026-08-09, reversed 2026-10-07): no per-Label tier.** A pre-rolled
`metrics_snapshot_label` tier (one row per Label per capture, membership frozen
at capture) was built and measured at **0.02 s** for 15 labels and **0.05 s**
for 150 labels daily-over-a-year, the same latency class as the STIG tier. It
was removed before release: a frozen-membership line answers "how did this
Label do as it was constituted on each day", while the question the Timeline
asks is "how did the Assets carrying this Label today do", which is the cohort
filter below. The tier lives on the `new-client-time-series` branch history if
a frozen view is ever wanted again. Labels in the Timeline are therefore
served only by the cohort filter, so its cost profile is the one that matters.

**Label-cohort filter (2026-09-20): implemented on the collection and stig
series.** The `labelId`/`labelName`/`labelMatch` trio shared with the
findings, reviews and live metrics endpoints resolves TODAY'S membership to an
assetId set via `dbUtils.sqlLabelAssetIds` (a semi-join, so a multi-Label
Asset counts once) and re-aggregates the fine grain restricted to that set.
This is the retroactive "current cohort" line as a single filtered aggregate,
not the per-Label fan-out measured above: no join multiplies rows, and a
cohort is a subset by definition. Migration `0051` includes
`ix_mssa_collection_asset_at (collectionId, assetId, snapshotAt)` so the
optimizer loops the materialized asset set and range-scans dates per Asset
instead of walking the whole collectionId prefix. Without a label filter both
endpoints still read their rollup tiers.

Measured 2026-09-20 through the service code path on collection 12 (10,000
Assets, 15 Labels of ~2,300 Assets each, 987 unlabeled, 194 captures over
Feb-Aug, 30.8M fine-grain rows, `ANALYZE TABLE` before the after pass; two
runs each, warm figure shown):

| Cohort read, 194 captures | No index | `ix_mssa_collection_asset_at` | + materialized cohort |
|---|---|---|---|
| Collection, 1 Label (2,369 Assets), daily | 94 s | 18 s | 15 s |
| Collection, 1 Label, weekly | 7 s | 8 s | 11 s (2.4 s with the period dates as a literal IN list) |
| Collection, unlabeled (987), daily | 38 s | 6 s | — |
| Collection, all 15 Labels (~9k), daily | 119 s | **168 s** | 64 s |
| STIG series, 1 Label, daily | 34 s | 18 s | — |
| Live point, 1 Label | 0.4 s | 0.4 s | — |

Three findings shape the next steps:

1. **Throughput is ~300k fine-grain rows/s** once the index drives the read
   (5.5M rows in 15-18 s; 2.3M in 6 s). Rows = cohort Assets × STIGs per
   Asset × captures, so daily over a year for a 2k-Asset cohort is ~8M rows
   and cannot be interactive; weekly/monthly can be.
2. **The `IN (subquery)` semi-join fans out on multi-Label selections.** The
   optimizer runs it as a weedout loop over (Label, Asset) pairs and dedupes
   afterwards, so the all-15-Labels cohort got *slower* with the index (each
   Asset visited ~3.8 times). Joining a materialized `SELECT DISTINCT assetId`
   derived table instead visits each Asset once: 168 s → 64 s, and 18 s → 15 s
   for one Label. Done: `dbUtils.sqlLabelAssetIdsSelect` returns the bare
   cohort select; the series builder joins it as a derived table and the
   findings/review endpoints keep the IN form (`sqlLabelAssetIds` composes it).

   **The per-row `revision` join cost as much as reading the rows.** The
   fine-grain rows carried `ruleCount` but not the assigned-by-severity CORA
   denominators, so every cohort read joined `revision` per row: a B-tree
   probe per fine-grain row, about 2 µs each, 6 s of a 13 s daily 1-Label read
   (14 distinct revisions; a nested-loop join does not memoize keys). Measured
   on the 200-capture copy, warm, same query: with the join 13.4 s, hash join
   forced 8.4 s, no join 6.5 s, no join plus the derived cohort 3.7 s. Done:
   `assignedHigh/Medium/LowCount` are now frozen on the fine-grain rows at
   capture like the other tiers (12 bytes per row), the rollup INSERTs sum
   them, and no snapshot read joins `revision`. End to end through the API on
   that copy, 3 Labels: collection weekly 20.3 s → 3.0 s, monthly 6.3 s →
   1.1 s, daily 63 s (cold) → 20 s; stig weekly 7.8 s → 3.4 s, daily 113 s
   (cold) → 23-35 s. Daily remains cohort × STIGs × captures index lookups
   (2.7 M rows per Label here) and is the case retention and resolution
   guardrails address.
3. **Weekly/monthly cohort reads were steered by `ix_mssa_collection_at`.**
   With a `(collectionId, snapshotAt)` index present the optimizer drives the
   bucket-date `IN (subquery)` through it, scans every fine-grain row of each
   bucket date and filters each through the Label map (three lookups per
   row), so weekly cost about the same as daily minus grouping (the 8 s
   above). With that index absent it hash-joins the bucket dates with the
   cohort and takes point lookups on `ix_mssa_collection_asset_at`
   `(collectionId, assetId, snapshotAt = lastAt)`. `EXPLAIN ANALYZE` on the
   same Collection with 3 captures: 416 ms → 42 ms. The index was removed
   from `0051` (nothing else used it, and `(collectionId, benchmarkId,
   snapshotAt)` went with it: the benchmarkId-scoped cohort read already
   uses the unique key). The stigAsset and assetId-scoped stig reads bucket
   on their own pair/Asset columns and were never affected.

   At scale the index drop alone was not enough: with 200 captures the
   optimizer drove the `IN (subquery)` through the bare `snapshotAt` index
   instead, reading every Collection's rows at each bucket date (96k rows x
   29 buckets), so weekly cost 10-12 s whatever the cohort size. An
   `IN (subquery)` is never a range condition. `snapshotAtPredicate` now
   resolves the bucket dates with its own query on the collection tier and
   binds them as a literal `IN (?)` list, which lets the cohort-first point
   lookups happen (Collection 12, 200 captures, warm): weekly 1 Label
   11.8 s -> 2.2 s, 3 Labels 10.6 s -> 5.7 s, monthly 3 Labels 2.9 s ->
   1.8 s; end to end through the API, weekly 3 Labels 20.3 s -> 7.0 s.
   Daily is unaffected (a BETWEEN range already drives the index).

Fix 2 and fix 3 should land before the guardrail budget is calibrated, since
they change its constants.

Related decisions from the same discussion:

- The Collection Label filter (route-held, `useLabelFilterQuery`; honored by
  the STIGs/Assets/Labels/Findings tabs) is passed to the Timeline's
  Collection and STIG views through the cohort filter above; the Timeline has
  no Label view of its own (see the decision above).
- The two-phase per-Label retroactive rewrite (collapse to per-Asset-day sums,
  then fan out) stays unbuilt: the cohort filter serves the filtered aggregate.
  A per-Label comparison (one line per selected Label) would be N scoped cohort
  reads, not a fan-out, and is only viable with a selection cap.

## Read-path fixes, in payoff order

### 1. Pre-rolled per-STIG tier (`metrics_snapshot_stig`) — DONE

One row per (Collection, benchmarkId, revisionStr, snapshotAt) — 12 rows/day here instead of 60,000. One more `INSERT..SELECT` in `capture_metrics_snapshot()`, aggregating the fine-grain rows it just wrote (same pattern as the Collection rollup, including the revision join for frozen `assigned*` denominators). Storage is negligible (stigCount rows per capture). The per-STIG series — the worst endpoint and the most-viewed drilldown — becomes an `msc`-style indexed range scan: 215 s → sub-second.

Callers that a pre-rolled tier cannot serve keep the fine-grain path (see "Why this tier was deferred" below):

- Restricted-grant callers (rollup spans all Assets; re-aggregate ACL-filtered fine grain — the Collection tier already works exactly this way).
- The `assetId`-scoped variant (Asset view charts one line per STIG for one Asset — already a cheap indexed read).

### 2. Source `getIndex` from live tables + the Collection rollup — DONE

The pickers describe the present roster — the Assets in the Collection now and the STIGs assigned now — so they should read the live tables (`enabled_asset` + `stig_asset_map`, ACL-scoped via saId for Restricted callers), and the date-coverage meta should come from `metrics_snapshot_collection` for all callers. No `getIndex` query touches the fine grain at all: 132 s → milliseconds at any scale, with zero capture staleness in the STIG chips.

Semantics: departed Assets leave the picker (their history still contributes to every aggregate chart). This is consistent rather than lossy — Restricted ACL scoping already intersects snapshots with the live `stig_asset_map`, so Restricted callers could never see departed Assets anyway; the old per-Asset-latest query preserved them only for Full/Manage/Owner, and possibly for callers with no remaining grant on them. An Asset added since the last capture appears immediately and charts its live current-state point.

### 3. Derive weekly/monthly buckets from the Collection table — DONE

`snapshotAtPredicate`'s bucket subquery currently `GROUP BY`s the period expression over the **fine-grain** table — a second full scan before the outer query starts. Since `snapshotAt` values are shared across tiers, derive the period-representative list from `metrics_snapshot_collection` (365 rows) instead. Exception: the `stigAsset` pair-scoped bucket is already narrowed by `(collectionId, benchmarkId, snapshotAt)` and is fine.

Side effect worth having: weekly/monthly resolution then genuinely reduces fine-grain scan cost (`snapshotAt IN (52 values)` against the index), which it currently does not.

### 4. Resolution guardrails (server-side), not hard feature limits

Enforce a scan budget rather than banning granularities: allow `resolution=daily` when `days × pairCount` is under a threshold, or when a `benchmarkId`/`assetId` filter narrows the scan; otherwise auto-degrade to weekly and indicate that in the response. After fixes 1–3, per-pair daily-over-a-year is ~365 indexed rows, so guardrails only need to protect the remaining fine-grain aggregating path (unfiltered Asset views). (Update 2026-09-09: the Restricted fine-grain fallbacks no longer exist — snapshot endpoints now require Full+; the label tier removed the retroactive default path.)

### 5. Client: stop overfetching

When the Timeline STIG view has a filter applied, pass `benchmarkId` to the endpoint instead of fetching all STIG series and filtering in the view.

## Storage alternatives (beyond the current full-cross-section snapshots)

- **Rollup thinning (IMPLEMENTED 2026-09-09):** `metrics_snapshots_retain(daily, weekly, total)` in `0051.js` — removes captures past the total horizon, then keeps only the last capture per ISO week (daily→weekly zone) and per month (weekly→total zone), same `snapshotAt` set across all three tables, deleted one capture at a time via the `snapshotAt` indexes (the tables are not partitioned: under thinning a month holds a single capture by the time it expires, so partition drops would reclaim almost nothing). Exposed as one fixed Task (`RetainMetricsSnapshots`, 60/180/366, seeded onto the `Metrics Snapshots` Job after Capture) since Task commands cannot take runtime arguments and a system Job accepts no task changes. SP clamps ranges and warns when more than one retention Task is mapped (shortest horizons govern). Steady state: ~83 retained cross-sections; readers unchanged — period-representative rows are exactly what weekly/monthly resolution already selects. Verified on a scratch schema: keeper selection, cross-tier set equality, idempotency, clamping.
- **Change-only capture (hold in reserve):** write a fine-grain row only when a pair's counters differ from its previous row; reconstruct with last-observation-carried-forward at read time. Plausibly a 90–95% row reduction in steady state, but it breaks the "each snapshotAt is a complete cross-section" invariant the current SQL leans on, and complicates every fine-grain reader. With pre-rolled Collection + STIG tiers, the only remaining fine-grain readers are pair-scoped, so this only becomes worth the complexity if thinning + tiers prove insufficient.
- **Row diet (IMPLEMENTED 2026-10-30):** the 24 per-pair counter columns on the fine grain are `SMALLINT UNSIGNED` (bounded by one revision's rule count); ~48 bytes saved per ~250-byte row. The rollup tiers sum across Assets and stay `INT`. The denormalized `collectionName`/`assetName` stay — frozen history surviving renames/re-imports is a feature.
- **Page compression** (`COMPRESSION='zlib'`) on the append-only tables shrinks disk, but the buffer pool holds uncompressed pages, so it does not relieve memory pressure much.
- **Columnar sidecar (ClickHouse et al.):** would trivially absorb this workload but breaks the single-MySQL deployment posture. Not recommended.

## Why the per-STIG tier was deferred originally

The 2026-05 design spec explicitly listed a pre-rolled per-STIG table as a **v1 non-goal** ("rolled up on the fly from the Asset×STIG table"), with the two-tier shape chosen so "query cost scales with the chosen dimension." The implied reasons, which were sound at design time:

1. **Derivability** — the per-STIG series is a pure aggregation of the fine grain; a third table stores no new information.
2. **The fine-grain path is needed anyway** — Restricted-grant scoping and the `assetId`-scoped per-STIG variant must aggregate ACL-filtered/pair-filtered fine-grain rows regardless, so the rollup only accelerates the unrestricted, unfiltered case.
3. **Capture-time simplicity** — v1 kept the SP to two INSERTs, and the design explicitly anticipated adding tiers later as additive migrations ("future datasets can be added without breaking changes").
4. **Shifting-denominator semantics** — Asset membership churns (STIG assignments added/removed, Assets moved, added, deleted), so each pre-summed per-STIG point aggregates a potentially different Asset set. Raw snapshots keep "what contributed" inspectable.

On point 4, note that read-time aggregation reports the same shifting-denominator sums — a capture-time rollup of the fine-grain rows is identical by construction (same invariant the Collection tier documents). The concern therefore constrains *how* the tier is added rather than whether:

- **Retention parity**: fine-grain retention must be ≥ rollup retention, so every rollup point keeps its audit trail (decompose any point by drilling into the fine grain). Thinning must select the same representative snapshots on both tiers.
- **Surface the denominator**: rollup rows store `assetCount`; the UI should mark membership changes (a sibling of the revision-change markers: annotate when a point's `assetCount` differs from the previous point) instead of leaving churn baked silently into the line.

None of the four reasons argue the tier cannot work — they argue it was not yet needed and must not become the only record. The stress test shows the unrestricted, unfiltered case is precisely the hot path (the default chart for every viewer), and at 10k-Asset scale it is 50× slower than acceptable. The deferral has expired.

## Scale statement (for docs/positioning)

After fixes 1–3, interactive chart endpoints scale with **points returned**, not history size. What still scales with `assets × stigs × days`:

- Capture itself (INSERT..SELECT of ~pairCount rows per run — 158k/night here, fine).
- Restricted-grant series fallback and label series.
- Storage: ~150 bytes × pairs × days (a 10k-Asset/12-STIG Collection ≈ 3.3 GB of fine grain per year before thinning).

Defensible support statement: Collections to ~10k Assets with a year of daily history are supported; beyond that, enable rollup thinning and size the InnoDB buffer pool to cover the review working set plus the most-queried snapshot months.

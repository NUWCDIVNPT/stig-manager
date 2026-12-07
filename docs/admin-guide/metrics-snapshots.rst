Metrics Snapshots (Timeline tab)
================================

STIG Manager can periodically record snapshots of each Collection's metrics so
users can chart how their posture has changed over time. Snapshots are read in
the **Timeline** tab on each Collection view, which is available to users with
a Full or higher Grant on the Collection (Restricted users have no snapshot
access, because snapshots always aggregate the whole Collection).

This page is for administrators who want to adjust the capture schedule,
control which Collections are included, and manage retention.

Capturing snapshots
-------------------

The capture pipeline is wired into the existing Service Jobs feature. The
platform pre-seeds one **Metrics Snapshots** Job that runs two tasks in order,
so a single schedule both records snapshots and bounds their storage:

- **CaptureMetricsSnapshot** — runs the ``capture_metrics_snapshot()`` stored
  procedure, which records one row per Collection, one row per (Collection,
  STIG), and one row per (Asset, STIG) pair for every Collection that has
  snapshots enabled.
- **RetainMetricsSnapshots** — runs the ``metrics_snapshots_retain()`` stored
  procedure with fixed horizons: every capture is kept for 60 days, one per
  week for 180 days, and one per month for 366 days. Task commands take no
  arguments, so the horizons are fixed in the seeded task.

The Job is seeded with an enabled recurring event that runs every day at
03:00 (database server time), so capture begins the first night after the
upgrade with no further setup. To change the time, pause capture, or run it
on demand:

1. Sign in as a user with operation (``stig-manager:op``) scope.
2. Open the **Service Jobs** view from the Admin tools menu.
3. Edit **Metrics Snapshots** and adjust or disable its event, or run the Job
   immediately.

A run of the Metrics Snapshots Job typically completes in seconds and records
its progress in the Job run output. Each capture shares a single ``snapshotAt``
timestamp across all snapshot tables.

The capture task checks the Job configuration on every run and logs a warning
to the Job run output when **CaptureMetricsSnapshot** is assigned to more than
one Job (each scheduled Job then records its own captures) or when no
retention task is assigned to any Job (snapshot storage then grows without
bound). Keep the seeded layout: one Job, capture first, then retention.

Retention
---------

Retention degrades snapshot granularity with age rather than truncating
history. For 60 days every capture is kept; from 60 to 180 days the last
capture of each week is kept, and so is the last capture of each month (it is
the monthly keeper once it ages further); from 180 to 366 days only the last
capture of each month is kept; beyond 366 days captures are removed entirely.
Because the Timeline's weekly and monthly resolutions already plot the last
capture of each period, thinning does not change those charts.

Retention runs after every capture as the second task of the **Metrics
Snapshots** Job, so a nightly schedule thins at most one day of captures per
run. The horizons are not configurable: the system Job accepts no task
changes through the API, and a task command cannot carry arguments. Assign
exactly one retention task: when more than one is assigned to Jobs, the
shortest horizons govern the overlapping data, and each run logs a warning to
the Job run output.

Excluding a Collection
----------------------

Capture is opt-out: every enabled Collection is captured unless
explicitly excluded. A user with a Manage or Owner Grant can exclude a
Collection from the Collection Manage view: **Configuration -> Actions ->
Tasks**, choose the **CaptureMetricsSnapshot** task (its schedule is shown
there), then turn off **Capture metrics snapshots for this Collection**.
The Timeline tab is hidden for an excluded Collection.

The same setting is available to API consumers as the boolean
``metricsSnapshotsEnabled`` key of the Collection ``settings`` object (absent
means enabled). The next capture run will skip an excluded Collection;
re-include it by turning the setting back on.

Storage sizing
--------------

Per nightly snapshot, a Collection of ~1,000 Assets × 20 STIGs produces:

- 1 row in ``metrics_snapshot_collection``
- ~20 rows in ``metrics_snapshot_stig``
- ~20,000 rows in ``metrics_snapshot_stig_asset`` (~700 bytes each including
  indexes, so ~14 MB per capture)

The fine-grain table dominates. Measured on a populated database, each of its
rows costs about 200 bytes of data (the 24 per-pair counters are 2-byte
integers) and about 500 bytes across its three indexes (the unique pair key
carries the ``benchmarkId`` string); the rollup tiers are negligible beside
it.

Retention bounds the total: a Collection carries at most ~83 retained
captures (60 daily, then ~17 weekly and ~6 monthly keepers), so the example
Collection's ``metrics_snapshot_stig_asset`` share stabilizes around 1.2 GB
and a deployment of 50 such Collections around 58 GB. The seeded Job runs
retention after every capture; if the retention task is removed from it,
snapshot storage grows without bound.

Deleting Collections
--------------------

When the ``Cleanup Database`` Job runs and wipes a previously-disabled
Collection, all of that Collection's snapshot rows are removed alongside its
Asset, Review, and history data. No additional admin action is required.

Developer notes
---------------

The repository includes ``test/utils/seed-metrics-snapshots.js``, a
**development-only** script that backfills synthetic nightly snapshots so a
fresh dev or demo instance has a populated Timeline tab. Where the STIG
Library holds an older revision of a captured STIG, the script also
synthesizes a mid-history revision update with a brief posture regression
(disable with ``--no-rev-bumps``). It must never be run against production
data.

.. code-block:: bash

   # Default: ~90 days for all eligible Collections
   node test/utils/seed-metrics-snapshots.js

   # Specific Collections, 1 year history, wipe existing snapshots first
   node test/utils/seed-metrics-snapshots.js \
     --days 365 --collections 21,42 --clear

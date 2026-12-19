Metrics Snapshots (Timeline tab)
================================

STIG Manager can periodically record snapshots of each Collection's metrics so
users can chart how their posture has changed over time. Snapshots are read in
the **Timeline** tab on each Collection view, which is available to users with
a Full or higher Grant on the Collection (Restricted users have no snapshot
access, because snapshots always aggregate the whole Collection).

This page is for administrators who want to adjust the capture schedule,
control which Collections are included, and manage retention.

.. _metrics-snapshots-default-on:

Enabled by default on install and upgrade
-----------------------------------------

.. important::
   Installing or upgrading to a release with this feature turns snapshot
   capture on for every enabled Collection, with no action by an
   administrator. Review this section before upgrading if you need to control
   when capture starts or how much storage it uses.

The database migration that adds this feature also:

- creates the **Metrics Snapshots** Job and schedules it to run every day at
  03:00, database server time. The first run is at 03:00 on the day after the
  migration runs.
- includes every enabled Collection. Capture is opt-out: a Collection is
  captured unless its ``metricsSnapshotsEnabled`` setting is turned off, and
  existing Collections do not have the setting, so they are all included.
- renames any existing Job already called **Metrics Snapshots**, by adding its
  Job ID to the name. Its tasks and schedule are unchanged.

Each run records a snapshot of every included Collection and then applies
retention, so snapshot storage grows for about a year and then levels off.
See `Storage sizing`_ to estimate the size for your deployment.

If you do not want capture to start on its own, do one of the following before
03:00 on the day after the upgrade:

- **Turn capture off for the whole deployment.** In **Service Jobs**, edit
  **Metrics Snapshots** and disable its event. This also stops retention,
  because both tasks run in the same Job. Snapshots already recorded stay in
  the database. Enable the event again to resume.
- **Exclude particular Collections.** Turn off the Collection's
  **Capture metrics snapshots for this Collection** setting, as described in
  `Excluding a Collection`_. Other Collections are still captured.

The schedule is also created on a new installation, so a new deployment starts
recording snapshots the night after it is installed.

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
  procedure with default horizons: every capture is kept for 30 days, one per
  week for 180 days, and one per month for 366 days. A Collection can set its
  own horizons, as described in `Retention for one Collection`_.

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
history. By default, for 30 days every capture is kept; from 30 to 180 days the last
capture of each week is kept, and so is the last capture of each month (it is
the monthly keeper once it ages further); from 180 to 366 days only the last
capture of each month is kept; beyond 366 days captures are removed entirely.
The weekly and monthly keepers are chosen separately for each Collection, from
that Collection's own captures. Because the Timeline's weekly and monthly
resolutions already plot each Collection's last capture of each period,
thinning does not change those charts, even for a Collection that stopped
being captured partway through a week or month.

Retention runs after every capture as the second task of the **Metrics
Snapshots** Job, so a nightly schedule thins at most one day of captures per
run. The default horizons are not configurable: the system Job accepts no task
changes through the API, and a task command cannot carry arguments. Assign
exactly one retention task: when more than one is assigned to Jobs, the
shortest horizons govern the overlapping data, and each run logs a warning to
the Job run output.

Retention for one Collection
----------------------------

A user with a Manage or Owner Grant can replace the default horizons for a
Collection. In the Collection Manage view, open **Configuration -> Actions ->
Tasks**, choose the **CaptureMetricsSnapshot / RetainMetricsSnapshots**
entry, and choose one of these retention settings under **Retention**, then
**Save retention**:

.. list-table::
   :header-rows: 1

   * - Daily (every capture)
     - Weekly (last capture of each week)
     - Monthly (last capture of each month)
   * - 30 days
     - 60 days
     - 180 days
   * - 30 days
     - 90 days
     - 180 days
   * - 30 days (default)
     - 180 days (default)
     - 366 days (default)
   * - 60 days
     - 180 days
     - 366 days

Each number is the age up to which those captures are kept.

.. warning::
   Shortening retention permanently deletes the snapshots that fall outside it
   the next time the **Metrics Snapshots** Job runs. Increasing retention later
   does not bring them back.

The same setting is available to API consumers as the
``metricsSnapshotsRetention`` object of the Collection ``settings`` (keys
``dailyDays``, ``weeklyDays`` and ``totalDays``; absent means the defaults). An
update to the settings that omits it keeps the stored value. Retention still
applies to a Collection that is excluded from capture.

The API is not limited to the settings above. It accepts any ages within these
ranges, as long as ``dailyDays`` <= ``weeklyDays`` <= ``totalDays``:
``dailyDays`` 1 to 60, ``weeklyDays`` 1 to 180, and ``totalDays`` 90 to 366. The
Collection Manage view shows such a value as **Custom** until one of the
settings above is chosen.

Excluding a Collection
----------------------

Capture is opt-out: every enabled Collection is captured unless
explicitly excluded. A user with a Manage or Owner Grant can exclude a
Collection from the Collection Manage view: **Configuration -> Actions ->
Tasks**, choose the **CaptureMetricsSnapshot / RetainMetricsSnapshots** entry (its schedule is shown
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

Retention bounds the total: with the default horizons a Collection carries at most ~57 retained
captures (30 daily, then ~21 weekly and ~6 monthly keepers), so the example
Collection's ``metrics_snapshot_stig_asset`` share stabilizes around 0.8 GB
and a deployment of 50 such Collections around 40 GB. A Collection set to the
longest allowed retention keeps ~83 captures, about 1.5 times as much. The seeded Job runs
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

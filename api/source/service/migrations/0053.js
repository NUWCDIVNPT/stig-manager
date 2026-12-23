const MigrationHandler = require('./lib/MigrationHandler')

// The counter tail shared by the two rollup INSERTs of capture_metrics_snapshot
// (per-STIG and per-Collection): the same columns, summed from the fine-grain
// rows of the capture just written. The assigned-by-severity CORA denominators
// are frozen on the fine-grain rows from the revision in effect, so every tier
// is read without a revision join and history survives later STIG library
// deletions.
const ROLLUP_COLUMNS = `ruleCount, assessedCount,
      pass, fail, notapplicable, notchecked, notselected,
      informational, error, unknown, fixed,
      saved, submitted, accepted, rejected,
      highCount, mediumCount, lowCount,
      assessedHighCount, assessedMediumCount, assessedLowCount,
      assignedHighCount, assignedMediumCount, assignedLowCount,
      minTs, maxTs, maxTouchTs`

const ROLLUP_SUMS = `SUM(mssa.ruleCount), SUM(mssa.assessedCount),
      SUM(mssa.pass), SUM(mssa.fail), SUM(mssa.notapplicable),
      SUM(mssa.notchecked), SUM(mssa.notselected),
      SUM(mssa.informational), SUM(mssa.error),
      SUM(mssa.unknown), SUM(mssa.fixed),
      SUM(mssa.saved), SUM(mssa.submitted),
      SUM(mssa.accepted), SUM(mssa.rejected),
      SUM(mssa.highCount), SUM(mssa.mediumCount), SUM(mssa.lowCount),
      SUM(mssa.assessedHighCount), SUM(mssa.assessedMediumCount),
      SUM(mssa.assessedLowCount),
      SUM(mssa.assignedHighCount), SUM(mssa.assignedMediumCount),
      SUM(mssa.assignedLowCount),
      MIN(mssa.minTs), MAX(mssa.maxTs), MAX(mssa.maxTouchTs)`

const ROLLUP_FROM = `FROM metrics_snapshot_stig_asset mssa
  WHERE mssa.snapshotAt = v_snapshotAt`

const upMigration = [
  `DROP TABLE IF EXISTS metrics_snapshot_collection`,

  `CREATE TABLE metrics_snapshot_collection (
  snapshotId           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  snapshotAt           DATETIME NOT NULL,
  collectionId         INT NOT NULL,
  collectionName       VARCHAR(45) NOT NULL,
  assetCount           INT NOT NULL,
  stigCount            INT NOT NULL,
  checklistCount       INT NOT NULL,
  ruleCount            INT NOT NULL,
  assessedCount        INT NOT NULL,
  pass                 INT NOT NULL,
  fail                 INT NOT NULL,
  notapplicable        INT NOT NULL,
  notchecked           INT NOT NULL,
  notselected          INT NOT NULL,
  informational        INT NOT NULL,
  error                INT NOT NULL,
  unknown              INT NOT NULL,
  fixed                INT NOT NULL,
  saved                INT NOT NULL,
  submitted            INT NOT NULL,
  accepted             INT NOT NULL,
  rejected             INT NOT NULL,
  highCount            INT NOT NULL,
  mediumCount          INT NOT NULL,
  lowCount             INT NOT NULL,
  assessedHighCount    INT NOT NULL,
  assessedMediumCount  INT NOT NULL,
  assessedLowCount     INT NOT NULL,
  assignedHighCount    INT NOT NULL,
  assignedMediumCount  INT NOT NULL,
  assignedLowCount     INT NOT NULL,
  minTs                DATETIME NULL,
  maxTs                DATETIME NULL,
  maxTouchTs           DATETIME NULL,
  PRIMARY KEY (snapshotId),
  UNIQUE KEY uq_msc_collection_at (collectionId, snapshotAt),
  KEY ix_msc_snapshotAt (snapshotAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,

  `DROP TABLE IF EXISTS metrics_snapshot_stig`,

  `CREATE TABLE metrics_snapshot_stig (
  snapshotId           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  snapshotAt           DATETIME NOT NULL,
  collectionId         INT NOT NULL,
  collectionName       VARCHAR(45) NOT NULL,
  benchmarkId          VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs NOT NULL,
  revisionStr          VARCHAR(45) NOT NULL,
  assetCount           INT NOT NULL,
  ruleCount            INT NOT NULL,
  assessedCount        INT NOT NULL,
  pass                 INT NOT NULL,
  fail                 INT NOT NULL,
  notapplicable        INT NOT NULL,
  notchecked           INT NOT NULL,
  notselected          INT NOT NULL,
  informational        INT NOT NULL,
  error                INT NOT NULL,
  unknown              INT NOT NULL,
  fixed                INT NOT NULL,
  saved                INT NOT NULL,
  submitted            INT NOT NULL,
  accepted             INT NOT NULL,
  rejected             INT NOT NULL,
  highCount            INT NOT NULL,
  mediumCount          INT NOT NULL,
  lowCount             INT NOT NULL,
  assessedHighCount    INT NOT NULL,
  assessedMediumCount  INT NOT NULL,
  assessedLowCount     INT NOT NULL,
  assignedHighCount    INT NOT NULL,
  assignedMediumCount  INT NOT NULL,
  assignedLowCount     INT NOT NULL,
  minTs                DATETIME NULL,
  maxTs                DATETIME NULL,
  maxTouchTs           DATETIME NULL,
  PRIMARY KEY (snapshotId),
  UNIQUE KEY uq_mss_csb_at (collectionId, benchmarkId, snapshotAt),
  KEY ix_mss_collection_at (collectionId, snapshotAt),
  KEY ix_mss_snapshotAt (snapshotAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,

  `DROP TABLE IF EXISTS metrics_snapshot_stig_asset`,

  // Fine-grain indexes, one per read shape: the unique key serves the pair
  // reads (stigAsset series, benchmarkId-scoped cohort reads) and any
  // collectionId-prefixed delete; (collectionId, assetId, snapshotAt) serves
  // the Label-cohort and Asset-scoped reads, which loop the cohort and look
  // up dates per Asset; snapshotAt serves the capture rollups and retention.
  // Deliberately no (collectionId, snapshotAt) index: the optimizer prefers
  // it for weekly and monthly cohort reads, scans every row of each bucket
  // date and filters through the Label map per row, an order of magnitude
  // slower than the per-Asset point lookups it takes without it.

  `CREATE TABLE metrics_snapshot_stig_asset (
  snapshotId           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  snapshotAt           DATETIME NOT NULL,
  collectionId         INT NOT NULL,
  collectionName       VARCHAR(45) NOT NULL,
  assetId              INT NOT NULL,
  assetName            VARCHAR(255) NOT NULL,
  benchmarkId          VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_as_cs NOT NULL,
  revisionStr          VARCHAR(45) NOT NULL,
  -- Per-pair counters are bounded by the rule count of one STIG revision, so
  -- SMALLINT UNSIGNED (65535) is ample; the rollup tiers sum these and stay INT.
  ruleCount            SMALLINT UNSIGNED NOT NULL,
  assessedCount        SMALLINT UNSIGNED NOT NULL,
  pass                 SMALLINT UNSIGNED NOT NULL,
  fail                 SMALLINT UNSIGNED NOT NULL,
  notapplicable        SMALLINT UNSIGNED NOT NULL,
  notchecked           SMALLINT UNSIGNED NOT NULL,
  notselected          SMALLINT UNSIGNED NOT NULL,
  informational        SMALLINT UNSIGNED NOT NULL,
  error                SMALLINT UNSIGNED NOT NULL,
  unknown              SMALLINT UNSIGNED NOT NULL,
  fixed                SMALLINT UNSIGNED NOT NULL,
  saved                SMALLINT UNSIGNED NOT NULL,
  submitted            SMALLINT UNSIGNED NOT NULL,
  accepted             SMALLINT UNSIGNED NOT NULL,
  rejected             SMALLINT UNSIGNED NOT NULL,
  highCount            SMALLINT UNSIGNED NOT NULL,
  mediumCount          SMALLINT UNSIGNED NOT NULL,
  lowCount             SMALLINT UNSIGNED NOT NULL,
  assessedHighCount    SMALLINT UNSIGNED NOT NULL,
  assessedMediumCount  SMALLINT UNSIGNED NOT NULL,
  assessedLowCount     SMALLINT UNSIGNED NOT NULL,
  assignedHighCount    SMALLINT UNSIGNED NOT NULL,
  assignedMediumCount  SMALLINT UNSIGNED NOT NULL,
  assignedLowCount     SMALLINT UNSIGNED NOT NULL,
  minTs                DATETIME NULL,
  maxTs                DATETIME NULL,
  maxTouchTs           DATETIME NULL,
  PRIMARY KEY (snapshotId),
  UNIQUE KEY uq_mssa_csba_at (collectionId, benchmarkId, assetId, snapshotAt),
  KEY ix_mssa_snapshotAt (snapshotAt),
  KEY ix_mssa_collection_asset_at (collectionId, assetId, snapshotAt)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci`,

  // INSERT IGNORE so fresh-install-via-dump (where the static seed already
  // includes these rows) does not trip the unique-name constraint.
  // RetainMetricsSnapshots calls metrics_snapshots_retain(30, 180, 366). Task
  // commands cannot take runtime arguments, so these default horizons are fixed
  // in the seeded command. A Collection overrides them with its
  // metricsSnapshotsRetention setting, which the procedure reads.
  // CaptureMetricsSnapshot carries a collectionConfig pointer so the
  // unelevated task list (Collection Manage > Tasks) includes it: its
  // per-Collection configuration is the metricsSnapshotsEnabled setting.
  `INSERT IGNORE INTO task (name, description, command, collectionConfig) VALUES
  ('CaptureMetricsSnapshot',
   'Capture a snapshot of metrics for all eligible Collections',
   'capture_metrics_snapshot()',
   '#/components/schemas/CollectionSettings/properties/metricsSnapshotsEnabled'),
  ('RetainMetricsSnapshots',
   'Retain daily metrics snapshots for 30 days, weekly for 180 days, monthly for 366 days, unless a Collection sets its own retention',
   'metrics_snapshots_retain(30, 180, 366)', NULL)`,
  // A pre-seeded row (dump) survives the INSERT IGNORE without the pointer.
  `UPDATE task SET collectionConfig = '#/components/schemas/CollectionSettings/properties/metricsSnapshotsEnabled'
   WHERE name = 'CaptureMetricsSnapshot' AND collectionConfig IS NULL`,

  // Seed the one system Job that drives the Tasks above. It runs Capture and
  // then Retain, so a single schedule both records snapshots
  // and bounds their storage. jobId 5 sits in the reserved (< 100) range:
  // jobIds 1-3 are the cleanup Jobs and 4 is ReviewAging ("Update Aged
  // Reviews"). INSERT IGNORE keeps this idempotent on fresh-install-via-dump
  // (20-stigman-static.sql already seeds jobId 5) and safe on upgrade (where 5
  // is free). job.name is UNIQUE, so a user-created Job that already has the
  // name is renamed first, e.g. 'Metrics Snapshots (101)'. Otherwise the IGNORE
  // would skip jobId 5 and the Task wiring below would fail its foreign key.
  `UPDATE job SET name = CONCAT(name, ' (', jobId, ')')
   WHERE name = 'Metrics Snapshots' AND jobId <> 5`,
  `INSERT IGNORE INTO job (jobId, name, description, createdBy) VALUES
    (5, 'Metrics Snapshots', 'Capture a snapshot of metrics for all eligible Collections, then thin aging snapshots per the retention horizons', NULL)`,

  // Wire the Job to its Tasks by name lookup -- taskIds are auto-assigned, so
  // they are never hardcoded here. A Job runs its Tasks in jtId order, so
  // Capture is inserted before Retain. NOT EXISTS keeps the wiring
  // idempotent.
  `INSERT INTO job_task_map (jobId, taskId)
    SELECT 5, t.taskId FROM task t
    WHERE t.name = 'CaptureMetricsSnapshot'
      AND NOT EXISTS (
        SELECT 1 FROM job_task_map jtm WHERE jtm.jobId = 5 AND jtm.taskId = t.taskId
      )`,
  `INSERT INTO job_task_map (jobId, taskId)
    SELECT 5, t.taskId FROM task t
    WHERE t.name = 'RetainMetricsSnapshots'
      AND NOT EXISTS (
        SELECT 1 FROM job_task_map jtm WHERE jtm.jobId = 5 AND jtm.taskId = t.taskId
      )`,

  // Enabled nightly schedule, so history accumulates from the first night
  // after install without an admin visit to Service Jobs (the per-Collection
  // default is on; the global default matches). 03:00 database server time,
  // off the midnight hour and clear of the other seeded daily Jobs. Admins
  // move, pause or remove the event in Service Jobs. Same event-name
  // convention as JobService (job-<jobId>-stigman).
  `DROP EVENT IF EXISTS \`job-5-stigman\``,
  `CREATE EVENT IF NOT EXISTS \`job-5-stigman\`
    ON SCHEDULE EVERY 1 DAY
    STARTS TIMESTAMP(CURRENT_DATE + INTERVAL 1 DAY, '03:00:00')
    ENABLE
    DO
      CALL run_job(5, NULL)`,

  // capture_metrics_snapshot()
  `DROP PROCEDURE IF EXISTS capture_metrics_snapshot`,

  `CREATE PROCEDURE capture_metrics_snapshot()
BEGIN
  -- UTC, as the API reads every DATETIME as UTC regardless of the server
  -- time zone
  DECLARE v_snapshotAt DATETIME DEFAULT UTC_TIMESTAMP();
  DECLARE v_count_collections INT DEFAULT 0;
  DECLARE v_count_stig INT DEFAULT 0;
  DECLARE v_count_stig_asset INT DEFAULT 0;
  DECLARE v_capture_maps INT DEFAULT 0;
  DECLARE v_retain_maps INT DEFAULT 0;
  -- A failure inside the transaction below leaves no partial capture: the
  -- tiers are written together or not at all (the read path assumes every
  -- snapshotAt exists on all three).
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    DECLARE err_code INT;
    DECLARE err_msg TEXT;
    GET STACKED DIAGNOSTICS CONDITION 1 err_code = MYSQL_ERRNO, err_msg = MESSAGE_TEXT;
    ROLLBACK;
    CALL task_output('error', concat('code: ', err_code, ' message: ', err_msg));
    RESIGNAL;
  END;

  CALL task_output('info', 'capture_metrics_snapshot starting');

  -- Flag risky Job configuration. Capture assigned to more than one Job
  -- records a separate history per schedule; no retention Task assigned to
  -- any Job lets snapshot storage grow without bound.
  SELECT COUNT(*) INTO v_capture_maps
    FROM job_task_map jtm
      INNER JOIN task t ON t.taskId = jtm.taskId
    WHERE t.command = 'capture_metrics_snapshot()';
  IF v_capture_maps > 1 THEN
    CALL task_output('warn', 'CaptureMetricsSnapshot is assigned to more than one Job; each scheduled Job records its own captures');
  END IF;
  SELECT COUNT(*) INTO v_retain_maps
    FROM job_task_map jtm
      INNER JOIN task t ON t.taskId = jtm.taskId
    WHERE t.command LIKE 'metrics_snapshots_retain%';
  IF v_retain_maps = 0 THEN
    CALL task_output('warn', 'no retention Task is assigned to any Job; snapshot storage will grow without bound');
  END IF;

  -- READ COMMITTED makes the INSERT ... SELECT below a consistent read of the
  -- live tables. Under the server's REPEATABLE READ it would take shared
  -- next-key locks on every stig_asset_map, asset and collection row it scans
  -- and hold them until COMMIT, stalling review and Asset writes for the
  -- length of the capture. The rollups still agree with the fine grain: they
  -- read only the rows this transaction inserted, which it always sees.
  SET TRANSACTION ISOLATION LEVEL READ COMMITTED;
  START TRANSACTION;

  -- Fine-grain rows per (Collection, Asset, STIG)
  -- INNER JOIN to default_rev and revision ensures every mapped pair
  -- has a resolvable default revision before it is captured
  INSERT INTO metrics_snapshot_stig_asset (
      snapshotAt, collectionId, collectionName, assetId, assetName,
      benchmarkId, revisionStr, ruleCount, assessedCount,
      pass, fail, notapplicable, notchecked, notselected,
      informational, error, unknown, fixed,
      saved, submitted, accepted, rejected,
      highCount, mediumCount, lowCount,
      assessedHighCount, assessedMediumCount, assessedLowCount,
      assignedHighCount, assignedMediumCount, assignedLowCount,
      minTs, maxTs, maxTouchTs)
  SELECT
      v_snapshotAt, c.collectionId, c.name, a.assetId, a.name,
      sa.benchmarkId, r.revisionStr,
      -- Total rules come from the STIG revision, not from summing review
      -- results: a rule with no review contributes 0 to every result column,
      -- so summing them undercounts (0 for an unreviewed STIG). Mirrors
      -- MetricsService (rev.ruleCount AS assessments).
      r.ruleCount                                                         AS ruleCount,
      IFNULL(sa.assessedHighCount,0)+IFNULL(sa.assessedMediumCount,0)
        +IFNULL(sa.assessedLowCount,0)                                     AS assessedCount,
      IFNULL(sa.pass,0), IFNULL(sa.fail,0), IFNULL(sa.notapplicable,0),
      IFNULL(sa.notchecked,0), IFNULL(sa.notselected,0),
      IFNULL(sa.informational,0), IFNULL(sa.error,0),
      IFNULL(sa.unknown,0), IFNULL(sa.fixed,0),
      IFNULL(sa.saved,0), IFNULL(sa.submitted,0),
      IFNULL(sa.accepted,0), IFNULL(sa.rejected,0),
      IFNULL(sa.highCount,0), IFNULL(sa.mediumCount,0), IFNULL(sa.lowCount,0),
      IFNULL(sa.assessedHighCount,0), IFNULL(sa.assessedMediumCount,0),
      IFNULL(sa.assessedLowCount,0),
      -- Rules assigned by severity (the CORA denominators) are a property of
      -- the revision; frozen per row so no read of this tier joins revision.
      IFNULL(r.highCount,0), IFNULL(r.mediumCount,0), IFNULL(r.lowCount,0),
      sa.minTs, sa.maxTs, sa.maxTouchTs
  FROM stig_asset_map sa
    -- enabled_asset excludes soft-deleted assets whose cleanup has not run yet
    -- (the Collection is filtered to enabled state below for the same reason);
    -- the collection rollup reads these rows, so it inherits the filter.
    INNER JOIN enabled_asset a ON a.assetId = sa.assetId
    INNER JOIN collection c   ON c.collectionId = a.collectionId
    INNER JOIN default_rev dr ON dr.collectionId = c.collectionId
                              AND dr.benchmarkId  = sa.benchmarkId
    INNER JOIN revision r     ON r.revId = dr.revId
  WHERE c.state = 'enabled'
    AND IFNULL(JSON_EXTRACT(c.settings,'$.metricsSnapshotsEnabled') = TRUE, TRUE);

  SET v_count_stig_asset = ROW_COUNT();

  -- Per-STIG rollup aggregated from the fine-grain rows just inserted, so this
  -- tier always agrees with a read-time aggregation by construction. Each row
  -- pre-sums a potentially different Asset set as membership churns, so the
  -- shifting denominator is stored alongside as assetCount and the fine grain
  -- keeps the audit trail (retention must never prune it harder than this
  -- tier). default_rev resolves one revision per (Collection, benchmark), so
  -- grouping by revisionStr still yields exactly one row per benchmark;
  -- revisionStr rides along as an attribute for revision-change markers.
  INSERT INTO metrics_snapshot_stig (
      snapshotAt, collectionId, collectionName, benchmarkId, revisionStr,
      assetCount,
      ${ROLLUP_COLUMNS})
  SELECT v_snapshotAt, mssa.collectionId, mssa.collectionName,
      mssa.benchmarkId, mssa.revisionStr,
      COUNT(DISTINCT mssa.assetId),
      ${ROLLUP_SUMS}
  ${ROLLUP_FROM}
  GROUP BY mssa.collectionId, mssa.collectionName, mssa.benchmarkId, mssa.revisionStr;

  SET v_count_stig = ROW_COUNT();

  -- Collection-level rollup aggregated from the fine-grain rows just inserted,
  -- so the two tiers always agree by construction (and ruleCount inherits the
  -- revision-sourced value from those rows rather than summing review results).
  INSERT INTO metrics_snapshot_collection (
      snapshotAt, collectionId, collectionName,
      assetCount, stigCount, checklistCount,
      ${ROLLUP_COLUMNS})
  SELECT v_snapshotAt, mssa.collectionId, mssa.collectionName,
      COUNT(DISTINCT mssa.assetId),
      COUNT(DISTINCT mssa.benchmarkId),
      COUNT(*),
      ${ROLLUP_SUMS}
  ${ROLLUP_FROM}
  GROUP BY mssa.collectionId, mssa.collectionName;

  SET v_count_collections = ROW_COUNT();

  COMMIT;

  CALL task_output('info', concat('captured ', v_count_collections,
      ' Collection rows, ', v_count_stig,
      ' STIG rows, ', v_count_stig_asset,
      ' Asset by STIG rows at ', v_snapshotAt));
END`,

  // metrics_snapshots_retain(daily, weekly, total): the scheduled retention
  // entry point. Removes every capture past the total horizon and thins aging
  // captures: between the daily and weekly horizons the last capture of each
  // ISO week survives, and so does the last capture of each month (it becomes
  // the monthly keeper once it ages past the weekly horizon, so a month-end
  // capture that is not also a week-end is never lost); between the weekly
  // and total horizons only the last capture of each month survives. Keepers
  // are chosen per Collection by the read path's bucket rule (MAX snapshotAt
  // per Collection and period), so a Collection's weekly and monthly charts
  // are identical before and after thinning even when its captures stop
  // early (opted out, disabled) while other Collections' captures go on.
  // The arguments are the default horizons; a Collection's
  // metricsSnapshotsRetention setting replaces them for that Collection.
  // Every snapshot table is pruned by the same (collectionId, snapshotAt) set
  // to preserve cross-tier parity and drill-down. Deletes run one capture
  // time at a time against the snapshotAt indexes, so a run that has fallen
  // behind still progresses in bounded steps.
  `DROP PROCEDURE IF EXISTS metrics_snapshots_retain`,

  `CREATE PROCEDURE metrics_snapshots_retain(
  IN in_daily_days  INT,
  IN in_weekly_days INT,
  IN in_total_days  INT
)
BEGIN
  DECLARE v_daily INT;
  DECLARE v_weekly INT;
  DECLARE v_total INT;
  DECLARE v_today DATE;
  DECLARE v_custom INT DEFAULT 0;
  DECLARE v_doomed INT DEFAULT 0;
  DECLARE v_expired INT DEFAULT 0;
  DECLARE v_times INT DEFAULT 0;
  DECLARE v_seq INT DEFAULT 1;
  DECLARE v_at DATETIME;
  DECLARE v_rows_mssa BIGINT DEFAULT 0;
  DECLARE v_rows_mss BIGINT DEFAULT 0;
  DECLARE v_rows_msc BIGINT DEFAULT 0;
  DECLARE v_retain_maps INT DEFAULT 0;
  DECLARE EXIT HANDLER FOR SQLEXCEPTION
  BEGIN
    DECLARE err_code INT;
    DECLARE err_msg TEXT;
    GET STACKED DIAGNOSTICS CONDITION 1 err_code = MYSQL_ERRNO, err_msg = MESSAGE_TEXT;
    CALL task_output('error', concat('code: ', err_code, ' message: ', err_msg));
    RESIGNAL;
  END;

  -- Effective thresholds: defaults for missing values, ceilings and a floor
  -- on the hard horizon for out-of-range values, then ordering
  -- (daily <= weekly <= total) enforced last
  SET v_daily  = IF(in_daily_days  IS NULL OR in_daily_days  <= 0, 30,  LEAST(in_daily_days, 60));
  SET v_weekly = IF(in_weekly_days IS NULL OR in_weekly_days <= 0, 180, LEAST(in_weekly_days, 180));
  SET v_total  = IF(in_total_days  IS NULL OR in_total_days  <= 0, 366, LEAST(in_total_days, 366));
  SET v_total  = GREATEST(v_total, 90);
  SET v_weekly = LEAST(GREATEST(v_weekly, v_daily), v_total);
  SET v_daily  = LEAST(v_daily, v_weekly);
  IF v_daily != IFNULL(in_daily_days, -1)
    OR v_weekly != IFNULL(in_weekly_days, -1)
    OR v_total != IFNULL(in_total_days, -1) THEN
    CALL task_output('warn', 'adjusted retention thresholds to the allowed ranges');
  END IF;
  CALL task_output('info', concat('retaining daily snapshots for ', v_daily,
    ' days, weekly for ', v_weekly, ' days, monthly for ', v_total, ' days by default'));

  -- Flag ambiguous configuration: when more than one retention Task is
  -- assigned to Jobs, the shortest effective horizons govern overlapping data
  SELECT COUNT(*) INTO v_retain_maps
    FROM job_task_map jtm
      INNER JOIN task t ON t.taskId = jtm.taskId
    WHERE t.command LIKE 'metrics_snapshots_retain%';
  IF v_retain_maps > 1 THEN
    CALL task_output('warn', 'multiple retention Tasks are assigned to Jobs; the shortest horizons govern');
  END IF;

  -- The cutoffs of each Collection that has captures: its own
  -- metricsSnapshotsRetention setting where it has one, the defaults above
  -- where it does not. The API validates the setting, but it is clamped here
  -- by the same rules as the arguments so no stored value can mass-expire.
  -- Cutoffs are date boundaries so each day of captures is kept or removed
  -- as a unit (UTC days, matching snapshotAt)
  SET v_today = UTC_DATE();
  DROP TEMPORARY TABLE IF EXISTS t_thin_cutoffs;
  CREATE TEMPORARY TABLE t_thin_cutoffs (
    collectionId INT NOT NULL PRIMARY KEY,
    isCustom     TINYINT NOT NULL,
    dailyCutoff  DATETIME NOT NULL,
    weeklyCutoff DATETIME NOT NULL,
    totalCutoff  DATETIME NOT NULL
  );
  INSERT INTO t_thin_cutoffs (collectionId, isCustom, dailyCutoff, weeklyCutoff, totalCutoff)
    WITH configured AS (
      SELECT s.collectionId,
        JSON_VALUE(c.settings, '$.metricsSnapshotsRetention.dailyDays'  RETURNING SIGNED) AS dailyDays,
        JSON_VALUE(c.settings, '$.metricsSnapshotsRetention.weeklyDays' RETURNING SIGNED) AS weeklyDays,
        JSON_VALUE(c.settings, '$.metricsSnapshotsRetention.totalDays'  RETURNING SIGNED) AS totalDays
      FROM (SELECT DISTINCT collectionId FROM metrics_snapshot_collection) s
        LEFT JOIN collection c ON c.collectionId = s.collectionId
    ),
    ranged AS (
      SELECT collectionId,
        COALESCE(dailyDays, weeklyDays, totalDays) IS NOT NULL AS isCustom,
        IF(IFNULL(dailyDays, 0)  <= 0, v_daily,  LEAST(dailyDays, 60))   AS dailyDays,
        IF(IFNULL(weeklyDays, 0) <= 0, v_weekly, LEAST(weeklyDays, 180)) AS weeklyDays,
        GREATEST(IF(IFNULL(totalDays, 0) <= 0, v_total, LEAST(totalDays, 366)), 90) AS totalDays
      FROM configured
    ),
    ordered AS (
      SELECT collectionId, isCustom, dailyDays, totalDays,
        LEAST(GREATEST(weeklyDays, dailyDays), totalDays) AS weeklyDays
      FROM ranged
    )
    SELECT collectionId, isCustom,
      v_today - INTERVAL LEAST(dailyDays, weeklyDays) DAY,
      v_today - INTERVAL weeklyDays DAY,
      v_today - INTERVAL totalDays DAY
    FROM ordered;
  SELECT COUNT(*) INTO v_custom FROM t_thin_cutoffs WHERE isCustom = 1;
  IF v_custom > 0 THEN
    CALL task_output('info', concat(v_custom, ' Collection(s) use their own retention setting'));
  END IF;

  -- Collect the doomed (Collection, capture) pairs from the collection tier,
  -- which records every capture of every Collection across all tables: each
  -- capture past the total horizon plus the non-keeper captures of the
  -- weekly and monthly zones, with keepers chosen within each Collection
  DROP TEMPORARY TABLE IF EXISTS t_thin_doomed;
  CREATE TEMPORARY TABLE t_thin_doomed (
    collectionId INT NOT NULL,
    at           DATETIME NOT NULL,
    isExpired    TINYINT NOT NULL,
    PRIMARY KEY (at, collectionId)
  );
  INSERT INTO t_thin_doomed (collectionId, at, isExpired)
    SELECT s.collectionId, s.snapshotAt, s.snapshotAt < h.totalCutoff
    FROM metrics_snapshot_collection s
      INNER JOIN t_thin_cutoffs h ON h.collectionId = s.collectionId
      LEFT JOIN (
        SELECT collectionId, MAX(snapshotAt) AS keeperAt FROM metrics_snapshot_collection
        GROUP BY collectionId, YEARWEEK(snapshotAt, 3)
      ) wk ON wk.collectionId = s.collectionId AND wk.keeperAt = s.snapshotAt
      LEFT JOIN (
        SELECT collectionId, MAX(snapshotAt) AS keeperAt FROM metrics_snapshot_collection
        GROUP BY collectionId, EXTRACT(YEAR_MONTH FROM snapshotAt)
      ) mo ON mo.collectionId = s.collectionId AND mo.keeperAt = s.snapshotAt
    WHERE s.snapshotAt < h.dailyCutoff
      AND (s.snapshotAt < h.totalCutoff
        OR (s.snapshotAt >= h.weeklyCutoff AND wk.keeperAt IS NULL AND mo.keeperAt IS NULL)
        OR (s.snapshotAt <  h.weeklyCutoff AND mo.keeperAt IS NULL));
  SELECT COUNT(*) INTO v_doomed FROM t_thin_doomed;
  SELECT COUNT(*) INTO v_expired FROM t_thin_doomed WHERE isExpired = 1;

  -- The distinct capture times among the doomed pairs drive the delete loop
  DROP TEMPORARY TABLE IF EXISTS t_thin_doomed_at;
  CREATE TEMPORARY TABLE t_thin_doomed_at (
    seq INT AUTO_INCREMENT PRIMARY KEY,
    at  DATETIME NOT NULL
  );
  INSERT INTO t_thin_doomed_at (at)
    SELECT DISTINCT at FROM t_thin_doomed ORDER BY at;
  SELECT COUNT(*) INTO v_times FROM t_thin_doomed_at;

  IF v_doomed = 0 THEN
    CALL task_output('info', 'no captures eligible for removal');
  ELSE
    CALL task_output('info', concat('removing ', v_doomed,
      ' Collection captures from ', v_times, ' capture times (',
      v_expired, ' past the retention horizon)'));
    WHILE v_seq <= v_times DO
      SELECT at INTO v_at FROM t_thin_doomed_at WHERE seq = v_seq;
      -- Each delete reads one capture time through its snapshotAt index and
      -- removes only the rows of the Collections doomed at that time. The
      -- hints hold that plan: left to itself the optimizer drives from the
      -- doomed list into a collectionId-leading index, which reads every
      -- capture a Collection has ever had for each capture time removed.
      -- Fine grain first and the collection tier last: the collection tier is
      -- the capture record above, so an interrupted run recomputes correctly
      DELETE /*+ JOIN_ORDER(mssa, d) INDEX(mssa ix_mssa_snapshotAt) */ mssa
        FROM metrics_snapshot_stig_asset mssa
        INNER JOIN t_thin_doomed d
          ON d.at = mssa.snapshotAt AND d.collectionId = mssa.collectionId
        WHERE mssa.snapshotAt = v_at;
      SET v_rows_mssa = v_rows_mssa + ROW_COUNT();
      DELETE /*+ JOIN_ORDER(mss, d) INDEX(mss ix_mss_snapshotAt) */ mss
        FROM metrics_snapshot_stig mss
        INNER JOIN t_thin_doomed d
          ON d.at = mss.snapshotAt AND d.collectionId = mss.collectionId
        WHERE mss.snapshotAt = v_at;
      SET v_rows_mss = v_rows_mss + ROW_COUNT();
      DELETE msc FROM metrics_snapshot_collection msc
        INNER JOIN t_thin_doomed d
          ON d.at = msc.snapshotAt AND d.collectionId = msc.collectionId
        WHERE msc.snapshotAt = v_at;
      SET v_rows_msc = v_rows_msc + ROW_COUNT();
      SET v_seq = v_seq + 1;
    END WHILE;
    CALL task_output('info', concat('removed ', v_doomed,
      ' Collection captures from ', v_times, ' capture times (',
      v_expired, ' past the retention horizon): ',
      v_rows_mssa, ' Asset by STIG rows, ', v_rows_mss, ' STIG rows, ',
      v_rows_msc, ' Collection rows'));
  END IF;
  DROP TEMPORARY TABLE IF EXISTS t_thin_doomed_at;
  DROP TEMPORARY TABLE IF EXISTS t_thin_doomed;
  DROP TEMPORARY TABLE IF EXISTS t_thin_cutoffs;
END`,

  // delete_disabled() with metrics snapshot cleanup added, before the
  // collection rows it is keyed on are deleted
  `DROP PROCEDURE IF EXISTS delete_disabled`,

  `CREATE PROCEDURE delete_disabled()
BEGIN
    DECLARE v_incrementValue INT DEFAULT 10000;
    DECLARE v_curMinId BIGINT DEFAULT 1;
    DECLARE v_curMaxId BIGINT DEFAULT v_incrementValue + 1;
    DECLARE v_numCollectionIds INT;
    DECLARE v_numAssetIds INT;
    DECLARE v_numReviewIds INT;
    DECLARE v_numHistoryIds INT;
    DECLARE v_snapshotSeq INT;
    DECLARE v_snapshotCollectionId INT;
    DECLARE EXIT HANDLER FOR SQLEXCEPTION
    BEGIN
      DECLARE err_code INT;
      DECLARE err_msg TEXT;
      GET STACKED DIAGNOSTICS CONDITION 1 err_code = MYSQL_ERRNO, err_msg = MESSAGE_TEXT;
      CALL task_output('error', concat('code: ', err_code, ' message: ', err_msg));
      RESIGNAL;
    END;

    -- Runtime context is available via user variables (null if running outside a job)
    CALL task_output('info','task started');

    drop temporary table if exists t_collectionIds;
    create temporary table t_collectionIds (seq INT AUTO_INCREMENT PRIMARY KEY)
      select collectionId from collection where isEnabled is null;
    select max(seq) into v_numCollectionIds from t_collectionIds;
    CALL task_output('info', concat('found ', ifnull(v_numCollectionIds, 0), ' collections to delete'));

    drop temporary table if exists t_assetIds;
    create temporary table t_assetIds (seq INT AUTO_INCREMENT PRIMARY KEY)
      select assetId from asset where isEnabled is null or collectionId in (select collectionId from t_collectionIds);
    select max(seq) into v_numAssetIds from t_assetIds;
    CALL task_output('info', concat('found ', ifnull(v_numAssetIds, 0), ' assets to delete'));

    drop temporary table if exists t_reviewIds;
    create temporary table t_reviewIds (seq INT AUTO_INCREMENT PRIMARY KEY)
      select reviewId from review where assetId in (select assetId from t_assetIds);
    select max(seq) into v_numReviewIds from t_reviewIds;
    CALL task_output('info', concat('found ', ifnull(v_numReviewIds, 0), ' reviews to delete'));

    drop temporary table if exists t_historyIds;
    create temporary table t_historyIds (seq INT AUTO_INCREMENT PRIMARY KEY)
      select historyId from review_history where reviewId in (select reviewId from t_reviewIds);
    select max(seq) into v_numHistoryIds from t_historyIds;
    CALL task_output('info', concat('found ', ifnull(v_numHistoryIds, 0), ' history records to delete'));

    IF v_numHistoryIds > 0 THEN
    CALL task_output('info', concat('deleting ', v_numHistoryIds, ' history records'));
    REPEAT
      delete from review_history where historyId IN (
          select historyId from t_historyIds where seq >= v_curMinId and seq < v_curMaxId
        );
      SET v_curMinId = v_curMinId + v_incrementValue;
      SET v_curMaxId = v_curMaxId + v_incrementValue;
    UNTIL ROW_COUNT() = 0 END REPEAT;
    END IF;
    drop temporary table if exists t_historyIds;

    SET v_curMinId = 1;
    SET v_curMaxId = v_curMinId + v_incrementValue;
    IF v_numReviewIds > 0 THEN
      CALL task_output('info', concat('deleting ', v_numReviewIds, ' reviews'));
      REPEAT
        delete from review where reviewId IN (
            select reviewId from t_reviewIds where seq >= v_curMinId and seq < v_curMaxId
          );
        SET v_curMinId = v_curMinId + v_incrementValue;
        SET v_curMaxId = v_curMaxId + v_incrementValue;
      UNTIL ROW_COUNT() = 0 END REPEAT;
    END IF;
    drop temporary table if exists t_reviewIds;

    SET v_curMinId = 1;
    SET v_curMaxId = v_curMinId + v_incrementValue;
    IF v_numAssetIds > 0 THEN
      CALL task_output('info', concat('deleting ', v_numAssetIds, ' assets'));
      REPEAT
        delete from asset where assetId IN (
            select assetId from t_assetIds where seq >= v_curMinId and seq < v_curMaxId
          );
        SET v_curMinId = v_curMinId + v_incrementValue;
        SET v_curMaxId = v_curMaxId + v_incrementValue;
    UNTIL ROW_COUNT() = 0 END REPEAT;
    END IF;
    drop temporary table if exists t_assetIds;

    -- Snapshots go before the collection rows: the disabled collection rows
    -- are how this task finds the Collections to purge, so a run interrupted
    -- here leaves them in place and the next run finishes the purge instead
    -- of orphaning the snapshot rows.
    IF v_numCollectionIds > 0 THEN
      CALL task_output('info', concat('deleting metrics snapshots for ', v_numCollectionIds, ' Collections'));
      -- The fine-grain tier can hold millions of rows for one Collection, so
      -- it is removed in batches, one Collection at a time (each batch is a
      -- range read on the collectionId prefix of its unique key)
      SET v_snapshotSeq = 1;
      WHILE v_snapshotSeq <= v_numCollectionIds DO
        SELECT collectionId INTO v_snapshotCollectionId FROM t_collectionIds WHERE seq = v_snapshotSeq;
        REPEAT
          DELETE FROM metrics_snapshot_stig_asset
            WHERE collectionId = v_snapshotCollectionId LIMIT v_incrementValue;
        UNTIL ROW_COUNT() = 0 END REPEAT;
        SET v_snapshotSeq = v_snapshotSeq + 1;
      END WHILE;
      DELETE FROM metrics_snapshot_stig
        WHERE collectionId IN (SELECT collectionId FROM t_collectionIds);
      DELETE FROM metrics_snapshot_collection
        WHERE collectionId IN (SELECT collectionId FROM t_collectionIds);
    END IF;

    SET v_curMinId = 1;
    SET v_curMaxId = v_curMinId + v_incrementValue;
    IF v_numCollectionIds > 0 THEN
      CALL task_output('info', concat('deleting ', v_numCollectionIds, ' collections'));
      REPEAT
        delete from collection where collectionId IN (
            select collectionId from t_collectionIds where seq >= v_curMinId and seq < v_curMaxId
          );
        SET v_curMinId = v_curMinId + v_incrementValue;
        SET v_curMaxId = v_curMaxId + v_incrementValue;
      UNTIL ROW_COUNT() = 0 END REPEAT;
    END IF;

    drop temporary table if exists t_collectionIds;

    CALL task_output('info', 'task finished');
    END`,
]

const downMigration = []

const migrationHandler = new MigrationHandler(upMigration, downMigration)
module.exports = {
  up: async (pool) => {
    await migrationHandler.up(pool, __filename)
  },
  down: async (pool) => {
    await migrationHandler.down(pool, __filename)
  }
}

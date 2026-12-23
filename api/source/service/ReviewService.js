'use strict';
const dbUtils = require('./utils')

let _this = this

/**
 * Runs one statement at READ COMMITTED, so its reads take no locks.
 *
 * Used for the statement that validates incoming Reviews. It runs before the
 * write transaction, where shared locks protect nothing and a deadlock is not
 * retried. SET TRANSACTION applies only to the next transaction, which is this
 * one statement when no transaction is open.
 * @param {PoolConnection} connection - A connection with no open transaction.
 * @param {string} sql - The statement to run.
 */
async function queryReadCommitted (connection, sql) {
  await connection.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED')
  await connection.query(sql)
}

exports.postReviewBatch = async function ({
  source, 
  assets, 
  rules,
  action,
  updateFilters,
  dryRun,
  collectionId, 
  userId,
  grant,
  svcStatus,
  historyMaxReviews,
  skipGrantCheck = false
}) {
  function cteReviewGen(obj) {
    const cte = `SELECT
    jtresult.resultId,
    TRIM(jt.detail) as detail,
    TRIM(jt.comment) as comment,
    jt.resultEngine,
    jt.metadata,
    jtstatus.statusId,
    jt.statusText
    FROM
    JSON_TABLE(
      @review,
      "$"
      COLUMNS(
      result VARCHAR(255) PATH "$.result",
      detail MEDIUMTEXT PATH "$.detail" NULL ON EMPTY,
      comment MEDIUMTEXT PATH "$.comment",
      resultEngine JSON PATH "$.resultEngine" DEFAULT '0' ON EMPTY,
      metadata JSON PATH "$.metadata",
      statusLabel VARCHAR(255) PATH "$.status.label",
      statusText VARCHAR(511) PATH "$.status.text"
      )
    ) as jt
    left join result jtresult on (jtresult.api = jt.result)
    left join status jtstatus on (jtstatus.api = jt.statusLabel)`
    return `cteReview AS (${cte})`
  }
  
  function cteAssetGen({assetIds = [], benchmarkIds = []}, roleId) {
    let cte
    if (assetIds?.length) {
      const json = JSON.stringify(assetIds)
      const sql = `select jtAssets.assetId
    from
      json_table(
        ?,
        '$[*]'
        COLUMNS (assetId INT PATH '$') 
      ) as jtAssets`
      cte = dbUtils.pool.format(sql,[json])
    }
    else if (benchmarkIds?.length) {
      const sql = `select distinct assetId 
      from
        enabled_asset a
        left join stig_asset_map sa using (assetId)
        ${roleId === 1 ? 'inner' : 'left'} join cteAclEffective cae on sa.saId = cae.saId
      where
        a.collectionId = @collectionId 
        and coalesce(cae.access, 'rw') = 'rw'
        and sa.benchmarkId IN ?`
      cte = dbUtils.pool.format(sql,[[benchmarkIds]])
    }
    return `cteAsset AS (${cte})`
  }
  
  function cteRuleGen({ruleIds, benchmarkIds, collectionId}, roleId) {
    let cte
    if (ruleIds?.length) {
      const json = JSON.stringify(ruleIds)
      const sql = `select jtRules.ruleId
    from
      json_table(
        ?,
        '$[*]'
        COLUMNS (ruleId VARCHAR(255) PATH '$') 
      ) as jtRules`
      cte = dbUtils.pool.format(sql,[json])
    }
    else if (benchmarkIds?.length) {
      // A Restricted user gets Rules only from STIGs their ACL includes. A STIG assigned
      // outside that ACL then yields no candidates, the same as a STIG that is not
      // assigned in the Collection, so the response cannot reveal the assignment.
      const sqlAclStigs = roleId === 1
        ? ' and dr.benchmarkId IN (select sa.benchmarkId from stig_asset_map sa inner join cteAclEffective cae on sa.saId = cae.saId)'
        : ''
      const sql = `select distinct rgr.ruleId from default_rev dr left join rev_group_rule_map rgr using (revId) where dr.benchmarkId IN ? and dr.collectionId = ?${sqlAclStigs}`
      cte = dbUtils.pool.format(sql,[[benchmarkIds], collectionId])
    }
    return `cteRule AS (${cte})`
  }
  
  function cteGrantGen(roleId) {
    const cte = `select
    distinct a.assetId,
    rgr.ruleId 
  from 
    enabled_asset a
    left join stig_asset_map sa using (assetId)
    ${roleId === 1 ? 'inner' : 'left'} join cteAclEffective cae on sa.saId = cae.saId
    left join revision rev on sa.benchmarkId = rev.benchmarkId
    left join rev_group_rule_map rgr using (revId)
  where 
    a.collectionId = @collectionId
    and a.assetId IN (select assetId from cteAsset)
    and rgr.ruleId IN (select ruleId from cteRule)
    and coalesce(cae.access, 'rw') = 'rw'`
    
    return `cteGrant AS (${cte})`
  }
  
  function cteCollectionSettingGen () {
    const cte = `SELECT 
    c.settings->>"$.fields.detail.required" as detailRequired,
    c.settings->>"$.fields.comment.required" as commentRequired,
    c.settings->>"$.status.canAccept" as canAccept,
    c.settings->>"$.status.resetCriteria" as resetCriteria,
    c.settings->>"$.status.minAcceptGrant" as minAcceptGrant
  FROM
    enabled_collection c
  where
    collectionId = @collectionId`
    return `cteCollectionSetting AS (${cte})`
  }
  
  const mergeFilterOperators = {
    contains: 'LIKE',
    beginsWith: 'LIKE',
    endsWith: 'LIKE',
    equals: '=',
    notequal: '!=',
    greaterThan: '>',
    lessThan: '<',
  }
  
  function genFilter(filter) {
    let {field, condition = 'equals', value} = filter
    if (field === 'result') {
      field = 'resultId'
      value = dbUtils.REVIEW_RESULT_API[value]
    }
    if (field === 'status' || field === 'statusLabel') {
      field = 'statusId'
      value = dbUtils.REVIEW_STATUS_API[value]
    }
  
    value = field === 'userId' || field === 'statusUserId' ? parseInt(value) : value
  
    const sqlOperator = mergeFilterOperators[condition]
    const isDateValue =  (field === 'ts' || field === 'touchTs' || field === 'statusTs')
    let sqlValue
    if (isDateValue) {
      sqlValue = dbUtils.pool.escape(new Date(value))
    }
    else if (condition === 'contains') {
      sqlValue = dbUtils.pool.escape(`%${value}%`)
    }
    else if (condition === 'beginsWith') {
      sqlValue = dbUtils.pool.escape(`${value}%`)
    }
    else if (condition === 'endsWith') {
      sqlValue = dbUtils.pool.escape(`%${value}`)
    }
    else {
      sqlValue = dbUtils.pool.escape(value)
    }
    return `review.${field} ${sqlOperator} ${sqlValue}`
  }
  
  function cteCandidateGen ({skipGrantCheck = false, action, updateFilters}) {
    let sqlFilterPredicates, sqlPredicates
    if (updateFilters) {
      sqlFilterPredicates = updateFilters.map( filter => genFilter(filter)).join(' AND ')
    }
  
    if (action === 'insert') {
      sqlPredicates = `review.reviewId is null`
    }
    else if (action === 'update') {
      sqlPredicates = sqlFilterPredicates || 'review.reviewId is not null'
    }
    else if (action === 'merge') {
      sqlPredicates = `${sqlFilterPredicates ? `review.reviewId is null OR (${sqlFilterPredicates})` : ''}`
    }
    // A pair the user has no grant for is not joined to its Review and is a candidate
    // whatever the action or updateFilters, so it always fails validation. The response
    // then cannot reveal whether that Review exists or what it contains.
    const sqlGranted = skipGrantCheck ? '' : 'cteGrant.assetId is not null'
    if (sqlGranted && sqlPredicates) {
      sqlPredicates = `cteGrant.assetId is null OR (${sqlPredicates})`
    }
    const cte = `
  select
    ${!skipGrantCheck ? 'CASE WHEN cteGrant.assetId is not null then 1 else null end' : '1'} as granted,
    review.reviewId,
    cteAsset.assetId,
    cteRule.ruleId,
    rvcd.version,
    rvcd.checkDigest,
    
    COALESCE(cteReview.resultId, review.resultId) as resultId,
    COALESCE(cteReview.detail, review.detail, '') as detail,
    COALESCE(cteReview.comment, review.comment, '') as comment,
    COALESCE(cteReview.metadata, review.metadata, '{}') as metadata,
    
    CASE WHEN cteReview.resultEngine != 0 -- resultEngine present
      THEN cteReview.resultEngine
      ELSE
      CASE WHEN cteReview.resultId is null or cteReview.resultId = review.resultId
        THEN review.resultEngine
        ELSE NULL
      END
    END as resultEngine,
      
    CASE WHEN cteReview.statusId is not null
      THEN cteReview.statusId
      ELSE
        CASE WHEN review.reviewId is null
            or (cteCollectionSetting.resetCriteria = 'result' and rChangedResult.reviewId is not null)
            or (cteCollectionSetting.resetCriteria = 'any' and rChangedAny.reviewId is not null)
          THEN 0
          ELSE review.statusId
        END
    END as statusId,
      
    CASE WHEN cteReview.statusId is not null or review.reviewId is null
      THEN cteReview.statusText
      ELSE
        CASE WHEN (cteCollectionSetting.resetCriteria = 'result' and rChangedResult.reviewId is not null)
            or (cteCollectionSetting.resetCriteria = 'any' and rChangedAny.reviewId is not null)
          THEN 'Review change triggered status update'
          ELSE review.statusText
        END
    END as statusText,
      
    CASE WHEN cteReview.statusId is not null 
        or review.reviewId is null
        or (cteCollectionSetting.resetCriteria = 'result' and rChangedResult.reviewId is not null)
        or (cteCollectionSetting.resetCriteria = 'any' and rChangedAny.reviewId is not null)
      THEN UTC_TIMESTAMP()
      ELSE review.statusTs
    END as statusTs,
    
    CASE WHEN cteReview.statusId is not null 
        or review.reviewId is null
        or (cteCollectionSetting.resetCriteria = 'result' and rChangedResult.reviewId is not null)
        or (cteCollectionSetting.resetCriteria = 'any' and rChangedAny.reviewId is not null)
      THEN @userId
      ELSE review.statusUserId
    END as statusUserId,
      
    CASE WHEN cteReview.resultId is not null
        or cteReview.detail is not null
        or cteReview.comment is not null
        or review.reviewId is null
      THEN @userId
      ELSE review.userId
    END as userId,
      
    CASE WHEN cteReview.resultId is not null
        or cteReview.detail is not null
        or cteReview.comment is not null
        or review.reviewId is null
      THEN UTC_TIMESTAMP()
      ELSE review.ts
    END as ts
  
  from
    cteAsset
    CROSS JOIN cteRule
    LEFT JOIN cteReview on true
    ${!skipGrantCheck ? 'LEFT JOIN cteGrant on (cteAsset.assetId = cteGrant.assetId and cteRule.ruleId = cteGrant.ruleId)' : ''}
    LEFT JOIN rule_version_check_digest rvcd on cteRule.ruleId = rvcd.ruleId
    LEFT JOIN review on (cteAsset.assetId = review.assetId and rvcd.version = review.version and rvcd.checkDigest = review.checkDigest${sqlGranted ? ` and ${sqlGranted}` : ''})
    LEFT JOIN cteCollectionSetting on true
    LEFT JOIN review rChangedResult on (
      rChangedResult.reviewId = review.reviewId 
      and rChangedResult.statusId != 0
      and rChangedResult.resultId != cteReview.resultId
    )
    LEFT JOIN review rChangedAny on (
      rChangedAny.reviewId = review.reviewId 
      and rChangedAny.statusId != 0
      and (rChangedAny.resultId != cteReview.resultId or rChangedAny.detail != cteReview.detail or rChangedAny.comment != cteReview.comment)
    )
    ${sqlPredicates ? `WHERE ${sqlPredicates}` : ''}
    `
    return `cteCandidate AS (${cte})`
  }
  
  const cteReview = cteReviewGen()
  const cteAsset = cteAssetGen(assets, grant.roleId)
  if (rules.benchmarkIds) {
    rules.collectionId = collectionId
  }
  const cteRule = cteRuleGen(rules, grant.roleId)
  let cteGrant
  if (!skipGrantCheck) {
    cteGrant = cteGrantGen(grant.roleId)
  }
  const cteCollectionSetting = cteCollectionSettingGen()
  const cteCandidate = cteCandidateGen({skipGrantCheck, action, updateFilters})
  const cteAclEffective = dbUtils.cteAclEffective({grantIds: grant.grantIds})
  const sqlTempTable = `
CREATE TEMPORARY TABLE IF NOT EXISTS validated_reviews (
  INDEX idx_reviewId (reviewId),
  INDEX id_error (error)
)
WITH
${cteAclEffective},
${cteReview},
${cteAsset},
${cteRule},
${!skipGrantCheck ? `${cteGrant},` : ''}
${cteCollectionSetting},
${cteCandidate}
select
  cteCandidate.reviewId, 
  cteCandidate.assetId, 
  cteCandidate.ruleId, 
  cteCandidate.version,
  cteCandidate.checkDigest,
  cteCandidate.resultId, 
  cteCandidate.detail, 
  cteCandidate.comment, 
  cteCandidate.resultEngine, 
  cteCandidate.metadata, 
  cteCandidate.statusId, 
  cteCandidate.statusText,
  cteCandidate.statusUserId,
  cteCandidate.statusTs,
  cteCandidate.userId,
  cteCandidate.ts,
  CASE WHEN cteCandidate.granted IS NULL
    THEN 
      'no grant for this asset/ruleId'
    ELSE
      CASE WHEN (cteCandidate.reviewId IS NULL AND cteCandidate.resultId IS NULL)
        THEN 
          'cannot insert null result'
        ELSE
          CASE WHEN cteCandidate.statusId > 0 -- submitted, rejected, accepted
            THEN
              CASE WHEN (cteCandidate.resultId NOT IN (2,3,4))
                THEN
                  'status is not allowed for the result'
                ELSE
                  CASE WHEN (cteCollectionSetting.detailRequired = 'always' AND cteCandidate.detail = '')
                    THEN 
                      'detail is empty and detail.required = always'
                    ELSE
                      CASE WHEN (cteCollectionSetting.commentRequired = 'always' AND cteCandidate.comment = '')
                        THEN 
                          'comment is empty and comment.required = always'
                        ELSE
                          CASE WHEN cteCandidate.resultId = 4 -- fail
                            THEN
                              CASE WHEN (cteCollectionSetting.detailRequired = 'findings' AND cteCandidate.detail = '')
                                THEN 
                                  'detail is empty and detail.required = findings'
                                ELSE
                                  CASE WHEN (cteCollectionSetting.commentRequired = 'findings' AND cteCandidate.comment = '')
                                    THEN 
                                      'comment is empty and comment.required = findings '
                                  END
                              END
                          END
                      END
                  END
              END
          END
      END
	END as error
from
  cteCandidate
  LEFT JOIN cteCollectionSetting on true`
  const sqlHistoryPrune = `
  with historyRecs AS (
    select
      rh.historyId,
      ROW_NUMBER() OVER (PARTITION BY r.assetId, r.version, r.checkDigest ORDER BY rh.historyId DESC) as rowNum
    from
      review_history rh
      left join review r using (reviewId)
    where
      reviewId IN (SELECT reviewId from validated_reviews where error is null and reviewId is not null)
  )
  select
    historyRecs.historyId
  from
    historyRecs
  where
    historyRecs.rowNum > ? - 1
  `
  const sqlHistory = `  
  INSERT INTO review_history (
    reviewId,
    ruleId,
    resultId,
    detail,
    comment,
    autoResult,
    ts,
    userId,
    statusText,
    statusUserId,
    statusTs,
    statusId,
    touchTs,
    resultEngine
  ) SELECT 
      reviewId,
      ruleId,
      resultId,
      LEFT(detail,32767) as detail,
      LEFT(comment,32767) as comment,
      autoResult,
      ts,
      userId,
      statusText,
      statusUserId,
      statusTs,
      statusId,
      touchTs,
      CASE WHEN resultEngine = 0 THEN NULL ELSE resultEngine END
    FROM
      review 
    WHERE
      reviewId IN (SELECT reviewId from validated_reviews where error is null and reviewId is not null)
    FOR UPDATE    
  `
  const sqlInsertReviews = `
  insert into review (
    assetId,
    ruleId,
    \`version\`,
    checkDigest,
    resultId,
    resultEngine,
    detail,
    comment,
    metadata,
    statusId,
    statusText,
    statusUserId,
    statusTs,
    userId,
    ts)
  select 
    assetId,
    ruleId,
    \`version\`,
    checkDigest,
    resultId,
    resultEngine,
    detail,
    comment,
    metadata,
    statusId,
    statusText,
    statusUserId,
    statusTs,
    userId,
    ts
  from
    validated_reviews vr
  where
    error is null and reviewId is null
    and not exists (
      select 1 from review r
      where r.assetId = vr.assetId and r.version = vr.version and r.checkDigest = vr.checkDigest)
  `
  const sqlUpdateReviews = `
  update
    review r
    inner join validated_reviews vr on (r.reviewId = vr.reviewId and vr.error is null)
  set
    r.resultId = vr.resultId,
    r.resultEngine = vr.resultEngine,
    r.detail = vr.detail,
    r.comment = vr.comment,
    r.metadata = vr.metadata,
    r.statusId = vr.statusId,
    r.statusText = vr.statusText,
    r.statusUserId = vr.statusUserId,
    r.statusTs = vr.statusTs,
    r.userId = vr.userId,
    r.ts = vr.ts
  `

  let connection
  try {
    connection = await dbUtils.pool.getConnection()

    const sqlVariables = `set @collectionId = ?, @userId = ?, @review = ?`
    await connection.query(sqlVariables, [parseInt(collectionId), parseInt(userId), JSON.stringify(source.review)])
    // READ COMMITTED so validation locks none of the rows it reads. At the default
    // level it would block, and deadlock with, concurrent writes to those rows.
    await queryReadCommitted(connection, sqlTempTable)
    
    let validationErrors = []
    
    let [counts] = await connection.query(`select
    coalesce(sum(case when error is not null then 1 else 0 end),0) as failedValidations,
    coalesce(sum(case when error is null and reviewId is null then 1 else 0 end),0) as inserts,
    coalesce(sum(case when error is null and reviewId is not null then 1 else 0 end),0) as updates
    from validated_reviews`)
    if (counts[0].failedValidations) {
      ;[validationErrors] = await connection.query('select CAST(assetId AS CHAR) as assetId, ruleId, error from validated_reviews where error is not null LIMIT 50')
    }
    let inserted = 0
    async function transaction () {
      await connection.query('START TRANSACTION')

      if (counts[0].updates) {
        // The history records to prune are read without locks and deleted by primary key.
        // Pruning in one statement holds gap locks on review_history that deadlock
        // concurrent posts when they insert history.
        const [prunable] = await connection.query(sqlHistoryPrune, [ historyMaxReviews ])
        await dbUtils.deleteReviewHistoryByIds(connection, prunable.map(row => row.historyId))
        if (historyMaxReviews !== 0) {
          await connection.query(sqlHistory)
        }
        await connection.query(sqlUpdateReviews) 
      }
      if (counts[0].inserts) {
        // Validation ran before this transaction, so another request might since have
        // inserted a Review that validation planned as an insert. The table has no
        // unique key to refuse a second one, so the insert leaves out a Review that
        // now exists. Its NOT EXISTS is a locking read: it waits for an uncommitted
        // insert of the same Review and then sees it. Two requests that insert the
        // same Review at once deadlock, and the one that is retried leaves it out.
        const [resultInsert] = await connection.query(sqlInsertReviews)
        inserted = resultInsert.affectedRows
      }
      // The written reviews are resolved with a snapshot read to the saIds whose
      // stats they affect (through each benchmark's default revision), so the
      // stats update locks only those stig_asset_map rows by primary key.
      // Scoping the update by asset/rule ranges instead makes it hold shared
      // next-key locks across the batch's Assets, and concurrent batches that
      // overlap on Assets deadlock each other for longer than the retry budget.
      const [statTargets] = await connection.query(`
        SELECT DISTINCT sa.saId
        FROM validated_reviews vr
          INNER JOIN stig_asset_map sa ON sa.assetId = vr.assetId
          INNER JOIN default_rev dr ON (dr.collectionId = @collectionId AND dr.benchmarkId = sa.benchmarkId)
          INNER JOIN rev_group_rule_map rgr ON rgr.revId = dr.revId
          INNER JOIN rule_version_check_digest rvcd ON (rvcd.ruleId = rgr.ruleId
            AND rvcd.version = vr.version AND rvcd.checkDigest = vr.checkDigest)
        WHERE vr.error IS NULL`)
      await dbUtils.updateStatsBySaIds(connection, statTargets.map(row => row.saId))
      await connection.commit()
    }

    if (!dryRun) {
      await dbUtils.retryOnDeadlock(transaction, svcStatus)
    }
    if (dryRun) {
      return {willInsert: counts[0].inserts, willUpdate: counts[0].updates, willFailValidation: counts[0].failedValidations, validationErrors}
    }
    return {inserted, updated: counts[0].updates, failedValidation: counts[0].failedValidations, validationErrors}
  }
  catch (err) {
    if (typeof connection !== 'undefined') {
      await connection.rollback()
    }    
    throw (err) ;
  }
  finally {
    if (typeof connection !== 'undefined') {
      await connection.query('DROP TEMPORARY TABLE IF EXISTS validated_reviews')
      await connection.release()
    }
  }
}

/**
Generalized queries for review(s).
**/
exports.getReviews = async function ({projections = [], filter = {}, grant}) {
  const ctes = [dbUtils.cteAclEffective({grantIds: grant.grantIds})]
  const hints = ['NO_MERGE(cae)']
  const columns = [
    'CAST(r.assetId as char) as assetId',
    'a.name as "assetName"',
    `coalesce(
      (select
        json_arrayagg(BIN_TO_UUID(cl.uuid,1))
      from
        collection_label_asset_map cla
        left join collection_label cl on cla.clId = cl.clId
      where
        cla.assetId = r.assetId),
      json_array()
    ) as assetLabelIds`,
    `coalesce(
      (select
        json_arrayagg(json_object(
          'labelId', BIN_TO_UUID(cl.uuid,1),
          'name', cl.name,
          'color', cl.color
        ))
      from
        collection_label_asset_map cla
        left join collection_label cl on cla.clId = cl.clId
      where
        cla.assetId = r.assetId),
      json_array()
    ) as assetLabels`,
    'r.ruleId',
    `coalesce(cast(concat('[', group_concat(distinct concat('"',rvcd2.ruleId,'"')), ']') as json), json_array()) as ruleIds`,
    'result.api as "result"',
    'CASE WHEN r.resultEngine = 0 THEN NULL ELSE r.resultEngine END as resultEngine',
    "COALESCE(LEFT(r.detail,32767),'') as detail",
    "COALESCE(LEFT(r.comment,32767),'') as comment",
    'r.autoResult',
    'CAST(r.userId as char) as userId',
    'ud.username',
    "DATE_FORMAT(r.ts, '%Y-%m-%dT%H:%i:%sZ') as ts",
    "DATE_FORMAT(r.touchTs, '%Y-%m-%dT%H:%i:%sZ') as touchTs",
    `JSON_OBJECT(
      'label', status.api,
      'text', r.statusText,
      'user', JSON_OBJECT(
        'userId', CAST(r.statusUserId as char),
        'username', udStatus.username
      ),
      'ts', DATE_FORMAT(r.statusTs, '%Y-%m-%dT%TZ')
    ) as status`
  ]
  const groupBy = [
    'r.reviewId',
    'a.name',
    'result.api',
    'status.api',
    'ud.username',
    'udStatus.username',
  ]
  const joins = [
    'review r',
    'left join rule_version_check_digest rvcd on (r.version = rvcd.version and r.checkDigest = rvcd.checkDigest)',
    'left join rule_version_check_digest rvcd2 on (r.version = rvcd2.version and r.checkDigest = rvcd2.checkDigest)',
    'left join rev_group_rule_map rgr on rvcd.ruleId = rgr.ruleId',
    'left join revision on rgr.revId = revision.revId',
    'left join result on r.resultId = result.resultId',
    'left join status on r.statusId = status.statusId',
    'left join user_data ud on r.userId = ud.userId',
    'left join user_data udStatus on r.statusUserId = udStatus.userId',
    'left join enabled_asset a on r.assetId = a.assetId',
    'left join default_rev dr on (rgr.revId = dr.revId and a.collectionId = dr.collectionId)',
    'left join enabled_collection c on a.collectionId = c.collectionId',
    'left join stig_asset_map sa on (r.assetId = sa.assetId and revision.benchmarkId = sa.benchmarkId)',
  ]

  if (grant.roleId === 1) {
    joins.push('inner join cteAclEffective cae on sa.saId = cae.saId')
    // newman tests will fail if we add the new column
    columns.push('min(cae.access) as access')
  }
  else {
    joins.push('left join cteAclEffective cae on sa.saId = cae.saId')
    // newman tests will fail if we add the new column
    columns.push("coalesce(min(cae.access), 'rw') as access")
  }

  if (projections.includes('metadata')) {
    columns.push(`r.metadata`)
    groupBy.push(`r.metadata`)
  }
  if (projections.includes('stigs')) {
    columns.push(`cast(
      concat('[', 
        coalesce (
          group_concat(distinct 
            case when sa.benchmarkId is not null then 
              json_object(
                'benchmarkId', sa.benchmarkId, 
                'revisionStr', revision.revisionStr, 
                'benchmarkDate', date_format(revision.benchmarkDateSql,'%Y-%m-%d'),
                'revisionPinned', CASE WHEN dr.revisionPinned = 1 THEN CAST(true as json) ELSE CAST(false as json) END, 
                'isDefault', case when revision.revId = dr.revId then cast(true as json) else cast(false as json) end,
                'ruleCount', revision.ruleCount)
            else null end 
          order by sa.benchmarkId),
          ''),
      ']')
    as json) as "stigs"`)

  }
  if (projections.includes('rule')) {
    columns.push(`json_object(
        'ruleId' , rgr.ruleId,
        'title' , rgr.title,
        'version' , rgr.version,
        'severity' , rgr.severity) as "rule"`
    )
    groupBy.push('rgr.severity','rgr.title','rgr.version','rgr.ruleId')
  }
  if (projections.includes('history')) {
    // OVER clauses and subquery needed to order the json_arrayagg
    columns.push(`
    (select
      coalesce(
        (select json_arrayagg(
              json_object(
                'ts' , DATE_FORMAT(rh.ts, '%Y-%m-%dT%H:%i:%sZ'),
                'ruleId', rh.ruleId,
                'result', result.api,
                'resultEngine', CASE WHEN rh.resultEngine = 0 THEN NULL ELSE rh.resultEngine END,
                'detail', COALESCE(LEFT(rh.detail,32767),''),
                'comment', COALESCE(LEFT(rh.comment,32767),''),
                'autoResult', cast(rh.autoResult is true as json),
                'userId', CAST(rh.userId as char),
                'username', ud.username,
                'status', JSON_OBJECT(
                  'label', status.api,
                  'text', rh.statusText,
                  'user', JSON_OBJECT(
                    'userId', CAST(rh.statusUserId as char),
                    'username', udStatus.username
                  ),
                  'ts', DATE_FORMAT(rh.statusTs, '%Y-%m-%dT%TZ')
                ),
                'touchTs', DATE_FORMAT(rh.touchTs, '%Y-%m-%dT%TZ')
              )
            )
          FROM
            review_history rh
            left join result on rh.resultId = result.resultId 
            left join status on rh.statusId = status.statusId 
            left join user_data ud on ud.userId=rh.userId
            left join user_data udStatus on udStatus.userId=rh.statusUserId
          where
            rh.reviewId = r.reviewId),
        json_array()
      )
    ) as "history"`)
  }

  const predicates = {
    statements: [],
    binds: []
  }
  
  switch (filter.rules) {
    case 'default-mapped':
      predicates.statements.push(`dr.revId IS NOT NULL`)
      predicates.statements.push(`sa.saId IS NOT NULL`)
      break
    case 'default':
      predicates.statements.push(`dr.revId IS NOT NULL`)
      break
    case 'not-default-mapped':
      predicates.statements.push(`dr.revId IS NULL`)
      predicates.statements.push(`sa.saId IS NULL`)
      break
    case 'not-default':
      predicates.statements.push(`dr.revId IS NULL`)
      break
    case 'not-mapped':
      predicates.statements.push(`sa.saId IS NULL`)
      break
    case 'mapped':
      predicates.statements.push(`sa.saId IS NOT NULL`)
      break

  }

  if (filter.collectionId) {
    predicates.statements.push('a.collectionId = ?')
    predicates.binds.push(filter.collectionId)
  }
  if (filter.result) {
    predicates.statements.push('result.api = ?')
    predicates.binds.push(filter.result)
  }
  if (filter.status) {
    predicates.statements.push('status.api = ?')
    predicates.binds.push(filter.status)
  }
  if (filter.ruleId) {
    predicates.statements.push('rvcd.ruleId = ?')
    predicates.binds.push(filter.ruleId)
  }
  if (filter.groupId) {
    predicates.statements.push(`rgr.groupId = ?`)
    predicates.binds.push(filter.groupId)
  }
  if (filter.cci) {
    predicates.statements.push(`rvcd.ruleId IN (
      SELECT
        distinct rgr.ruleId
      FROM
        rev_group_rule_cci_map rgrcc
        left join rev_group_rule_map rgr using (rgrId)
      WHERE
        rgrcc.cci = ?
      )` )
      predicates.binds.push(filter.cci)
  }
  if (filter.userId) {
    predicates.statements.push('r.userId = ?')
    predicates.binds.push(filter.userId)
  }
  if (filter.assetId) {
    predicates.statements.push('r.assetId = ?')
    predicates.binds.push(filter.assetId)
  }
  if (filter.benchmarkId) {
      predicates.statements.push(`revision.benchmarkId = ?`)
      predicates.binds.push(filter.benchmarkId)
  }
  if (filter.labelIds || filter.labelNames || filter.labelMatch) {
    const labelFilter = dbUtils.sqlLabelAssetIds({
      collectionId: filter.collectionId,
      labelIds: filter.labelIds,
      labelNames: filter.labelNames,
      labelMatch: filter.labelMatch
    })
    predicates.statements.push(labelFilter.statement)
    predicates.binds.push(...labelFilter.binds)
  }
  if ( filter.metadata ) {
    for (const pair of filter.metadata) {
      const [key, value] = pair.split(/:(.*)/s)
      predicates.statements.push('JSON_CONTAINS(r.metadata, ?, ?)')
      predicates.binds.push( `"${value}"`,  `$.${key}`)
    }
  }

  const sql = dbUtils.makeQueryString({ctes, hints, columns, joins, predicates, groupBy, format: true})
  const [rows] = await dbUtils.pool.query(sql)
  return (rows)
}

exports.exportReviews = async function (includeHistory = false) {
  const columns = [
    'CAST(r.assetId as char) as assetId',
    'r.ruleId',
    'result.api as "result"',
    'CASE WHEN r.resultEngine = 0 THEN NULL ELSE r.resultEngine END as resultEngine',
    'LEFT(r.detail,32767) as detail',
    'LEFT(r.comment,32767) as comment',
    'CAST(r.userId as char) as userId',
    "DATE_FORMAT(r.ts, '%Y-%m-%dT%H:%i:%sZ') as ts",
    "DATE_FORMAT(r.touchTs, '%Y-%m-%dT%H:%i:%sZ') as touchTs",
    `JSON_OBJECT(
      'label', status.api,
      'text', r.statusText,
      'userId', CAST(r.statusUserId as char),
      'ts', DATE_FORMAT(r.statusTs, '%Y-%m-%dT%TZ')
    ) as status`,
    'r.metadata'
  ]
  const joins = [
    'review r',
    'inner join enabled_asset a on r.assetId = a.assetId',
    'inner join enabled_collection c on c.collectionId = a.collectionId',
    'left join result on r.resultId = result.resultId',
    'left join status on r.statusId = status.statusId',
  ]

  let groupBy
  if (includeHistory) {
    columns.push(`
    (select
      coalesce(
        (select json_arrayagg(
              json_object(
                'ts' , DATE_FORMAT(rh.ts, '%Y-%m-%dT%H:%i:%sZ'),
                'ruleId', rh.ruleId,
                'result', result.api,
                'resultEngine', CASE WHEN rh.resultEngine = 0 THEN NULL ELSE rh.resultEngine END,
                'detail', LEFT(rh.detail,32767),
                'comment', LEFT(rh.comment,32767),
                'userId', CAST(rh.userId as char),
                'status', JSON_OBJECT(
                  'label', status.api,
                  'text', rh.statusText,
                  'userId', CAST(rh.statusUserId as char),
                  'ts', DATE_FORMAT(rh.statusTs, '%Y-%m-%dT%TZ')
                ),
                'touchTs', DATE_FORMAT(rh.touchTs, '%Y-%m-%dT%TZ')
              )
            )
          FROM
            review_history rh
            left join result on rh.resultId = result.resultId 
            left join status on rh.statusId = status.statusId 
          where
            rh.reviewId = r.reviewId),
        json_array()
      )
    ) as "history"`)
    groupBy = [
      'r.assetId',
      'r.ruleId',
      'r.resultId',
      'result.api',
      'r.resultEngine',
      'r.detail',
      'r.comment',
      'status.api',
      'r.userId',
      'r.ts',
      'r.statusText',
      'r.statusUserId',
      'r.statusTs',
      'r.metadata',
      'r.reviewId',
    ]
  }

  const sql = dbUtils.makeQueryString({columns, joins, groupBy})
  let [rows] = await dbUtils.pool.query(sql)
  return (rows)
}


/**
 * Delete a Review
 *
 * reviewId Integer A path parameter that indentifies a Review
 * projection List Additional properties to include in the response.  (optional)
 * returns ReviewProjected
 **/
exports.deleteReviewByAssetRule = async function({assetId, ruleId, projections, grant, svcStatus = {}}) {
  let connection
  try {
    let binds = {
      assetId,
      ruleId
    }

    let rows = await _this.getReviews({projections, filter: binds, grant})

    binds = [assetId, ruleId]
    
    connection = await dbUtils.pool.getConnection()
    async function transaction () {
      await connection.query('START TRANSACTION')
      // Locking the asset record first serializes this delete with the other Review
      // and STIG assignment writes for the Asset, which all begin the same way.
      await connection.query(`SELECT assetId FROM asset WHERE assetId = ? FOR UPDATE`, [assetId])
      let sqlDelete = `DELETE review 
        FROM review
        LEFT JOIN rule_version_check_digest rvcd
        ON (rvcd.version = review.version and rvcd.checkDigest = review.checkDigest)
        WHERE review.assetId = ? AND rvcd.ruleId = ?`
      await connection.query(sqlDelete, binds)
      await dbUtils.updateStatsByAsset(connection, assetId)
      await connection.commit()
    }
    await dbUtils.retryOnDeadlock(transaction, svcStatus)
    return (rows[0])
  }
  catch (err) {
    if (typeof connection !== 'undefined') {
      await connection.rollback()
    }    
    throw (err) ;
  }
  finally {
    if (typeof connection !== 'undefined') {
      await connection.release()
    }
  }

}

exports.putReviewsByAsset = async function ({
  collectionId, 
  assetId,
  reviews,
  userId,
  grant,
  svcStatus
  }) {
  let connection
  const sqlCreateTableValidatedReview = `
CREATE TEMPORARY TABLE IF NOT EXISTS tt_validated_review (
  INDEX idx_reviewId (reviewId),
  INDEX idx_error (error),
  PRIMARY KEY (ruleId),
  UNIQUE KEY (\`version\`, checkDigest)
)
REPLACE WITH ${dbUtils.cteAclEffective({grantIds: grant.grantIds})},
cteCollectionSetting AS (
SELECT 
  c.settings->>"$.fields.detail.required" AS detailRequired,
  c.settings->>"$.fields.comment.required" AS commentRequired,
  c.settings->>"$.status.canAccept" AS collectionCanAccept,
  CASE WHEN c.settings->>"$.status.canAccept" = 'true' AND c.settings->>"$.status.minAcceptGrant" <= @roleId
    THEN 'true'
    ELSE 'false'
  END AS userCanAccept,
  c.settings->>"$.status.resetCriteria" AS resetCriteria,
  c.settings->>"$.history.maxReviews" AS maxReviews
FROM
  enabled_collection c
WHERE
  c.collectionId = @collectionId
),
cteIncoming AS (
SELECT
  jt.ruleId,
  result.resultId,
  TRIM(jt.detail) as detail,
  TRIM(jt.comment) as comment,
  jt.resultEngine,
  jt.metadata,
  coalesce(statuslabel.statusId, statusraw.statusId) as statusId,
  jt.statusText
FROM
  JSON_TABLE(
    @reviews,
    "$[*]"
    COLUMNS(
    ruleId VARCHAR(45) PATH "$.ruleId",
    result VARCHAR(255) PATH "$.result",
    detail MEDIUMTEXT PATH "$.detail" NULL ON EMPTY,
    comment MEDIUMTEXT PATH "$.comment",
    resultEngine JSON PATH "$.resultEngine",
    metadata JSON PATH "$.metadata",
    statusRaw VARCHAR(255) PATH "$.status",
    statusLabel VARCHAR(255) PATH "$.status.label",
    statusText VARCHAR(511) PATH "$.status.text"
    )
  ) AS jt
  left join result on (jt.result = result.api)
  left join \`status\` statusraw on (jt.statusRaw = statusraw.api)
  left join \`status\` statuslabel on (jt.statusLabel = statuslabel.api)
),
cteGrant AS (
select
  distinct rgr.ruleId 
from 
  enabled_asset a
  left join stig_asset_map sa using (assetId)
  ${grant.roleId === 1 ? 'inner' : 'left'} join cteAclEffective cae on sa.saId = cae.saId
  left join revision rev on sa.benchmarkId = rev.benchmarkId
  left join rev_group_rule_map rgr using (revId)
where
  a.assetId = @assetId
  and a.collectionId = @collectionId
  and coalesce(cae.access, 'rw') = 'rw'
),
cteCandidate AS (
select
  CASE WHEN cteGrant.ruleId is not null then 1 else null end as granted,
  review.reviewId,
  @assetId as assetId,
  cteIncoming.ruleId,
  rvcd.version,
  rvcd.checkDigest,
  
  COALESCE(cteIncoming.resultId, review.resultId) as resultId,
  COALESCE(cteIncoming.detail, review.detail, '') as detail,
  COALESCE(cteIncoming.comment, review.comment, '') as comment,
  COALESCE(cteIncoming.metadata, review.metadata, '{}') as metadata,
  
  CASE WHEN cteIncoming.resultEngine != 0 -- resultEngine present
    THEN cteIncoming.resultEngine
    ELSE
      CASE WHEN cteIncoming.resultId is null -- result absent, patch only
        THEN review.resultEngine
        ELSE NULL
      END
  END as resultEngine,
  
  CASE WHEN cteIncoming.statusId is not null
    THEN cteIncoming.statusId
    ELSE
      CASE WHEN review.reviewId is null
          or (rChangedResult.reviewId is not null and cteCollectionSetting.resetCriteria = 'result')
          or (rChangedAny.reviewId is not null and cteCollectionSetting.resetCriteria = 'any')
        THEN 0
        ELSE review.statusId
      END
  END as statusId,
  
  CASE WHEN cteIncoming.statusId is not null or review.reviewId is null
    THEN cteIncoming.statusText
    ELSE
      CASE WHEN (cteCollectionSetting.resetCriteria = 'result' and rChangedResult.reviewId is not null)
          or (cteCollectionSetting.resetCriteria = 'any' and rChangedAny.reviewId is not null)
        THEN 'Review change triggered status update'
        ELSE review.statusText
      END
  END as statusText,
  
  CASE WHEN cteIncoming.statusId is not null -- request contains a status
      or review.reviewId is null -- no existing review
      or (cteCollectionSetting.resetCriteria = 'result' and rChangedResult.reviewId is not null) -- status meets criteria for resetting
      or (cteCollectionSetting.resetCriteria = 'any' and rChangedAny.reviewId is not null) -- status meets criteria for resetting
    THEN @utcTimestamp -- now
    ELSE review.statusTs -- saved time
  END as statusTs,
  
  CASE WHEN cteIncoming.statusId is not null -- request contains a status
      or review.reviewId is null -- no existing review
      or (cteCollectionSetting.resetCriteria = 'result' and rChangedResult.reviewId is not null) -- status meets criteria for resetting
      or (cteCollectionSetting.resetCriteria = 'any' and rChangedAny.reviewId is not null) -- status meets criteria for resetting
    THEN @userId -- this user
    ELSE review.statusUserId -- saved user
  END as statusUserId,
  
  CASE WHEN review.reviewId is null -- no existing review
      or cteIncoming.resultId is not null -- patch request contains result
      or cteIncoming.detail is not null -- patch request contains detail
      or cteIncoming.comment is not null -- patch request contains comment
    THEN @userId  -- this user
    ELSE review.userId -- saved user
  END as userId,

  CASE WHEN review.reviewId is null -- no existing review
      or cteIncoming.resultId is not null -- patch request contains result
      or cteIncoming.detail is not null -- patch request contains detail
      or cteIncoming.comment is not null -- patch request contains comment
    THEN @utcTimestamp -- now
    ELSE review.ts -- saved time
  END as ts
from
  cteIncoming
  LEFT JOIN cteGrant on cteIncoming.ruleId = cteGrant.ruleId
  LEFT JOIN rule_version_check_digest rvcd on cteGrant.ruleId = rvcd.ruleId
  LEFT JOIN review on (@assetId = review.assetId and rvcd.version = review.version and rvcd.checkDigest = review.checkDigest)
  LEFT JOIN cteCollectionSetting on true
  LEFT JOIN review rChangedResult on (
  review.reviewId = rChangedResult.reviewId
    and rChangedResult.statusId != 0
    and cteIncoming.resultId != rChangedResult.resultId
  )
  LEFT JOIN review rChangedAny on (
    review.reviewId = rChangedAny.reviewId
    and rChangedAny.statusId != 0
    and (rChangedAny.resultId != cteIncoming.resultId or rChangedAny.detail != cteIncoming.detail or rChangedAny.comment != cteIncoming.comment)
  )
)
select
  CASE WHEN cteCandidate.granted IS NULL
    THEN 
      'no grant for this asset/ruleId'
    ELSE
      CASE WHEN cteCandidate.statusId > 0 -- submitted, rejected, accepted
        THEN
          CASE WHEN (cteCollectionSetting.collectionCanAccept = 'false' and cteCandidate.statusId IN (2,3))
            THEN
              'status = accepted, rejected not allowed for this Collection'
            ELSE
              CASE WHEN (cteCollectionSetting.userCanAccept = 'false' and cteCandidate.statusId IN (2,3))
                THEN
                  'status = accepted, rejected not allowed for this User'
                ELSE
                  CASE WHEN (cteCandidate.resultId NOT IN (2,3,4))
                    THEN
                      'status is not allowed for the result'
                    ELSE
                      CASE WHEN (cteCollectionSetting.detailRequired = 'always' AND cteCandidate.detail = '')
                        THEN 
                          'empty detail is not allowed for status = submitted, accepted, rejected'
                        ELSE
                          CASE WHEN (cteCollectionSetting.commentRequired = 'always' AND cteCandidate.comment = '')
                            THEN 
                              'empty comment is not allowed for status = submitted, accepted, rejected'
                            ELSE
                              CASE WHEN cteCandidate.resultId = 4 -- fail
                                THEN
                                  CASE WHEN (cteCollectionSetting.detailRequired = 'findings' AND cteCandidate.detail = '')
                                    THEN 
                                      'result = fail and empty detail not allowed for status = submitted, accepted, rejected'
                                    ELSE
                                      CASE WHEN (cteCollectionSetting.commentRequired = 'findings' AND cteCandidate.comment = '')
                                        THEN 
                                          'result = fail and empty comment not allowed for status = submitted, accepted, rejected'
                                      END
                                  END
                              END
                          END
                      END
                  END
              END
          END
      END
  END as error,
  cteCandidate.reviewId, 
  cteCandidate.assetId, 
  cteCandidate.ruleId, 
  cteCandidate.version,
  cteCandidate.checkDigest,
  cteCandidate.resultId, 
  cteCandidate.detail, 
  cteCandidate.comment, 
  cteCandidate.resultEngine, 
  cteCandidate.metadata, 
  cteCandidate.statusId, 
  cteCandidate.statusText,
  cteCandidate.statusUserId,
  cteCandidate.statusTs,
  cteCandidate.userId,
  cteCandidate.ts
from
  cteCandidate
  LEFT JOIN cteCollectionSetting on true`
  const sqlHistoryPrune = `
with historyRecs AS (
  select
    rh.historyId,
    ROW_NUMBER() OVER (PARTITION BY r.assetId, r.version, r.checkDigest ORDER BY rh.historyId DESC) as rowNum
  from
    review_history rh
    left join review r using (reviewId)
  where
    reviewId IN (SELECT reviewId from tt_validated_review where error is null and reviewId is not null)
)
select
  historyRecs.historyId
from
  historyRecs
where
  historyRecs.rowNum > (select c.settings->>"$.history.maxReviews" FROM enabled_collection c where collectionId = @collectionId) - 1
`
  const sqlHistory = `  
INSERT INTO review_history (
  reviewId,
  ruleId,
  resultId,
  detail,
  comment,
  autoResult,
  ts,
  userId,
  statusText,
  statusUserId,
  statusTs,
  statusId,
  touchTs,
  resultEngine
) SELECT 
    reviewId,
    ruleId,
    resultId,
    LEFT(detail,32767) as detail,
    LEFT(comment,32767) as comment,
    autoResult,
    ts,
    userId,
    statusText,
    statusUserId,
    statusTs,
    statusId,
    touchTs,
    CASE WHEN resultEngine = 0 THEN NULL ELSE resultEngine END
  FROM
    review 
  WHERE
    reviewId IN (SELECT reviewId from tt_validated_review where error is null and reviewId is not null)
  FOR UPDATE
`
  const sqlUpdateReviews = `
update
  review r
  inner join tt_validated_review vr on (r.reviewId = vr.reviewId and vr.error is null)
set
  r.ruleId = vr.ruleId,
  r.resultId = vr.resultId,
  r.resultEngine = vr.resultEngine,
  r.detail = vr.detail,
  r.comment = vr.comment,
  r.metadata = vr.metadata,
  r.statusId = vr.statusId,
  r.statusText = vr.statusText,
  r.statusUserId = vr.statusUserId,
  r.statusTs = vr.statusTs,
  r.userId = vr.userId,
  r.ts = vr.ts
`
  const sqlInsertReviews = `
insert into review (
  assetId,
  ruleId,
  \`version\`,
  checkDigest,
  resultId,
  resultEngine,
  detail,
  comment,
  metadata,
  statusId,
  statusText,
  statusUserId,
  statusTs,
  userId,
  ts)
select 
  assetId,
  ruleId,
  \`version\`,
  checkDigest,
  resultId,
  resultEngine,
  detail,
  comment,
  metadata,
  statusId,
  statusText,
  statusUserId,
  statusTs,
  userId,
  ts
from
  tt_validated_review vr
where
  error is null and reviewId is null 
`
  const sqlInsertedSinceValidation = `
select
  vr.ruleId
from
  tt_validated_review vr
  inner join review r on (r.assetId = vr.assetId and r.version = vr.version and r.checkDigest = vr.checkDigest)
where
  vr.error is null and vr.reviewId is null
`
  try {
    connection = await dbUtils.pool.getConnection()
    
    const sqlSetVariables = `set @collectionId = ?, @assetId = ?, @userId = ?, @roleId = ?, @reviews = ?, @utcTimestamp = UTC_TIMESTAMP()`
    await connection.query(sqlSetVariables, [parseInt(collectionId), parseInt(assetId), parseInt(userId), grant.roleId, JSON.stringify(reviews)])
    const [settings] = await connection.query(`select c.settings->>"$.history.maxReviews" as maxReviews FROM enabled_collection c where collectionId = @collectionId`)
    const historyMaxReviews = settings[0].maxReviews
    // READ COMMITTED so validation locks none of the rows it reads. At the default
    // level it would block, and deadlock with, concurrent writes to those rows.
    await queryReadCommitted(connection, sqlCreateTableValidatedReview)
    let [counts] = await connection.query(`select
    coalesce(sum(case when error is not null then 1 else 0 end),0) as failedValidations,
    coalesce(sum(case when error is null and reviewId is null then 1 else 0 end),0) as inserts,
    coalesce(sum(case when error is null and reviewId is not null then 1 else 0 end),0) as updates
    from tt_validated_review`)
    let validationErrors = []
    if (counts[0].failedValidations) {
      ;[validationErrors] = await connection.query('select ruleId, error as reason from tt_validated_review where error is not null LIMIT 50')
    }

    let inserted = 0
    async function transaction () {
      await connection.query('START TRANSACTION')
      // Locking the asset record serializes Review writes for the Asset. Concurrent
      // posts for one Asset otherwise deadlock each other when they update its stats.
      await connection.query(`SELECT assetId FROM asset WHERE assetId = @assetId FOR UPDATE`)
      // Validation ran before this transaction, so another request might since have
      // inserted a Review that validation planned as an insert. The table has no
      // unique key to refuse a second one, so those Reviews are found here and left
      // out of the insert. A request that inserted a Review for this Asset had
      // committed before the Asset lock was granted, and this is the first plain read
      // of the transaction, so it sees that Review. The check is not a NOT EXISTS on
      // the insert because there it is a locking read, and the gap locks it holds on
      // review deadlock concurrent posts to other Assets.
      let insertedSinceValidation = []
      if (counts[0].inserts) {
        ;[insertedSinceValidation] = await connection.query(sqlInsertedSinceValidation)
      }
      if (counts[0].updates) {
        // The history records to prune are read without locks and deleted by primary key.
        // Pruning in one statement holds gap locks on review_history that deadlock
        // concurrent posts when they insert history.
        const [prunable] = await connection.query(sqlHistoryPrune)
        await dbUtils.deleteReviewHistoryByIds(connection, prunable.map(row => row.historyId))
        if (historyMaxReviews !== 0) {
          await connection.query(sqlHistory)
        }
        await connection.query(sqlUpdateReviews) 
      }
      if (counts[0].inserts) {
        const [resultInsert] = insertedSinceValidation.length
          ? await connection.query(`${sqlInsertReviews} and ruleId not in ?`, [[insertedSinceValidation.map(row => row.ruleId)]])
          : await connection.query(sqlInsertReviews)
        inserted = resultInsert.affectedRows
      }
      await dbUtils.updateStatsByAsset(connection, assetId)
      await connection.commit()
    }
    await dbUtils.retryOnDeadlock(transaction, svcStatus)

    return {
      rejected: validationErrors,
      affected: {
        updated: counts[0].updates,
        inserted
      }
    }
  }
  catch (err) {
    if (typeof connection !== 'undefined') {
      await connection.rollback()
    }    
    throw err
  }
  finally {
    if (typeof connection !== 'undefined') {
      await connection.query('DROP TEMPORARY TABLE IF EXISTS tt_validated_review')
      await connection.release()
    }
  }
}

// Returns a Boolean
exports.checkRuleByAssetUser = async function ({ruleId, assetId, collectionId, grant, checkWritable}) {
  const binds = []
  let sql = `with ${dbUtils.cteAclEffective({grantIds: grant.grantIds})}
    select
      rgr.ruleId 
    from 
      enabled_asset a
      left join stig_asset_map sa using (assetId)
      ${grant.roleId === 1 ? 'inner' : 'left'} join cteAclEffective cae on sa.saId = cae.saId
      left join revision rev on sa.benchmarkId = rev.benchmarkId
      left join rev_group_rule_map rgr using (revId)
    where 
      a.assetId = ?
      and rgr.ruleId = ?
      ${checkWritable ? "and coalesce(cae.access, 'rw') = 'rw'" : ''}
      ${collectionId ? "and a.collectionId = ?" : ''}`
  binds.push(assetId, ruleId, collectionId)   
  let [rows] = await dbUtils.pool.query(sql, binds)
  return rows.length > 0
}

exports.getReviewMetadataKeys = async function ( assetId, ruleId ) {
  const binds = []
  let sql = `
    select
      JSON_KEYS(metadata) as keyArray
    from 
      review r
      left join rule_version_check_digest rvcd on (r.version = rvcd.version and r.checkDigest = rvcd.checkDigest)
    where 
      r.assetId = ?
      and rvcd.ruleId = ?`
  binds.push(assetId, ruleId)
  let [rows] = await dbUtils.pool.query(sql, binds)
  return rows.length > 0 ? rows[0].keyArray : []
}

exports.getReviewMetadata = async function ( assetId, ruleId ) {
    const binds = []
    let sql = `
      select
        metadata 
      from 
        review r
        left join rule_version_check_digest rvcd on (r.version = rvcd.version and r.checkDigest = rvcd.checkDigest)
      where 
        r.assetId = ?
        and rvcd.ruleId = ?`
    binds.push(assetId, ruleId)
    let [rows] = await dbUtils.pool.query(sql, binds)
    return rows.length > 0 ? rows[0].metadata : {}
}

exports.patchReviewMetadata = async function ( assetId, ruleId, metadata ) {
  const binds = []
  let sql = `
    update
      review
      left join rule_version_check_digest rvcd on (review.version = rvcd.version and review.checkDigest = rvcd.checkDigest)
    set 
      review.metadata = JSON_MERGE_PATCH(metadata, ?)
    where 
      review.assetId = ?
      and rvcd.ruleId = ?`
  binds.push(JSON.stringify(metadata), assetId, ruleId)
  await dbUtils.pool.query(sql, binds)
  return true
}

exports.putReviewMetadata = async function ( assetId, ruleId, metadata ) {
  const binds = []
  let sql = `
    update
      review
      left join rule_version_check_digest rvcd on (review.version = rvcd.version and review.checkDigest = rvcd.checkDigest)
    set 
      review.metadata = ?
    where 
      review.assetId = ?
      and rvcd.ruleId = ?`
  binds.push(JSON.stringify(metadata), assetId, ruleId)
  await dbUtils.pool.query(sql, binds)
  return true
}

exports.getReviewMetadataValue = async function ( assetId, ruleId, key ) {
  const binds = []
  let sql = `
    select
      JSON_EXTRACT(metadata, ?) as value
    from 
      review r
      left join rule_version_check_digest rvcd on (r.version = rvcd.version and r.checkDigest = rvcd.checkDigest)
    where 
      r.assetId = ?
      and rvcd.ruleId = ?`
  binds.push(`$."${key}"`, assetId, ruleId)
  let [rows] = await dbUtils.pool.query(sql, binds)
  return rows.length > 0 ? rows[0].value : ""
}

exports.putReviewMetadataValue = async function ( assetId, ruleId, key, value ) {
  const binds = []
  let sql = `
    update
      review
      left join rule_version_check_digest rvcd on (review.version = rvcd.version and review.checkDigest = rvcd.checkDigest)
    set 
      review.metadata = JSON_SET(metadata, ?, ?)
    where 
      review.assetId = ?
      and rvcd.ruleId = ?`
  binds.push(`$."${key}"`, value, assetId, ruleId)
  let [rows] = await dbUtils.pool.query(sql, binds)
  return rows.length > 0 ? rows[0].value : ""
}

exports.deleteReviewMetadataKey = async function ( assetId, ruleId, key ) {
  const binds = []
  let sql = `
    update
      review
      left join rule_version_check_digest rvcd on (review.version = rvcd.version and review.checkDigest = rvcd.checkDigest)
    set 
      review.metadata = JSON_REMOVE(metadata, ?)
    where 
      review.assetId = ?
      and rvcd.ruleId = ?`
binds.push(`$."${key}"`, assetId, ruleId)
  let [rows] = await dbUtils.pool.query(sql, binds)
  return rows.length > 0 ? rows[0].value : ""
}
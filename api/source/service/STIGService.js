'use strict';
const dbUtils = require('./utils')
const {createHash} = require('node:crypto')

const _this = this

function cteStigCollection ({elevate = false, unrestrictedCollectionIds = [], hasRestrictions = true}) {
  const columns = [
    'sa.benchmarkId',
    `cast(concat('[', group_concat(distinct concat('"',a.collectionId,'"')),']') as json) as collectionIds`
  ]
  const joins = [
    'stig_asset_map sa',
    'inner join enabled_asset a on a.assetId=sa.assetId',
    'inner join enabled_collection c on c.collectionId=a.collectionId'
  ]
  const predicates = {
    statements: [],
    binds: []
  }
  const groupBy = ['sa.benchmarkId']

  if (!elevate) {
    const statements = []
    if (hasRestrictions) {
      joins.push('left join cteAclEffective cae on sa.saId = cae.saId')
      statements.push('cae.saId is not null')
    }
    if (unrestrictedCollectionIds.length) {
      statements.push('c.collectionId in (?)')
      predicates.binds.push(unrestrictedCollectionIds)
    }
    // no grants means no Collections
    predicates.statements.push(statements.length ? statements.join(' OR ') : 'false')
  }

  const sql = dbUtils.makeQueryString({columns, joins, predicates, groupBy, format: true})
  return `cte_stig_collection as (${sql})`
}

function cteRevCollection({elevate = false, unrestrictedCollectionIds = [], hasRestrictions = true}) {
  const columns = [
    'r.revId',
    `cast(concat('[', group_concat(distinct concat('"',crm.collectionId,'"')),']') as json) as collectionIds`
  ]
  const joins = [
    'revision r',
    'inner join collection_rev_map crm using (revId)'
  ]
  const predicates = {
    statements: [],
    binds: []
  }
  const groupBy = ['r.revId']
  if (!elevate) {
    const statements = []
    if (hasRestrictions) {
      // the accessible Asset/STIG must be in the Collection that pinned the revision
      joins.push(
        'left join stig_asset_map sa on r.benchmarkId = sa.benchmarkId',
        'left join cteAclEffective cae on sa.saId = cae.saId and cae.collectionId = crm.collectionId'
      )
      statements.push('cae.saId is not null')
    }
    if (unrestrictedCollectionIds.length) {
      statements.push('crm.collectionId in (?)')
      predicates.binds.push(unrestrictedCollectionIds)
    }
    // no grants means no Collections
    predicates.statements.push(statements.length ? statements.join(' OR ') : 'false')
  }

  const sql = dbUtils.makeQueryString({columns, joins, predicates, groupBy, format: true})
  return `cte_rev_collection as (${sql})`
}

function parseGrants (grants, elevate = false) {
  const unrestrictedCollectionIds = []
  let requireCteAcls = false
  let requesterGrantIds = []
  if (!elevate) {
    for (const collectionId in grants) {
      if (grants[collectionId].roleId === 1) {
        requesterGrantIds.push(grants[collectionId].grantIds)
      }
      else {
        unrestrictedCollectionIds.push(collectionId)
      }
    }
    requesterGrantIds = requesterGrantIds.flat()
    requireCteAcls = !!requesterGrantIds.length
  }
  return {unrestrictedCollectionIds, requesterGrantIds, requireCteAcls }
}

/**
Generalized queries for STIGs
**/
exports.queryStigs = async function ({filter, projections, grants, elevate = false}) {

  const {
    unrestrictedCollectionIds, 
    requesterGrantIds, 
    requireCteAcls
  } = parseGrants(grants, elevate)

  const ctes = []
  if (requireCteAcls) {
    ctes.push(dbUtils.cteAclEffective({grantIds: requesterGrantIds}))
  }
  ctes.push(cteStigCollection({
    elevate,
    unrestrictedCollectionIds,
    hasRestrictions: !!requesterGrantIds.length
  }))

  // cte_stig is used for the base query (no projections)
  const cteStigColumns = [
    'b.benchmarkId',
    'b.title',
    `cr.status`,
    `cr.marking`, 
    `concat('V', cr.version, 'R', cr.release) as "lastRevisionStr"`,
    `date_format(cr.benchmarkDateSql,'%Y-%m-%d') as "lastRevisionDate"`,
    `cr.ruleCount`,
    `coalesce(sc.collectionIds,json_array()) as collectionIds`,
    `JSON_ARRAYAGG(concat('V',revision.version,'R',revision.release)) OVER (PARTITION BY b.benchmarkId ORDER BY revision.benchmarkDateSql DESC) as revisionStrs`,
    `ROW_NUMBER() OVER (PARTITION BY b.benchmarkId ORDER BY revision.benchmarkDateSql ASC) as rownum`
  ]
  const cteStigJoins = [
    'stig b',
    'left join current_rev cr on b.benchmarkId = cr.benchmarkId',
    'left join cte_stig_collection sc on b.benchmarkId = sc.benchmarkId',
    'left join revision on b.benchmarkId = revision.benchmarkId',
  ]

  // PREDICATES
  const cteStigPredicates = {
    statements: [],
    binds: []
  }
  if (filter.title) {
    cteStigPredicates.statements.push("b.title LIKE CONCAT('%',?,'%')")
    cteStigPredicates.binds.push( filter.title )
  }
  if (filter.benchmarkId) {
    cteStigPredicates.statements.push('b.benchmarkId = ?')
    cteStigPredicates.binds.push( filter.benchmarkId )
  }

  // Main query columns, can be modified by projections
  const columns = [
    'benchmarkId',
    'title',
    '`status`',
    'marking',
    `lastRevisionStr`,
    `lastRevisionDate`,
    `ruleCount`,
    `revisionStrs`,
    `collectionIds`,
  ]

  if (projections.includes('revisions')) {
    // add cte_rev_collection, add revision objects to cteStigColumns, add joins to cteStigJoins
    ctes.push(cteRevCollection({
      elevate,
      unrestrictedCollectionIds,
      hasRestrictions: !!requesterGrantIds.length
    }))
    cteStigColumns.push(`JSON_ARRAYAGG(
      json_object(
        "benchmarkId", revision.benchmarkId,
        "revisionStr", concat('V',revision.version,'R',revision.release),
        "version", cast(revision.version as char),
        "release", revision.release,
        "benchmarkDate", revision.benchmarkDateSql,
        "status", revision.status,
        "statusDate", revision.statusDate,
        "marking", revision.marking,
        "ruleCount", revision.ruleCount,
        "collectionIds", coalesce(rc.collectionIds,json_array())
      )) OVER (PARTITION BY b.benchmarkId ORDER BY revision.benchmarkDateSql DESC) as revisions`)
    cteStigJoins.push('left join cte_rev_collection rc on revision.revId = rc.revId')
    columns.push('revisions')
  }

  ctes.push(`cte_stig AS (${dbUtils.makeQueryString({columns:cteStigColumns, joins:cteStigJoins, predicates:cteStigPredicates, orderBy:['b.benchmarkId']})})`)

  // CONSTRUCT MAIN QUERY
  const joins = ['cte_stig']
  const predicates = {
    statements: ['rownum = 1'],
    binds: cteStigPredicates.binds
  }

  const sql = dbUtils.makeQueryString({ctes, columns, joins, predicates, format: true})

  const [rows] = await dbUtils.pool.query(sql)
  return (rows)
}


/**
Generalized queries for Groups
**/
exports.queryGroups = async function ( inProjection, inPredicates ) {
  let columns = [
    'rgr.groupId as "groupId"',
    'rgr.groupTitle as "title"',
  ]

  const orderBy = ['substring(rgr.groupId from 3) + 0']
  const groupBy = ['rgr.groupId', 'rgr.groupTitle']

  let joins
  let predicates = {
    statements: [],
    binds: []
  }
  
  predicates.statements.push('r.benchmarkId = ?')
  predicates.binds.push(inPredicates.benchmarkId)
  
  if (inPredicates.revisionStr != 'latest') {
    joins = ['revision r']
    const {version, release} = dbUtils.parseRevisionStr(inPredicates.revisionStr)
    predicates.statements.push('r.version = ?')
    predicates.binds.push(version)
    predicates.statements.push('r.release = ?')
    predicates.binds.push(release)
  } else {
    joins = ['current_rev r']
  }
  
  joins.push('inner join rev_group_rule_map rgr on r.revId = rgr.revId')

  if (inPredicates.groupId) {
    predicates.statements.push('rgr.groupId = ?')
    predicates.binds.push(inPredicates.groupId)
  }

  // PROJECTIONS
  if (inProjection?.includes('rules')) {
    columns.push(`json_arrayagg(json_object(
      'ruleId', rgr.ruleId, 
      'version', rgr.version, 
      'title', rgr.title, 
      'severity', rgr.severity)) as "rules"`)
  }

  // // CONSTRUCT MAIN QUERY
  const sql = dbUtils.makeQueryString({columns, joins, predicates, groupBy, orderBy})

  const [rows] = await dbUtils.pool.query(sql, predicates.binds)
  return (rows.length > 0 ? rows : null)
}


/**
Generalized queries for Rules associated with a STIG
For specific Rule, allow for projections with Check and Fixes
**/
exports.queryBenchmarkRules = async function ( benchmarkId, revisionStr, inProjection, inPredicates ) {
  let columns = [
    'rgr.ruleId',
    'rgr.title',
    'rgr.groupId',
    'rgr.groupTitle',
    'rgr.version',
    'rgr.severity'
  ]

  let groupBy = [
    'rgr.ruleId',
    'rgr.title',
    'rgr.groupId',
    'rgr.groupTitle',
    'rgr.version',
    'rgr.severity',
    'rgr.rgrId'
  ]

  const orderBy =  ['substring(rgr.ruleId from 4) + 0']

  let joins
  let predicates = {
    statements: [],
    binds: []
  }
  
  // PREDICATES
  predicates.statements.push('rev.benchmarkId = ?')
  predicates.binds.push(benchmarkId)
  
  if (revisionStr != 'latest') {
    joins = ['revision rev']
    const {version, release} = dbUtils.parseRevisionStr(revisionStr)
    predicates.statements.push('rev.version = ?')
    predicates.binds.push(version)
    predicates.statements.push('rev.release = ?')
    predicates.binds.push(release)
  } else {
    joins = ['current_rev rev']
  }
  
  if (inPredicates?.ruleId) {
    predicates.statements.push('rgr.ruleId = ?')
    predicates.binds.push(inPredicates.ruleId)
  }

  joins.push('left join rev_group_rule_map rgr using (revId)' )

  // PROJECTIONS
  if ( inProjection?.includes('detail') ) {
    columns.push(`json_object(
      'weight', rgr.weight,
      'vulnDiscussion', rgr.vulnDiscussion,
      'falsePositives', rgr.falsePositives,
      'falseNegatives', rgr.falseNegatives,
      'documentable', rgr.documentable,
      'mitigations', rgr.mitigations,
      'severityOverrideGuidance', rgr.severityOverrideGuidance,
      'potentialImpacts', rgr.potentialImpacts,
      'thirdPartyTools', rgr.thirdPartyTools,
      'mitigationControl', rgr.mitigationControl,
      'responsibility', rgr.responsibility
    ) as detail`)
    groupBy.push(
      'rgr.version',
      'rgr.weight',
      'rgr.vulnDiscussion',
      'rgr.falsePositives',
      'rgr.falseNegatives',
      'rgr.documentable',
      'rgr.mitigations',
      'rgr.severityOverrideGuidance',
      'rgr.potentialImpacts',
      'rgr.thirdPartyTools',
      'rgr.mitigationControl',
      'rgr.responsibility',
      'rgr.iacontrols'
    )
  }

  if ( inProjection?.includes('ccis') ) {
    columns.push(`(select 
      coalesce
      (
        (select json_arrayagg(
          json_object(
            'cci', rgrcc.cci,
            'apAcronym', cci.apAcronym,
            'definition',  cci.definition,
            'control', crm.parentControl
          )
        )
        from
          rev_group_rule_cci_map rgrcc
          inner join cci cci using (cci)
          left join cci_reference_map crm using (cci)
        where
          rgrcc.rgrId = rgr.rgrId
        ), 
        json_array()
      )
    ) as "ccis"`)
  }
  if ( inProjection?.includes('check') ) {
    joins.push('left join check_content cc on rgr.checkDigest = cc.digest' )
    columns.push(`json_object(
      'system', rgr.checkSystem,
      'content', cc.content) as \`check\``)
    }
  if ( inProjection?.includes('fix') ) {
    joins.push('left join fix_text ft on rgr.fixDigest = ft.digest' )
    columns.push(`json_object(
      'fixref', rgr.fixref,
      'text', ft.text) as fix`)
  }

  // // CONSTRUCT MAIN QUERY
  const sql = dbUtils.makeQueryString({columns, joins, predicates, groupBy, orderBy})

  const [rows] = await dbUtils.pool.query(sql, predicates.binds)
  return (rows)
}


/**
Generalized queries for a single Rule, optionally with Check and Fix
**/
exports.queryRules = async function ( ruleId, inProjection ) {
  let columns = [
    'rgr.ruleId',
    'rgr.version',
    'rgr.title',
    'rgr.severity',
    'rgr.groupId',
    'rgr.groupTitle'
  ]
  
  let groupBy = [
    "rgr.ruleId", 
    "rgr.version",
    "rgr.title",
    "rgr.severity",
    "rgr.groupId",
    "rgr.groupTitle"
  ]

  const orderBy = ['substring(rgr.ruleId from 4) + 0']

  let joins = [
    'rev_group_rule_map rgr'
  ]


  let predicates = {
    statements: [],
    binds: []
  }
  
  // PREDICATES
  predicates.statements.push('rgr.ruleId = ?')
  predicates.binds.push(ruleId)
  

  // PROJECTIONS
  if ( inProjection?.includes('detail') ) {
    columns.push(`json_object(
      'weight', any_value(rgr.weight),
      'vulnDiscussion', any_value(rgr.vulnDiscussion),
      'falsePositives', any_value(rgr.falsePositives),
      'falseNegatives', any_value(rgr.falseNegatives),
      'documentable', any_value(rgr.documentable),
      'mitigations', any_value(rgr.mitigations),
      'severityOverrideGuidance', any_value(rgr.severityOverrideGuidance),
      'potentialImpacts', any_value(rgr.potentialImpacts),
      'thirdPartyTools', any_value(rgr.thirdPartyTools),
      'mitigationControl', any_value(rgr.mitigationControl),
      'responsibility', any_value(rgr.responsibility)
    ) as detail`)
  }

  if ( inProjection?.includes('ccis') ) {
    columns.push(`CASE WHEN count(rgrcc.cci) = 0
    THEN json_array()
    ELSE CAST(CONCAT('[', GROUP_CONCAT(distinct json_object('cci', rgrcc.cci,'apAcronym',cci.apAcronym,'definition',cci.definition,'control',crm.parentControl)), ']') as json)
    END as ccis`)
    joins.push(
      'left join rev_group_rule_cci_map rgrcc using (rgrId)',
      'inner join cci using (cci)',
      'inner join cci_reference_map crm on cci.cci = crm.cci'
    )
  }

  if ( inProjection?.includes('check') ) {
    columns.push(`json_object('system', any_value(rgr.checkSystem),'content', any_value(cc.content)) as \`check\``)
    joins.push('left join check_content cc on rgr.checkDigest = cc.digest')
  }

  if ( inProjection?.includes('fix') ) {
    columns.push(`json_object('fixref', any_value(rgr.fixref),'text', any_value(ft.text)) as fix`)
    joins.push('left join fix_text ft on rgr.fixDigest = ft.digest')
  }
  
  if (inProjection?.includes('ruleIds')) {
    columns.push(`cast(concat('[', group_concat(distinct '"' , rvcd.ruleId , '"'), ']') as json) as ruleIds`)
    joins.push(
      'left join rule_version_check_digest rvcd on (rgr.version = rvcd.version and rgr.checkDigest = rvcd.checkDigest)',
    )
  }
    
  if (inProjection?.includes('stigs')) {
    columns.push(`cast(concat('[', group_concat(distinct json_object('benchmarkId',revision.benchmarkId,'revisionStr',revision.revisionStr)), ']') as json) as stigs`)
    joins.push('left join revision on rgr.revId = revision.revId')
  }
  
  // CONSTRUCT MAIN QUERY
  const sql = dbUtils.makeQueryString({columns, joins, predicates, groupBy, orderBy, format: true})

  const [rows] = await dbUtils.pool.query(sql)
  return (rows[0])
}


/**
 * Deletes the check_content, fix_text and rule_version_check_digest records that
 * no revision references. Call it after deleting a revision.
 *
 * A single DELETE ... WHERE NOT IN (subquery) examines every row of its table and
 * keeps each one locked until commit. On rule_version_check_digest that blocks the
 * stats update of every Review write. Instead, the candidates are read without
 * locks and the delete is a join driven by their keys, so each record is found by
 * key and only the deleted records are locked. A delete with WHERE key IN (list)
 * does not guarantee that: the optimizer can scan the table for a long list.
 *
 * Each delete checks again that its candidates are unreferenced, this time with a
 * locking read. Without that check, a revision imported by a concurrent request
 * after the candidates were read would lose the content it shares with them.
 * @param {PoolConnection} connection - The transaction connection.
 * @param {Object} [options]
 * @param {boolean} [options.ruleVersionCheckDigest=true] - false leaves rule_version_check_digest alone
 */
async function deleteUnreferencedRuleContent (connection, {ruleVersionCheckDigest = true} = {}) {
  const cleanups = [
    {
      sqlCandidates: `SELECT hex(digest) AS id FROM check_content WHERE digest NOT IN (select checkDigest from rev_group_rule_map)`,
      sqlDelete: `DELETE cc
        FROM
          JSON_TABLE(?, '$[*]' COLUMNS (digest CHAR(64) PATH '$')) ids
          straight_join check_content cc on cc.digest = UNHEX(ids.digest)
        WHERE
          cc.digest NOT IN (select checkDigest from rev_group_rule_map)`
    },
    {
      sqlCandidates: `SELECT hex(digest) AS id FROM fix_text WHERE digest NOT IN (select fixDigest from rev_group_rule_map)`,
      sqlDelete: `DELETE ft
        FROM
          JSON_TABLE(?, '$[*]' COLUMNS (digest CHAR(64) PATH '$')) ids
          straight_join fix_text ft on ft.digest = UNHEX(ids.digest)
        WHERE
          ft.digest NOT IN (select fixDigest from rev_group_rule_map)`
    }
  ]
  if (ruleVersionCheckDigest) {
    cleanups.push({
      sqlCandidates: `SELECT ruleId AS id FROM rule_version_check_digest WHERE ruleId NOT IN (select ruleId from rev_group_rule_map)`,
      sqlDelete: `DELETE rvcd
        FROM
          JSON_TABLE(?, '$[*]' COLUMNS (ruleId VARCHAR(255) COLLATE utf8mb4_0900_ai_ci PATH '$')) ids
          straight_join rule_version_check_digest rvcd on rvcd.ruleId = ids.ruleId
        WHERE
          rvcd.ruleId NOT IN (select ruleId from rev_group_rule_map)`
    })
  }
  for (const {sqlCandidates, sqlDelete} of cleanups) {
    const [candidates] = await connection.query(sqlCandidates)
    if (candidates.length) {
      await connection.query(sqlDelete, [JSON.stringify(candidates.map(row => row.id))])
    }
  }
}

exports.insertManualBenchmark = async function (b, clobber, svcStatus = {}) {

  let connection, readConnection
  try {
    const stats = {}
    let totalstart = process.hrtime() 

    const {ddl, dml} = queriesFromBenchmarkData(b) // defined below

    connection = await dbUtils.pool.getConnection()

    // check if this revision exists
    const [revision] = await connection.query('select revId from revision where `benchmarkId` = ? and `version` = ? and `release` = ?', [
      dml.revision.binds.benchmarkId,
      dml.revision.binds.version,
      dml.revision.binds.release
    ])
    const gExistingRevision = revision?.[0]?.revId
    if (gExistingRevision && !clobber) {
      return {
        benchmarkId: dml.revision.binds.benchmarkId,
        revisionStr: `V${dml.revision.binds.version}R${dml.revision.binds.release}`,
        marking: dml.revision.binds.marking,
        action: 'preserved'
      }
    }

    // create temporary tables outside the transaction
    for (const tempTable of Object.keys(ddl)) {
      await connection.query(ddl[tempTable].drop)
      await connection.query(ddl[tempTable].create)
    }

    // The transaction reads committed assignments on a second connection just before
    // it updates stats. That connection is taken from the pool now. Once the
    // transaction holds its locks, the requests waiting on them can hold every other
    // connection in the pool, and a request for one would wait behind them until they
    // time out.
    readConnection = await dbUtils.pool.getConnection()

    async function transaction() {
      let result, hrstart, hrend, action = 'inserted'
      const benchmarkId = dml.stig.binds.benchmarkId
      await connection.query('START TRANSACTION')

      // The benchmark's STIG assignments are locked first, by primary key. Review and
      // Asset writes lock stig_asset_map before they read default_rev and
      // rule_version_check_digest, which this transaction goes on to write. Taking
      // stig_asset_map first makes those writes wait for the import instead of
      // deadlocking with it. The assignments are read without locks. The locking
      // read is a join driven by their saIds, so it finds each record by primary key
      // and locks only that record. Locking them with WHERE benchmarkId = ?, or with
      // WHERE saId IN (list) when the optimizer chooses to scan, also locks the gaps
      // that new assignments are inserted into.
      const [assignments] = await connection.query(`SELECT saId FROM stig_asset_map WHERE benchmarkId = ? ORDER BY saId`, [benchmarkId])
      if (assignments.length) {
        await connection.query(`
          SELECT sa.saId
          FROM
            JSON_TABLE(?, '$[*]' COLUMNS (saId INT PATH '$')) ids
            straight_join stig_asset_map sa on sa.saId = ids.saId
          FOR UPDATE OF sa`, [JSON.stringify(assignments.map(row => row.saId))])
      }

      // purge any exitsing records for this revision so we can replace
      if (gExistingRevision) {
        hrstart = process.hrtime()
        await connection.query('DELETE FROM revision WHERE revId = ?', [gExistingRevision])
        // rule_version_check_digest is left to the upsert below
        await deleteUnreferencedRuleContent(connection, {ruleVersionCheckDigest: false})
        hrend = process.hrtime(hrstart)
        stats.delRev = `${hrend[0]}s  ${hrend[1] / 1000000}ms`
        action = 'replaced'
      }

      // insert new records for this revision
      const queryOrder = [
        'stig',
        'revision',
        'tempRuleCci',
        'checkContent',
        'fixText',
        'revGroupRuleMap',
        'revGroupRuleCciMap',
        'ruleVersionCheckDigest'
      ]

      for (const query of queryOrder) {
        hrstart = process.hrtime()
        if (Array.isArray(dml[query].binds)) {
          if (dml[query].binds.length === 0) { continue }
          ;[result] = await connection.query(dml[query].sql, [dml[query].binds])
        }
        else {
          ;[result] = await connection.query({sql: dml[query].sql, namedPlaceholders: true}, dml[query].binds)
        }
        hrend = process.hrtime(hrstart)
        stats[query] = `${result.affectedRows} in ${hrend[0]}s  ${hrend[1] / 1000000}ms`
      }

      // Update current_rev
      hrstart = process.hrtime()
      let sqlDeleteCurrentRev = 'DELETE from current_rev where benchmarkId = ?'
      let sqlUpdateCurrentRev = `INSERT INTO current_rev (
        revId,
        benchmarkId,
        \`version\`, 
        \`release\`, 
        benchmarkDate,
        benchmarkDateSql,
        status,
        statusDate,
        marking,
        description,
        active,
        groupCount,
        lowCount,
        mediumCount,
        highCount,
        checkCount,
        fixCount)
        SELECT 
          revId,
          benchmarkId,
          \`version\`,
          \`release\`,
          benchmarkDate,
          benchmarkDateSql,
          status,
          statusDate,
          marking,
          description,
          active,
          groupCount,
          lowCount,
          mediumCount,
          highCount,
          checkCount,
          fixCount
        FROM
          v_current_rev
        WHERE
          v_current_rev.benchmarkId = ?`
      await connection.query(sqlDeleteCurrentRev, [benchmarkId])
      await connection.query(sqlUpdateCurrentRev, [benchmarkId])
      hrend = process.hrtime(hrstart)
      stats.current_rev = `${hrend[0]}s  ${hrend[1] / 1000000}ms`

      // Stats
      hrstart = process.hrtime()
      await dbUtils.updateDefaultRev(connection, { benchmarkId })
      // Stats are calculated from the rules of a Collection's default revision, so
      // the import changes them only where the default revision is now the one just
      // imported: Collections pinned to it, and unpinned Collections when it is the
      // current revision. A pin survives the import because the revId of a
      // revision is derived from its benchmarkId, version and release. Elsewhere the
      // default revision and its rules are as they were, and recalculating would
      // only hold the locks longer.
      const [affected] = await connection.query(`SELECT collectionId FROM default_rev WHERE benchmarkId = ? and revId = ?`, [benchmarkId, dml.revision.binds.revId])
      if (affected.length) {
        // The assignments are read again, on the second connection, because this
        // transaction cannot see an assignment committed after its own first read.
        // Such an assignment had its stats calculated against the previous default
        // revision. One that commits after this read was held up by the current_rev
        // and default_rev locks taken above, so its stats are calculated against the
        // new one.
        const [committedAssignments] = await readConnection.query(`
          SELECT sa.saId
          FROM stig_asset_map sa
            inner join asset a on a.assetId = sa.assetId
          WHERE sa.benchmarkId = ? and a.collectionId IN ?
          ORDER BY sa.saId`, [benchmarkId, [affected.map(row => row.collectionId)]])
        await dbUtils.updateStatsBySaIds(connection, committedAssignments.map(row => row.saId))
      }
      hrend = process.hrtime(hrstart)
      stats.statistics = `${hrend[0]}s  ${hrend[1] / 1000000}ms`

      await connection.commit()
      hrend = process.hrtime(totalstart)
      stats.totalTime = `Completed in ${hrend[0]}s  ${hrend[1] / 1000000}ms`

      return {
        benchmarkId: dml.revision.binds.benchmarkId,
        revisionStr: `V${dml.revision.binds.version}R${dml.revision.binds.release}`,
        marking: dml.revision.binds.marking,
        action
      }
    }
    return await dbUtils.retryOnDeadlock(transaction, svcStatus)
  }
  catch (err) {
    if (typeof connection !== 'undefined') {
      await connection.rollback()
    }
    throw err
  }
  finally {
    if (typeof readConnection !== 'undefined') {
      await readConnection.release()
    }
    if (typeof connection !== 'undefined') {
      await connection.release()
    }
  }

}

function queriesFromBenchmarkData(b) {
  const tempFlag = true
  const ddl = {
    tempRuleCci: {
      drop: 'drop table if exists temp_rule_cci',
      create: `CREATE${tempFlag ? ' TEMPORARY' : ''} TABLE temp_rule_cci (
        ruleId varchar(255) NOT NULL,
        cci varchar(20))`
    }
  }
  const dml = {
    stig: {
      sql: "insert into stig (title, benchmarkId) VALUES (:title, :benchmarkId) as new on duplicate key update stig.title = new.title"
    },
    revision: {
      sql: `insert into revision (
revId, 
benchmarkId, 
\`version\`, 
\`release\`, 
benchmarkDate, 
benchmarkDateSql, 
status, 
statusDate,
marking, 
description,
groupCount,
checkCount,
fixCount,
lowCount,
mediumCount,
highCount
) VALUES (
:revId, 
:benchmarkId, 
:version, 
:release, 
:benchmarkDate, 
STR_TO_DATE(:benchmarkDateSql, '%Y-%m-%d'),
:status, 
:statusDate,
:marking,
:description,
:groupCount,
:checkCount,
:fixCount,
:lowCount,
:mediumCount,
:highCount)`,
    },
    checkContent: {
      sql: `insert ignore into check_content (content) VALUES ?`,
      binds: []
    },
    fixText: {
      sql: `insert ignore into fix_text (\`text\`) VALUES ?`,
      binds: []
    },
    tempRuleCci: {
      sql: `insert ignore into temp_rule_cci (ruleId, cci) VALUES ?`,
      binds: []
    },
    revGroupRuleMap: {
      sql: `INSERT INTO rev_group_rule_map (
        revId,
        groupId, groupTitle, groupSeverity,
        ruleId, \`version\`, title, severity, weight, vulnDiscussion, 
        falsePositives, falseNegatives, documentable, mitigations, 
        severityOverrideGuidance, potentialImpacts, thirdPartyTools, mitigationControl,
        responsibility, iaControls, checkSystem, checkDigest, fixref, fixDigest)
        VALUES ?`,
      binds: []
    },
    revGroupRuleCciMap: {
      sql: `INSERT IGNORE INTO rev_group_rule_cci_map (rgrId, cci)
        SELECT 
          rgr.rgrId,
          tt.cci
        FROM
          rev_group_rule_map rgr
          inner join temp_rule_cci tt using (ruleId)
        WHERE 
          rgr.revId = :revId`
    },
    ruleVersionCheckDigest: {
      sql: `INSERT INTO rule_version_check_digest (ruleId, \`version\`, checkDigest)
      with currentRuleVersionCheckDigest as (
      select
        rgr.ruleId,
        rgr.version,
        rgr.checkDigest,
        rev.benchmarkDateSql,
        rev.revId,
        ROW_NUMBER() OVER (PARTITION BY rgr.ruleId ORDER BY rev.benchmarkDateSql DESC) as rowNum
      from
        rev_group_rule_map rgr
        left join revision rev using (revId)
      where
        rgr.checkDigest is not null
        and rev.benchmarkId = ?
      )
      select
        ruleId,
        \`version\`,
        checkDigest
      from
        currentRuleVersionCheckDigest crvcd 
      where
        rowNum = 1
      ON DUPLICATE KEY UPDATE
        \`version\`=crvcd.version,
        checkDigest=crvcd.checkDigest`,
      binds: []
    }
  }

  let { revision, ...benchmarkBinds } = b
  // QUERY: stig
  dml.stig.binds = benchmarkBinds
  delete dml.stig.binds.scap

  let { groups, ...revisionBinds } = revision
  delete revisionBinds.revisionStr
  revisionBinds.benchmarkId = benchmarkBinds.benchmarkId
  revisionBinds.revId = `${revisionBinds.benchmarkId}-${revisionBinds.version}-${revisionBinds.release}`
  revisionBinds.benchmarkDateSql = revisionBinds.benchmarkDate8601
  delete revisionBinds.benchmarkDate8601
  revisionBinds.lowCount = revisionBinds.mediumCount = revisionBinds.highCount = 0
  // QUERY: revision
  dml.revision.binds = revisionBinds

  let ruleCount = 0
  let checkCount = 0
  let fixCount = 0
  for (const group of groups) {
    let { rules, ...groupBinds } = group

    let groupSeverity
    for (const rule of rules) {
      ruleCount++
      let { checks, fixes, idents, ...ruleBinds } = rule
      // Group severity calculation
      if (!groupSeverity) {
        groupSeverity = ruleBinds.severity
      }
      else if (groupSeverity !== ruleBinds.severity) {
        groupSeverity = 'mixed'
      }
      checkCount += checks.length
      fixCount += fixes.length
      const checkSystem = checks.map( check => check.system).join(',')
      const checkContent = checks.map( check => check.content).join('\n\n-----AND-----\n\n')
      const checkDigest = createHash('sha256').update(checkContent).digest()
      const fixref = fixes.map( fix => fix.fixref).join(',')
      const fixText = fixes.map( fix => fix.text).join('\n\n-----AND-----\n\n')
      const fixDigest = createHash('sha256').update(fixText).digest()

      // QUERY: checkContent
      dml.checkContent.binds.push([checkContent])

      // QUERY: fixText
      dml.fixText.binds.push([fixText])
      
      // QUERY: revGroupRuleMap
      dml.revGroupRuleMap.binds.push([
        revisionBinds.revId,
        groupBinds.groupId,
        groupBinds.title,
        ruleBinds.severity, // groupSeverity hack
        ruleBinds.ruleId,
        ruleBinds.version,
        ruleBinds.title,
        ruleBinds.severity,
        ruleBinds.weight,
        ruleBinds.vulnDiscussion,
        ruleBinds.falsePositives,
        ruleBinds.falseNegatives,
        ruleBinds.documentable,
        ruleBinds.mitigations,
        ruleBinds.severityOverrideGuidance,
        ruleBinds.potentialImpacts,
        ruleBinds.thirdPartyTools,
        ruleBinds.mitigationControl,
        ruleBinds.responsibility,
        ruleBinds.iaControls,
        checkSystem,
        checkDigest,
        fixref,
        fixDigest
      ])
      
      for (const ident of idents) {
        if (ident.system === 'http://iase.disa.mil/cci' || ident.system === 'http://cyber.mil/cci') {
          dml.tempRuleCci.binds.push([
            rule.ruleId,
            ident.ident.replace('CCI-', '')])
        }
      }
    }

    // QUERY: rev_group_rule_cci_map
    dml.revGroupRuleCciMap.binds = { revId: revisionBinds.revId }
  }

  dml.revision.binds.groupCount = groups.length
  dml.revision.binds.checkCount = checkCount
  dml.revision.binds.fixCount = fixCount

  // add rule severity counts to the revision binds. groupRule[7] is the location of the severity value
  dml.revision.binds = dml.revGroupRuleMap.binds.reduce((binds, groupRule) => {
    const prop = `${groupRule[7]}Count`
    binds[prop] = (binds[prop] ?? 0) + 1
    return binds
  }, dml.revision.binds)

  // QUERY: ruleVersionCheckDigest
  dml.ruleVersionCheckDigest.binds.push(benchmarkBinds.benchmarkId)

  return {ddl, dml}
}

/**
 * Deletes the specified revision of a STIG
 *
 * benchmarkId String A path parameter that identifies a STIG
 * revisionStr String A path parameter that identifies a STIG revision [ V{version_num}R{release_num} | 'latest' ]
 * returns Revision
 **/
exports.deleteRevisionByString = async function(benchmarkId, revisionStr, svcStatus = {}) {

  const dmls = [
    "DELETE from collection_rev_map where revId = (SELECT revId FROM revision WHERE benchmarkId = :benchmarkId and `version` = :version and `release` = :release)",
    "DELETE FROM revision WHERE benchmarkId = :benchmarkId and `version` = :version and `release` = :release"
  ]
  const currentRevDmls = [
    "DELETE from current_rev where benchmarkId = :benchmarkId",
    `INSERT INTO current_rev (
        revId,
        benchmarkId,
        \`version\`, 
        \`release\`, 
        benchmarkDate,
        benchmarkDateSql,
        status,
        statusDate,
        marking,
        description,
        active,
        groupCount,
        lowCount,
        mediumCount,
        highCount,
        checkCount,
        fixCount)
      SELECT 
        revId,
        benchmarkId,
        \`version\`,
        \`release\`,
        benchmarkDate,
        benchmarkDateSql,
        status,
        statusDate,
        marking,
        description,
        active,
        groupCount,
        lowCount,
        mediumCount,
        highCount,
        checkCount,
        fixCount
      FROM
        v_current_rev
      WHERE
        v_current_rev.benchmarkId = :benchmarkId`,
    // Scoped to this benchmarkId, the only one that can have lost its last revision.
    // Unscoped, the delete locks every stig record, and each new STIG assignment
    // needs a shared lock on its stig record.
    "DELETE FROM stig WHERE benchmarkId = :benchmarkId AND benchmarkId NOT IN (select benchmarkId FROM current_rev)"
  ]

  let connection;
  try {
    const {version, release} = dbUtils.parseRevisionStr(revisionStr)
    let binds = {
      benchmarkId: benchmarkId,
      version: version,
      release: release,
      revId: `${benchmarkId}-${version}-${release}`
    }

    connection = await dbUtils.pool.getConnection()
    
    async function transaction () {
      await connection.query('START TRANSACTION')

      // note if this is the current revision
      const [crRows] = await connection.query({sql: 'SELECT * FROM current_rev WHERE benchmarkId = :benchmarkId and `version` = :version and `release` = :release', namedPlaceholders: true}, binds)
      const wasCurrentRev = !!crRows.length
      // note if this revision is used to calculate stats
      const [drRows] = await connection.query({sql: 'SELECT collectionId FROM default_rev WHERE benchmarkId = :benchmarkId and revId = :revId', namedPlaceholders: true}, binds)
      const wasDefaultRev = !!drRows.length

      for (const sql of dmls) {
        await connection.query({sql, namedPlaceholders: true}, binds)
      }
      await deleteUnreferencedRuleContent(connection)

      // re-materialize current_rev if we're deleting the current revision
      if (wasCurrentRev) {
        for (const sql of currentRevDmls) {
          await connection.query({sql, namedPlaceholders: true}, binds)
        }
      }

      // re-calculate review statistics and repopulate default_rev from view if we've affected default_rev
      if (wasDefaultRev) {
        const collectionIds = drRows.map( row => row.collectionId)
        await dbUtils.updateDefaultRev( connection, {collectionIds, benchmarkId})
        await dbUtils.updateStatsAssetStig( connection, {collectionIds, benchmarkId})
      }
  
      await connection.commit()
    }
    
    await dbUtils.retryOnDeadlock(transaction, svcStatus)
  }
  catch(err) {
    if (typeof connection !== 'undefined') {
      await connection.rollback()
    }
    throw (err)
  }
  finally {
    if (typeof connection !== 'undefined') {
      await connection.release()
    }
  }
}


/**
 * Deletes a STIG (*** and all revisions ***)
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * returns STIG
 **/
exports.deleteStigById = async function(benchmarkId, userObject, svcStatus = {}) {

  const dmls = [
    "DELETE from stig where benchmarkId = :benchmarkId",
    "DELETE from current_rev where benchmarkId = :benchmarkId",
    "DELETE from collection_rev_map where benchmarkId = :benchmarkId",
    "DELETE from default_rev where benchmarkId = :benchmarkId"
  ]

  let connection;

  try {
    let rows = await _this.queryStigs({
      filter: {benchmarkId},
      projections: [], 
      grants: userObject.grants
    })

    let binds = {
      benchmarkId: benchmarkId
    }

    connection = await dbUtils.pool.getConnection()
    async function transaction () {
      await connection.query('START TRANSACTION')

      for (const sql of dmls) {
        await connection.query({sql, namedPlaceholders: true}, binds)
      }
      await deleteUnreferencedRuleContent(connection)
      // No stats update: deleting the stig record cascaded to every stig_asset_map
      // record of the benchmarkId.

      await connection.commit()  
    }
    await dbUtils.retryOnDeadlock(transaction, svcStatus)
    return (rows[0])
  }
  catch (err) {
    if (typeof connection !== 'undefined') {
      await connection.rollback()
    }
    throw (err)
  }
  finally {
    if (typeof connection !== 'undefined') {
      await connection.release()
    }
  }
}


/**
 * Return data for the specified CCI
 *
 * cci String A path parameter that indentifies a CCI
 * returns List
 **/
exports.getCci = async function(cci, inProjection, userObject) {
  let columns = [
    'c.cci', 
    'c.status', 
    'c.publishdate', 
    'c.contributor', 
    'c.type', 
    'c.definition'
  ]

  const orderBy = ['c.cci']

  let joins = [
    'cci c '
  ]
  
  let predicates = {
    statements: [],
    binds: []
  }
  
  // PREDICATES
  predicates.statements.push('c.cci = ?')
  predicates.binds.push(cci)

  if ( inProjection?.includes('emassAp') ) {
    columns.push(`case when c.apAcronym is null then null else json_object("apAcronym", c.apAcronym, "implementation", c.implementation, "assessmentProcedure", c.assessmentProcedure) END  as "emassAp"`)
  }

  if ( inProjection?.includes('references') ) {
    columns.push(`(select 
      coalesce
      (
        (
          select json_arrayagg (json_object(
            'creator', crm.creator,
            'title', crm.title,
            'version', crm.version,
            'location', crm.location,
            'indexDisa', crm.indexDisa,
            'textRefNist', crm.textRefNist,
            'parentControl', crm.parentControl
          ))
          from cci_reference_map crm
          where crm.cci = c.cci
        ), 
        json_array()
      )
    ) as "references"`)
  }

  if ( inProjection?.includes('stigs') ) {
    columns.push(`(select 
      coalesce
      (
        (
          select json_arrayagg(stig)
          from
          (
            select distinct json_object(
              'benchmarkId', rv.benchmarkId,
              'revisionStr', concat('V', rv.version, 'R', rv.release)
          ) as stig
          from cci ci
            left join rev_group_rule_cci_map rgrcc using (cci)
            left join rev_group_rule_map rgr using (rgrId)
            left join revision rv using (revId)
          where ci.cci = c.cci and benchmarkId is not null
          ) as agg), 
        json_array()
      )
    ) as "stigs"`)
  }

  const sql = dbUtils.makeQueryString({columns, joins, predicates, orderBy})

  const [rows] = await dbUtils.pool.query(sql, predicates.binds)
  return (rows[0])
}


/**
 * Return a list of CCIs from a STIG revision
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * revisionStr String A path parameter that indentifies a STIG revision [ V{version_num}R{release_num} | 'latest' ]
 * returns List
 **/
exports.getCcisByRevision = async function(benchmarkId, revisionStr, userObject) {
  let columns = [
    'c.cci',
    'c.type',
    `COALESCE((
      SELECT JSON_ARRAYAGG(JSON_OBJECT(
        "creator", crm.creator,
        "title", crm.title,
        "version", crm.version,
        "location", crm.location,
        "indexDisa", crm.indexDisa,
        "textRefNist", crm.textRefNist,
        "parentControl", crm.parentControl
      ))
      FROM cci_reference_map crm
      WHERE crm.cci = c.cci
    ), JSON_ARRAY()) AS "references"`
  ]

  const orderBy = ['c.cci']

  let joins = []
  let predicates = {
    statements: [],
    binds: []
  }
  
  predicates.statements.push('r.benchmarkId = ?')
  predicates.binds.push(benchmarkId)
  
  if (revisionStr != 'latest') {
    joins = ['revision r']

    const {version, release} = dbUtils.parseRevisionStr(revisionStr)
    predicates.statements.push('r.version = ?')
    predicates.binds.push(version)
    predicates.statements.push('r.release = ?')
    predicates.binds.push(release)
  } 
  else {
    joins = ['current_rev r']
  }
  
  joins.push('LEFT JOIN rev_group_rule_map rgr using (revId)')
  joins.push('INNER JOIN rev_group_rule_cci_map rgrcc using (rgrId)')
  joins.push('INNER JOIN cci c using (cci)')
  // joins.push('LEFT JOIN cci_reference_map crm using (cci)')

  // CONSTRUCT MAIN QUERY
  const sql = dbUtils.makeQueryString({columns, joins, predicates, orderBy})
  
  const [rows] = await dbUtils.pool.query(sql, predicates.binds)
  return rows
}


/**
 * Return the rules, checks and fixes for a Group from a specified revision of a STIG.
 * None
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * revisionStr String A path parameter that indentifies a STIG revision [ V{version_num}R{release_num} | 'latest' ]
 * groupId String A path parameter that indentifies a Group
 * returns GroupObj
 **/
exports.getGroupByRevision = async function(benchmarkId, revisionStr, groupId, projection, userObject) {
  const rows = await _this.queryGroups( projection, {
    benchmarkId: benchmarkId,
    revisionStr: revisionStr,
    groupId: groupId
  })
  return (rows[0])
}


/**
 * Return the list of groups for the specified revision of a STIG.
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * revisionStr String A path parameter that indentifies a STIG revision [ V{version_num}R{release_num} | 'latest' ]
 * returns List
 **/
exports.getGroupsByRevision = async function(benchmarkId, revisionStr, projection, userObject) {
  return _this.queryGroups( projection, {
    benchmarkId: benchmarkId,
    revisionStr: revisionStr
  })
}


/**
 * Return metadata for the specified revision of a STIG
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * revisionStr String A path parameter that indentifies a STIG revision [ V{version_num}R{release_num} | 'latest' ]
 * returns Revision
 **/
exports.getRevisionByString = async function({benchmarkId, revisionStr, grants, elevate = false}) {
  const {
    unrestrictedCollectionIds, 
    requesterGrantIds, 
    requireCteAcls
  } = parseGrants(grants, elevate)

  const ctes = []
  if (requireCteAcls) {
    ctes.push(dbUtils.cteAclEffective({grantIds: requesterGrantIds}))
  }
  ctes.push(cteRevCollection({
    elevate,
    unrestrictedCollectionIds,
    hasRestrictions: !!requesterGrantIds.length
  }))

  const ro = dbUtils.parseRevisionStr(revisionStr)
  const columns = [
    `${ro.table_alias}.benchmarkId`,
    `concat('V', ${ro.table_alias}.version, 'R', ${ro.table_alias}.release) as "revisionStr"`,
    `cast(${ro.table_alias}.version as char) as version`,
`    ${ro.table_alias}.release`,
    `date_format(${ro.table_alias}.benchmarkDateSql,'%Y-%m-%d') as "benchmarkDate"`,
    `${ro.table_alias}.status`,
    `${ro.table_alias}.statusDate`,
    `${ro.table_alias}.ruleCount`,
    `coalesce(rc.collectionIds,json_array()) as collectionIds`
  ]
  const joins = [
    `${ro.table} ${ro.table_alias}`,
    `left join cte_rev_collection rc on ${ro.table_alias}.revId = rc.revId`
  ]
  const predicates = {
    statements: [`${ro.table_alias}.benchmarkId = ?`],
    binds: [benchmarkId]
  }
  if (ro.version) {
    predicates.statements.push(
      'r.version = ?',
      'r.release = ? ')
    predicates.binds.push(ro.version, ro.release)
  }
  const sql = dbUtils.makeQueryString({ctes, columns, joins, predicates, format: true})
  const [rows] = await dbUtils.pool.query(sql)
  return (rows[0])
}


/**
 * Return a list of revisions for the specified STIG
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * returns List
 **/
exports.getRevisionsByBenchmarkId = async function({benchmarkId, grants, userObject, elevate = false}) {
  const {
    unrestrictedCollectionIds, 
    requesterGrantIds, 
    requireCteAcls
  } = parseGrants(grants, elevate)

  const ctes = []
  if (requireCteAcls) {
    ctes.push(dbUtils.cteAclEffective({grantIds: requesterGrantIds}))
  }
  ctes.push(cteRevCollection({
    elevate,
    unrestrictedCollectionIds,
    hasRestrictions: !!requesterGrantIds.length
  }))

  const columns = [
    'r.benchmarkId',
    `concat('V', r.version, 'R', r.release) as "revisionStr"`,
    'CAST(r.version as char) as version',
    'r.release',
    `date_format(r.benchmarkDateSql,'%Y-%m-%d') as "benchmarkDate"`,
    'r.status',
    'r.statusDate',
    'r.marking',
    'r.ruleCount',
    'coalesce(rc.collectionIds,json_array()) as collectionIds'
  ]

  const joins = [
    'revision r',
    'left join cte_rev_collection rc on r.revId = rc.revId'
  ]
  const predicates = {
    statements: ['r.benchmarkId = ?'],
    binds: [benchmarkId]
  }
  const orderBy = ['r.benchmarkDateSql desc']
  
  const sql = dbUtils.makeQueryString({ctes, columns, joins, predicates, orderBy, format: true})
  const [rows] = await dbUtils.pool.query(sql)
  return (rows)
}


/**
 * Return the defintion and associated checks and fixes for the specified Rule
 *
 * ruleId String A path parameter that indentifies a Rule
 * returns Rule
 **/
exports.getRuleByRuleId = async function(ruleId, projection, userObject) {
  return _this.queryRules( ruleId, projection )
}


/**
 * Return rule data for the specified Rule in a revision of a STIG.
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * revisionStr String A path parameter that indentifies a STIG revision [ V{version_num}R{release_num} | 'latest' ]
 * returns List
 **/
exports.getRuleByRevision = async function(benchmarkId, revisionStr, ruleId, projection, userObject) {
  const rows = await _this.queryBenchmarkRules( benchmarkId, revisionStr, projection, {
    ruleId: ruleId
  })
  return (rows[0])
}


/**
 * Return rule data for the specified revision of a STIG.
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * revisionStr String A path parameter that indentifies a STIG revision [ V{version_num}R{release_num} | 'latest' ]
 * returns List
 **/
exports.getRulesByRevision = async function(benchmarkId, revisionStr, projection, userObject) {
  return _this.queryBenchmarkRules( benchmarkId, revisionStr, projection, {} )
}


/**
 * Return a list of available STIGs
 *
 * title String A string found anywhere in a STIG title (optional)
 * returns List
 **/
exports.getSTIGs = async function(title, projections, userObject, elevate) {
  return _this.queryStigs({
    filter: {title},
    projections,
    grants: userObject.grants,
    elevate
  })
}


/**
 * Return properties of the specified STIG
 *
 * benchmarkId String A path parameter that indentifies a STIG
 * returns STIG
 **/
exports.getStigById = async function(benchmarkId, userObject, elevate) {
  const rows = await _this.queryStigs({
    filter: {benchmarkId},
    projections: ['revisions'],
    grants: userObject.grants,
    elevate
  })
  return (rows[0])
}

exports.getRevisionStrsByBenchmarkId = async function (benchmarkId) {
  const sql = `SELECT
    concat('V', r.version, 'R', r.release) as "revisionStr"
  FROM
    revision r
  WHERE
    r.benchmarkId = ?`
  const [rows] = await dbUtils.pool.query(sql, [benchmarkId])
  return rows.map( row => row.revisionStr)
}

exports.getRevisionStrsByBenchmarkIds = async function (benchmarkIds) {
  const sql = `SELECT
    r.benchmarkId,
    json_arrayagg(concat('V', r.version, 'R', r.release)) as "revisionStrs"
  FROM
    revision r
  WHERE
    r.benchmarkId IN ?
  GROUP BY
    r.benchmarkId`
  const [rows] = await dbUtils.pool.query(sql, [[benchmarkIds]])
  const returnObj = {}
  for (const row of rows) {
    returnObj[row.benchmarkId] = row.revisionStrs
  }
  return returnObj
}

exports.getHighestMarkingByRevisions = async function (stigRevisions) {
  if (stigRevisions.length === 0) {
    return 'U'
  }
  
  // 'latest' matches the revision that current_rev holds for the benchmarkId
  const revisionCriteria = stigRevisions.map(({revisionStr}) => {
    return revisionStr === 'latest' ? `(r.benchmarkId = ? AND cr.revId IS NOT NULL)` : `(r.benchmarkId = ? AND r.revisionStr = ?)`
  }).join(' OR ')
  
  const binds = []
  for (const {benchmarkId, revisionStr} of stigRevisions) {
    if (revisionStr === 'latest') {
      binds.push(benchmarkId)
    }
    else {
      binds.push(benchmarkId, revisionStr)
    }
  }
  
  const sql = `
    SELECT r.marking 
    FROM revision r 
    LEFT JOIN current_rev cr ON r.revId = cr.revId
    WHERE (${revisionCriteria}) AND r.marking IS NOT NULL
    ORDER BY r.marking ASC
    LIMIT 1
  `
  
  const [rows] = await dbUtils.pool.query(sql, binds)
  
  if (rows.length === 0) {
    return 'U'
  }
  
  return rows[0].marking || 'U'
}

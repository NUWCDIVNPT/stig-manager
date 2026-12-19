const mysql = require('mysql2/promise')
const config = require('../utils/config')
const logger = require('../utils/logger')
const retry = require('async-retry')
const Umzug = require('umzug')
const path = require('path')
const fs = require("fs")
const semverGte = require('semver/functions/gte')
const semverCoerce = require('semver/functions/coerce')
const Importer = require('./migrations/lib/mysql-import.js')
const state = require('../utils/state')
const SmError = require('../utils/error')
const minMySqlVersion = '8.4.0'
const testedMySqlSeries = '8.4'
let _this = this
let initAttempt = 0
let NetKeepAlive
if (!process.pkg) {
  // pkg does not support the dynamic loading used by net-keepalive.
  // Therefore, support for TCP_USER_TIMEOUT is excluded from binaries built with pkg.
  NetKeepAlive = require('net-keepalive')
}
const PoolMonitor = require('../utils/PoolMonitor.js')

/**
 * Performs a preflight connection check by getting and releasing a connection from the pool.
 */
async function preflightConnection () {
  logger.writeDebug('mysql', 'preflight', { attempt: ++initAttempt })
  const connection = await _this.pool.getConnection()
  await connection.release()
}

/**
 * Retrieves the MySQL version from the database.
 * @returns {Promise<string>} The MySQL version.
 */
async function getMySqlVersion () {
  let [result] = await _this.pool.query('SELECT VERSION() as version')
  return result[0].version
}

/**
 * Retrieves the count of tables in the database.
 * @returns {Promise<number>} The number of tables.
 */
async function getTableCount () {
  let [tables] = await _this.pool.query('SHOW TABLES')
  return tables.length
}

/**
 * Checks if the provided MySQL version meets the minimum version requirement.
 * @param {string} version - The MySQL version to check.
 * @returns {boolean} True if the version is acceptable, false otherwise.
 */
function isMinVersion(version) {
  return semverGte(semverCoerce(version), semverCoerce(minMySqlVersion))
}

/**
 * Performs database migrations using Umzug.
 * @returns {Promise<Array>} The list of executed migrations.
 */
async function doMigrations() {
  // Perform migrations
  const umzug = new Umzug({
    migrations: {
      path: path.join(__dirname, './migrations'),
      params: [_this.pool]
    },
    storage: path.join(__dirname, './migrations/lib/umzug-mysql-storage'),
    storageOptions: {
      pool: _this.pool
    }
  })

  if (config.database.revert) {
    const migrations = await umzug.executed()
    if (migrations.length) {
      logger.writeInfo('mysql', 'migration', { message: 'MySQL schema will revert the last migration and terminate' })
      await umzug.down()
    } else {
      logger.writeInfo('mysql', 'migration', { message: 'MySQL schema has no migrations to revert' })
    }
    logger.writeInfo('mysql', 'migration', { message: 'MySQL revert migration has completed' })
    state.setState('stop')
  }
  const migrations = await umzug.pending()
  if (migrations.length > 0) {
    logger.writeInfo('mysql', 'migration', { message: `MySQL schema requires ${migrations.length} update${migrations.length > 1 ? 's' : ''}` })
    await umzug.up()
    logger.writeInfo('mysql', 'migration', { message: `All migrations performed successfully` })
  }
  else {
    logger.writeInfo('mysql', 'migration', { message: `MySQL schema is up to date` })
  }
  return umzug.executed()
}

/**
 * Sets up the initial database schema by importing SQL files.
 */
async function setupInitialSchema(){
  logger.writeInfo('mysql', 'schema', { message: 'setting up new schema.' })
  const importer = new Importer(_this.pool)
  const dir = path.join(__dirname, 'migrations', 'sql', 'current')
  const files = await fs.promises.readdir(dir)
  try {
    for (const file of files) {
      logger.writeInfo('mysql', 'schema', {status: 'running', name: file })
      await importer.import(path.join(dir, file))
    }    
  }
  catch (e) {
    logger.writeError('mysql', 'schema', {status: 'error', files, message: e.message })
    throw new Error(`failed to setup initial schema, ${e.message}`)
  }
  logger.writeInfo('mysql', 'schema', { message: 'schema setup complete.' })
}

/**
 * Sets up the database schema by checking the number of tables and performing migrations if necessary.
 */
async function setupSchema() {
  try {
    // Check the number of tables in the database
    const numTables = await getTableCount()

    if (numTables === 0) {
      await setupInitialSchema()
    }
    const migrated = await doMigrations()
    config.lastMigration = parseInt(migrated[migrated.length -1].file.substring(0,4))
  }
  catch (error) {
    logger.writeError('mysql', 'initalization', { message: error.message })
    throw new Error('Failed during database initialization or migration.')
  } 
}

/**
 * Resolves a database TLS certificate path.
 * Detects if the path is absolute or relative and returns the appropriate resolved path.
 * Relative paths are resolved relative to the /tls directory for backward compatibility.
 * 
 * @param {string} certPath - The certificate path from configuration
 * @returns {string} The resolved absolute path
 */
function resolveDbCertPath(certPath) {
  if (path.isAbsolute(certPath)) {
    // Path is already absolute, use it directly
    return certPath
  } else {
    // Path is relative, resolve it relative to the /tls directory (legacy behavior)
    return path.join(__dirname, '..', 'tls', certPath)
  }
}

/**
 * Generates the pool configuration object based on the application configuration.
 * @returns {Object} The pool configuration object.
 */
function getPoolConfig() {
  const poolConfig = {
    connectionLimit : config.database.maxConnections,
    timezone: 'Z',
    host: config.database.host,
    port: config.database.port,
    user: config.database.username,
    database: config.database.schema,
    decimalNumbers: true,
    charset: 'utf8mb4_0900_ai_ci',
    keepAliveInitialDelay: 10000,
    connectAttributes: {
      program_name: 'stig-manager'
    },
    typeCast: function (field, next) {
      if ((field.type === "BIT") && (field.length === 1)) {
        let bytes = field.buffer() || [0]
        return( bytes[ 0 ] === 1 )
      }
      return next()
    } 
  }
  if (config.database.password) {
    poolConfig.password = config.database.password
  }
  if (config.database.tls.ca_file || config.database.tls.cert_file || config.database.tls.key_file) {
    const sslConfig = {}
    if (config.database.tls.ca_file) {
      sslConfig.ca = fs.readFileSync(resolveDbCertPath(config.database.tls.ca_file))
    }
    if (config.database.tls.cert_file) {
      sslConfig.cert = fs.readFileSync(resolveDbCertPath(config.database.tls.cert_file))
    }
    if (config.database.tls.key_file) {
      sslConfig.key = fs.readFileSync(resolveDbCertPath(config.database.tls.key_file))
    }
    poolConfig.ssl = sslConfig
  }
  return poolConfig
}

/**
 * Returns a copy of the pool configuration for logging.
 * The password and the TLS private key are reported only as set or not set.
 * @param {Object} poolConfig - The pool configuration object.
 * @returns {Object} The copy to log.
 */
function serializePoolConfig({password, ssl, ...props}) {
  props.password = !!password
  if (ssl) {
    props.ssl = { ...ssl, key: !!ssl.key }
  }
  return props
}

/**
 * Patches the pool to emit a 'remove' event when a connection is removed.
 * @param {Object} promisePool - The mysql2 PromisePool object.
 */
function patchRemoveConnection(promisePool) {
  const originalRemoveConnection = promisePool.pool._removeConnection
  promisePool.pool._removeConnection = function (connection) {
    originalRemoveConnection.call(promisePool.pool, connection)
    promisePool.emit('remove', connection)
  }
}

/**
 * Retry function for the pool monitor to attempt to restore pool connections.
 */
async function poolMonitorRetryFn () {
  try {
    logger.writeInfo('mysql', 'restore', { message: 'attempting to restore pool connection' })
    await preflightConnection()
    logger.writeInfo('mysql', 'restore', { message: `connection suceeded` })
    const version = await getMySqlVersion()
    if (!isMinVersion(version)) {
      const connection = await _this.pool.getConnection()
      connection.connection.destroy()
      throw new Error(`MySQL release ${version} is too old. Update to the latest MySQL ${testedMySqlSeries}.x release.`)
    }
    await setupSchema()
    logger.writeInfo('mysql', 'restore', { success: true, version, message: 'pool connection restored' })
  }
  catch (e) {
    logger.writeError('mysql', 'restore', { success: false, message: e.message })
    throw e
  }
}

/**
 * Retry function for bootstrapping the database connection.
 * @param {Function} fn - The function to retry.
 * @returns {Promise} The result of the retried function.
 */
async function bootstrapRetryFn (fn) {
  return retry(fn, {
    retries: config.settings.dependencyRetries,
    factor: 1,
    minTimeout: 5 * 1000,
    maxTimeout: 5 * 1000,
    onRetry: (error) => {
      logger.writeError('mysql', 'preflight', { success: false, message: error.message })
    }
  })
}

/**
 * Formats a Node.js socket object into a string representation.
 * 
 * @param {net.Socket} socket - The Node.js socket object.
 * @returns {string|undefined} A string representation of the socket's local and remote addresses and ports, or undefined if the socket is not connected.
 */
function formatSocket(socket) {
  return socket.localAddress ? `${socket.localAddress}:${socket.localPort} -> ${socket.remoteAddress}:${socket.remotePort}` : undefined
}

/**
 * Attaches event handlers to the pool for connection and removal events.
 * @param {Object} pool - The mysql2 PromisePool object.
 */
function attachPoolEventHandlers(pool) {
  pool.on('connection', function (connection) {
    const socket = formatSocket(connection.stream)
    connection.on('error', function (error) {
      logger.writeError('mysql', 'connectionEvent', { event: 'error', socket, message: error.message })
    })
    logger.writeInfo('mysql', 'poolEvent', { event: 'connection', socket })
    NetKeepAlive?.setUserTimeout(connection.stream, 20000)
    connection.query('SET SESSION group_concat_max_len=10000000')
  })
  pool.on('remove', function (connection) {
    const socket = formatSocket(connection.stream)
    logger.writeInfo('mysql', 'poolEvent', { event: 'remove', socket, remaining: pool.pool._allConnections.toArray().length, authorized: connection.authorized })
  })  
}

module.exports.initializeDatabase = async function () {
  try {
    // Create the connection pool
    const poolConfig = getPoolConfig()
    logger.writeDebug('mysql', 'poolConfig', serializePoolConfig(poolConfig))

    _this.pool = mysql.createPool(poolConfig)
    attachPoolEventHandlers(_this.pool)

    new PoolMonitor({pool: _this.pool, state, retryInterval: 20000, retryFn: poolMonitorRetryFn})
    state.dbPool = _this.pool

    // Try to create a pool connection, will retry every 5 seconds
    await bootstrapRetryFn(preflightConnection)

    // Check the MySQL version
    const version = await getMySqlVersion()
    if (!isMinVersion(version)) {
      logger.writeError('mysql', 'preflight', { success: false, message: `MySQL release ${version} is too old. Update to the latest MySQL ${testedMySqlSeries}.x release.` })
      throw new Error('MySQL release is too old.')
    }
    logger.writeInfo('mysql', 'preflight', {success: true, version })

    // Patch the pool to emit a 'remove' event when a connection is removed
    patchRemoveConnection(_this.pool)

    // Setup the schema, will scaffold if necessary and run migrations
    await setupSchema()

    state.setDbStatus(true)
  }
  catch (err) {
    state.setDbStatus(false)
    throw err
  }
}

module.exports.parseRevisionStr = function (revisionStr) {
  const ro = {}
  if (revisionStr !== 'latest') {
    const results = /V(\d+)R(\d+(\.\d+)?)/.exec(revisionStr)
    ro.version = results[1]
    ro.release = results[2]
    ro.table = 'revision'
    ro.table_alias = 'r'
    ro.predicates = ' and r.version = ? and r.release = ? '
  }
  else {
    ro.version = null
    ro.release = null
    ro.table = 'current_rev'
    ro.table_alias = 'cr'
    ro.predicates = ''
  }
  return ro
}

module.exports.selectCollectionByAssetId = async function (assetId) {
  const [rows] = await _this.pool.query(`SELECT c.* from enabled_asset a left join enabled_collection c using (collectionId) where a.assetId = ?`, [assetId])
  return rows[0]
}

module.exports.getGrantByAssetId = async function (assetId, grants) {
  const row = await _this.selectCollectionByAssetId(assetId)
  return row ? grants[row.collectionId] : null
}

module.exports.getUserAssetStigAccess = async function ({assetId, benchmarkId, grants}) {
  const grant = await _this.getGrantByAssetId(assetId, grants)
  if (!grant) return 'none'
  const binds = [assetId, benchmarkId]
  const sql = `with ${_this.cteAclEffective({grantIds: grant.grantIds})} select
    coalesce(ae.access, 'rw') as access
  from
	  stig_asset_map sa
    inner join enabled_asset a on sa.assetId = a.assetId
    ${grant.roleId === 1 ? 'inner' : 'left'} join cteAclEffective ae using (saId)
  where
	  sa.assetId = ? and sa.benchmarkId = ?`
    const [rows] = await _this.pool.query(sql, binds)
    return rows[0]?.access ?? 'none'
}

/**
 * updateStatsAssetStig
 * @param {PoolConnection} connection 
 * @param {Object} param1 
 * @param {string} param1.collectionId
 * @param {string} param1.assetId
 * @param {string} param1.benchmarkId
 * @param {string[]} param1.rules
 */
module.exports.updateStatsAssetStig = async function(connection, { 
  collectionId,
  collectionIds,
  assetId,
  assetIds,
  assetBenchmarkIds,
  benchmarkId,
  benchmarkIds,
  rules,
  saIds }) {
  if (!connection) { throw new Error ('Connection required')}
  // Handle optional predicates, 
  let predicates = ['sa.assetId IS NOT NULL AND sa.benchmarkId IS NOT NULL']
  let binds = []
  let whereClause = ''

  if (rules && rules.length > 0) {
    predicates.push(`sa.benchmarkId IN (SELECT DISTINCT benchmarkId from rev_group_rule_map left join revision using (revId) where ruleId IN ?)`)
    binds.push( [rules] )
  }

  if (collectionId) {
    predicates.push('a.collectionId = ?')
    binds.push(collectionId)
  }
  if (collectionIds) {
    predicates.push('a.collectionId IN ?')
    binds.push([collectionIds])
  }
  if (assetId) {
    predicates.push('a.assetId = ?')
    binds.push(assetId)
  }
  if (assetIds) {
    predicates.push('a.assetId IN ?')
    binds.push([assetIds])
  }
  if (assetBenchmarkIds) {
    predicates.push(`a.assetId IN (select assetId from stig_asset_map where benchmarkId in ?)`)
    binds.push([assetBenchmarkIds])
  }
  if (benchmarkId) {
    predicates.push('sa.benchmarkId = ?')
    binds.push(benchmarkId)
  }
  if (benchmarkIds) {
    predicates.push('sa.benchmarkId IN ?')
    binds.push([benchmarkIds])
  }
  if (saIds) {
    predicates.push('sa.saId IN ?')
    binds.push([saIds])
  }
  if (predicates.length > 0) {
    whereClause = `where  ${predicates.join(' and ')}`
  }

  const sqlUpdate = `
  with source as
    ( select
       sa.assetId,
       sa.benchmarkId,
       min(review.ts) as minTs,
       max(review.ts) as maxTs,  
       max(review.touchTs) as maxTouchTs,  
       
       sum(CASE WHEN review.statusId = 0 THEN 1 ELSE 0 END) as saved,
       sum(CASE WHEN review.resultEngine is not null and review.statusId = 0 THEN 1 ELSE 0 END) as savedResultEngine,
       sum(CASE WHEN review.statusId = 1 THEN 1 ELSE 0 END) as submitted,
       sum(CASE WHEN review.resultEngine is not null and review.statusId = 1 THEN 1 ELSE 0 END) as submittedResultEngine,
       sum(CASE WHEN review.statusId = 2 THEN 1 ELSE 0 END) as rejected,
       sum(CASE WHEN review.resultEngine is not null and review.statusId = 2 THEN 1 ELSE 0 END) as rejectedResultEngine,
       sum(CASE WHEN review.statusId = 3 THEN 1 ELSE 0 END) as accepted,
       sum(CASE WHEN review.resultEngine is not null and review.statusId = 3 THEN 1 ELSE 0 END) as acceptedResultEngine,

       sum(CASE WHEN review.resultId=4 and rgr.severity='high' THEN 1 ELSE 0 END) as highCount,
       sum(CASE WHEN review.resultId=4 and rgr.severity='medium' THEN 1 ELSE 0 END) as mediumCount,
       sum(CASE WHEN review.resultId=4 and rgr.severity='low' THEN 1 ELSE 0 END) as lowCount,
       
       sum(CASE WHEN (review.resultId in (2,3,4)) and rgr.severity='high' THEN 1 ELSE 0 END) as assessedHighCount,
       sum(CASE WHEN (review.resultId in (2,3,4)) and rgr.severity='medium' THEN 1 ELSE 0 END) as assessedMediumCount,
       sum(CASE WHEN (review.resultId in (2,3,4)) and rgr.severity='low' THEN 1 ELSE 0 END) as assessedLowCount,
       
       sum(CASE WHEN review.resultId = 1 THEN 1 ELSE 0 END) as notchecked,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 1 THEN 1 ELSE 0 END) as notcheckedResultEngine,
       sum(CASE WHEN review.resultId = 2 THEN 1 ELSE 0 END) as notapplicable,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 2 THEN 1 ELSE 0 END) as notapplicableResultEngine,
       sum(CASE WHEN review.resultId = 3 THEN 1 ELSE 0 END) as pass,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 3 THEN 1 ELSE 0 END) as passResultEngine,
       sum(CASE WHEN review.resultId = 4 THEN 1 ELSE 0 END) as fail,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 4 THEN 1 ELSE 0 END) as failResultEngine,
       sum(CASE WHEN review.resultId = 5 THEN 1 ELSE 0 END) as unknown,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 5 THEN 1 ELSE 0 END) as unknownResultEngine,
       sum(CASE WHEN review.resultId = 6 THEN 1 ELSE 0 END) as error,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 6 THEN 1 ELSE 0 END) as errorResultEngine,
       sum(CASE WHEN review.resultId = 7 THEN 1 ELSE 0 END) as notselected,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 7 THEN 1 ELSE 0 END) as notselectedResultEngine,            
       sum(CASE WHEN review.resultId = 8 THEN 1 ELSE 0 END) as informational,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 8 THEN 1 ELSE 0 END) as informationalResultEngine,
       sum(CASE WHEN review.resultId = 9 THEN 1 ELSE 0 END) as fixed,
       sum(CASE WHEN review.resultEngine is not null and review.resultId = 9 THEN 1 ELSE 0 END) as fixedResultEngine
       
       from
         enabled_asset a
         inner join enabled_collection ec on a.collectionId = ec.collectionId
         left join stig_asset_map sa using (assetId)
         left join default_rev dr on (sa.benchmarkId = dr.benchmarkId and a.collectionId = dr.collectionId)
         left join rev_group_rule_map rgr on dr.revId = rgr.revId
         left join rule_version_check_digest rvcd on rgr.ruleId = rvcd.ruleId
         left join review on (rvcd.version=review.version and rvcd.checkDigest=review.checkDigest and review.assetId=sa.assetId)
    ${whereClause}
    group by
      sa.assetId,
      sa.benchmarkId
      )
  update stig_asset_map sam
    inner join source on sam.assetId = source.assetId and source.benchmarkId = sam.benchmarkId
    set sam.minTs = source.minTs,
        sam.maxTs = source.maxTs,
        sam.maxTouchTs = source.maxTouchTs,
        sam.saved = source.saved,
        sam.savedResultEngine = source.savedResultEngine,
        sam.submitted = source.submitted,
        sam.submittedResultEngine = source.submittedResultEngine,
        sam.rejected = source.rejected,
        sam.rejectedResultEngine = source.rejectedResultEngine,
        sam.accepted = source.accepted,
        sam.acceptedResultEngine = source.acceptedResultEngine,
        sam.highCount = source.highCount,
        sam.mediumCount = source.mediumCount,
        sam.lowCount = source.lowCount,
        sam.assessedHighCount = source.assessedHighCount,
        sam.assessedMediumCount = source.assessedMediumCount,
        sam.assessedLowCount = source.assessedLowCount,
        sam.notchecked = source.notchecked,
        sam.notcheckedResultEngine = source.notcheckedResultEngine,
        sam.notapplicable = source.notapplicable,
        sam.notapplicableResultEngine = source.notapplicableResultEngine,
        sam.pass = source.pass,
        sam.passResultEngine = source.passResultEngine,
        sam.fail = source.fail,
        sam.failResultEngine = source.failResultEngine,
        sam.unknown = source.unknown,
        sam.unknownResultEngine = source.unknownResultEngine,
        sam.error = source.error,
        sam.errorResultEngine = source.errorResultEngine,
        sam.notselected = source.notselected,
        sam.notselectedResultEngine = source.notselectedResultEngine,
        sam.informational = source.informational,
        sam.informationalResultEngine = source.informationalResultEngine,
        sam.fixed = source.fixed,
        sam.fixedResultEngine = source.fixedResultEngine        
    `

    let stats
    [stats] = await connection.query(sqlUpdate, binds)
    return stats

}

/**
 * Updates the stats of every STIG assigned to an Asset.
 *
 * The assignments are read first and the update is scoped to their saIds.
 * Scoping the update by assetId would make it range-scan stig_asset_map and
 * hold gap locks that block other Assets' assignments from being inserted.
 * @param {PoolConnection} connection - The transaction connection.
 * @param {string|number} assetId
 */
module.exports.updateStatsByAsset = async function (connection, assetId) {
  if (!connection) { throw new Error ('Connection required')}
  const [assignments] = await connection.query(`SELECT saId FROM stig_asset_map WHERE assetId = ?`, [assetId])
  if (assignments.length) {
    await _this.updateStatsAssetStig(connection, {saIds: assignments.map(row => row.saId)})
  }
}

/**
 * Updates the stats of the given stig_asset_map records, a fixed number at a time.
 *
 * This keeps the list of saIds in each update short. When the list is long relative
 * to the table, the optimizer scans stig_asset_map instead of finding the records
 * by primary key, and the update then locks every record it scans.
 * @param {PoolConnection} connection - The transaction connection.
 * @param {Array<string|number>} saIds
 */
module.exports.updateStatsBySaIds = async function (connection, saIds) {
  if (!connection) { throw new Error ('Connection required')}
  const chunkSize = 1000
  for (let i = 0; i < saIds.length; i += chunkSize) {
    await _this.updateStatsAssetStig(connection, {saIds: saIds.slice(i, i + chunkSize)})
  }
}

/**
 * Deletes review_history records by primary key.
 *
 * The delete is a join driven by the historyIds, so each record is found by key and
 * only those records are locked. With WHERE historyId IN (list) the optimizer
 * scans the whole table once the list is long, and the delete then locks every
 * record in review_history until commit.
 * @param {PoolConnection} connection - The transaction connection.
 * @param {Array<string|number>} historyIds
 */
module.exports.deleteReviewHistoryByIds = async function (connection, historyIds) {
  if (!connection) { throw new Error ('Connection required')}
  if (!historyIds.length) return
  await connection.query(`
    DELETE rh
    FROM
      JSON_TABLE(?, '$[*]' COLUMNS (historyId BIGINT UNSIGNED PATH '$')) ids
      straight_join review_history rh on rh.historyId = ids.historyId`, [JSON.stringify(historyIds)])
}

module.exports.uuidToSqlString  = function (uuid) {
  return {
    toSqlString: function () {
      return `UUID_TO_BIN(${mysql.escape(uuid)},1)`
    }
  }
}

// Builds the OR'd clause matching Assets by label name, label uuid, or absence of labels.
// Returns the clause and its binds so callers can place it wherever their query requires.
module.exports.genLabelPredicates = function ({labelNames, labelIds, labelMatch, collectionLabelTableAlias = 'cl'}) {
  const clauses = []
  const binds = []

  // an empty array would render as IN (), which is a syntax error, so require a member
  if (labelNames?.length) {
    clauses.push(`${collectionLabelTableAlias}.name IN ?`)
    binds.push([labelNames])
  }
  if (labelIds?.length) {
    const uuidBinds = labelIds.map( uuid => module.exports.uuidToSqlString(uuid))
    clauses.push(`${collectionLabelTableAlias}.uuid IN ?`)
    binds.push([uuidBinds])
  }
  if (labelMatch === 'null') {
    clauses.push(`${collectionLabelTableAlias}.uuid IS NULL`)
  }
  const statement = clauses.length ? `(${clauses.join(' OR ')})` : ''
  return {statement, binds}
}

// The distinct assetIds of a Collection's Assets carrying the requested labels, as a bare SELECT.
// Confining the collection_label joins here keeps Assets with several labels from multiplying rows
// in the caller's FROM, which would otherwise inflate aggregates that are not guarded by distinct.
// Returns a null sql when there is nothing to match on, so callers impose no restriction rather than
// emit an empty IN (). Returned unformatted: escaped label values can contain characters the formatter
// would treat as placeholders, so the query must be formatted exactly once.
module.exports.sqlLabelAssetIdsSelect = function ({collectionId, labelNames, labelIds, labelMatch}) {
  const {statement, binds} = module.exports.genLabelPredicates({
    labelNames,
    labelIds,
    labelMatch,
    collectionLabelTableAlias: 'clPred'
  })
  if (!statement) return {sql: null, binds: []}
  const sql = `select distinct assetId from enabled_asset
    left join collection_label_asset_map using (assetId)
    left join collection_label clPred using (clId)
    where enabled_asset.collectionId = ? and ${statement}`
  return {sql, binds: [collectionId, ...binds]}
}

// Restricts Assets to those carrying the requested labels, as an IN (subquery) predicate on assetId.
// Suits a driving row set that is small (a Collection's Assets and their reviews). A read whose driving
// side is large joins the materialized select from sqlLabelAssetIdsSelect instead, because MySQL
// executes this IN as a semi-join and de-duplicates every result row through a temporary table.
module.exports.sqlLabelAssetIds = function ({collectionId, labelNames, labelIds, labelMatch, assetTableAlias = 'a'}) {
  const {sql, binds} = module.exports.sqlLabelAssetIdsSelect({collectionId, labelNames, labelIds, labelMatch})
  if (!sql) return {statement: 'true', binds: []}
  return {statement: `${assetTableAlias}.assetId IN (${sql})`, binds}
}

module.exports.makeQueryString = function ({ctes = [], hints= [], columns, joins, predicates, groupBy, orderBy, format = false}) {
  if (joins instanceof Set) joins = Array.from(joins)
  if (groupBy instanceof Set) groupBy = Array.from(groupBy)
  const query = `${ctes.length ? 'WITH ' + ctes.join(',  \n') : ''}
SELECT ${hints.length ? '/*+ ' + hints.join(' ') + '*/' : ''}
  ${columns.join(',\n  ')}
FROM
  ${joins.join('\n  ')}
${predicates?.statements.length ? 'WHERE\n  ' + predicates.statements.join(' and\n  ') : ''}
${groupBy?.length ? 'GROUP BY\n  ' + groupBy.join(',\n  ') : ''}
${orderBy?.length ? 'ORDER BY\n  ' + orderBy.join(',\n  ') : ''}
`
  return format? mysql.format(query, predicates.binds) : query
}

module.exports.CONTEXT_ALL = 'all'
module.exports.CONTEXT_DEPT = 'department'
module.exports.CONTEXT_USER = 'user'
module.exports.REVIEW_RESULT_API = { 
  'notchecked': 1,
  'notapplicable': 2,
  'pass': 3,
  'fail': 4,
  'unknown': 5,
  'error': 6,
  'notselected': 7,
  'informational': 8,
  'fixed': 9
}
module.exports.REVIEW_ACTION_API = { 
  'remediate': 1,
  'mitigate': 2,
  'exception': 3
}
module.exports.REVIEW_STATUS_API = { 
  'saved': 0,
  'submitted': 1,
  'rejected': 2,
  'accepted': 3
}
module.exports.WRITE_ACTION = { 
  CREATE: 0,
  REPLACE: 1,
  UPDATE: 2
}

/**
 * Converts a lock error that ends a request into an error that is returned to
 * the client as 503 with a Retry-After header. That is a deadlock lost on every
 * retry, or a lock wait that timed out, which is not retried because the request
 * has already waited innodb_lock_wait_timeout.
 *
 * The failed transaction made no changes. Repeating the request is safe for
 * operations that run a single transaction; cloneCollection runs two, so a 503
 * from its second transaction leaves the committed clone disabled with its name
 * taken. Other errors are returned unchanged.
 */
function lockContentionError (e, statusObj) {
  if (e?.code !== 'ER_LOCK_DEADLOCK' && e?.code !== 'ER_LOCK_WAIT_TIMEOUT') return e
  const type = e.code === 'ER_LOCK_DEADLOCK' ? 'deadlockRetries' : 'lockWaitTimeout'
  logger.writeError('mysql', type, { retries: statusObj.retries, message: e.message, sql: e.sql?.slice(0, 1000) })
  return new SmError.LockContentionError()
}

module.exports.retryOnDeadlock = async function (fn, statusObj = {}) {
  const retryFunction = async function (bail) {
    try {
      return await fn()
    }
    catch (e) {
      if (e.code === 'ER_LOCK_DEADLOCK') {
        throw(e)
      }
      bail(e)
    }
  }
  statusObj.retries = 0
  try {
    return await retry(retryFunction, {
      retries: 15,
      factor: 1,
      minTimeout: 200,
      maxTimeout: 200,
      onRetry: () => {
        ++statusObj.retries
      }
    })
  }
  catch (e) {
    throw lockContentionError(e, statusObj)
  }
}

module.exports.retryOnDeadlock2 = async function ({ transactionFn, statusObj = {}, beforeReleaseFn, afterRollbackFn}) {
  const connection = await _this.pool.getConnection()
  const retryFunction = async function (bail) {
    try {
      await connection.query('START TRANSACTION')
      const transactionReturn = await transactionFn(connection)
      await connection.commit()
      return transactionReturn
    }
    catch (e) {
      // the server has already rolled back a deadlocked transaction
      if (e.code === 'ER_LOCK_DEADLOCK') {
        throw(e)
      }
      // a failed rollback (e.g. lost connection) must not mask the original error
      try {
        await connection.rollback()
        afterRollbackFn?.(connection)
      }
      catch {}
      bail(e)
    }
  }
  statusObj.retries = 0
  // The connection is held across every attempt, so it is released here
  // for all outcomes, including exhausted retries.
  try {
    return await retry(retryFunction, {
      retries: 15,
      factor: 1,
      minTimeout: 200,
      maxTimeout: 200,
      onRetry: () => {
        ++statusObj.retries
      }
    })
  }
  catch (e) {
    throw lockContentionError(e, statusObj)
  }
  finally {
    try {
      beforeReleaseFn?.(connection)
    }
    finally {
      connection.release()
    }
  }
}


exports.createAssetValidation = async function({ assets, collectionId}) {
  const assetJson = JSON.stringify(assets)
  const validationQuery = `
  WITH cteFails AS (
      SELECT 
          jt.positionA,
          jt.positionB,
          jt.positionL,
          jt.name,
          jt.benchmarkId, 
          jt.labelName, 
          a.name AS matchedName, 
          s.benchmarkId AS matchedBenchmarkId, 
          cl.clId AS matchedClId
      FROM 
          JSON_TABLE(?, '$[*]'
              COLUMNS (
                  positionA FOR ORDINALITY,
                  name VARCHAR(255) PATH '$.name',
                  NESTED PATH '$.stigs[*]' 
                      COLUMNS (positionB FOR ORDINALITY, benchmarkId VARCHAR(255) PATH '$'),
                  NESTED PATH '$.labelNames[*]' 
                      COLUMNS (positionL FOR ORDINALITY, labelName VARCHAR(255) PATH '$')
              )
          ) AS jt
      LEFT JOIN enabled_asset a 
          ON jt.name = a.name 
          AND a.collectionId = ?
      LEFT JOIN stig s 
          ON jt.benchmarkId COLLATE utf8mb4_0900_ai_ci = s.benchmarkId COLLATE utf8mb4_0900_ai_ci
      LEFT JOIN collection_label cl 
          ON jt.labelName = cl.name 
          AND cl.collectionId = ?
  )
  SELECT
      'name exists' AS failure, 
      JSON_OBJECT('assetIndex', positionA, 'name', name) AS detail
  FROM cteFails
  WHERE name IS NOT NULL AND matchedName IS NOT NULL

  UNION

  SELECT
      'unknown benchmarkId', 
      JSON_OBJECT('assetIndex', positionA, 'name', name, 'benchmarkIdIndex', positionB, 'benchmarkId', benchmarkId)
  FROM cteFails
  WHERE benchmarkId IS NOT NULL AND matchedBenchmarkId IS NULL AND matchedName IS NULL

  UNION

  SELECT
      'unknown labelName', 
      JSON_OBJECT('assetIndex', positionA, 'name', name, 'labelIndex', positionL, 'labelName', labelName)
  FROM cteFails
  WHERE labelName IS NOT NULL AND matchedClId IS NULL AND matchedName IS NULL
  `

  const [results] = await _this.pool.query(validationQuery, [assetJson, collectionId, collectionId])

  return results  
}

/**
 * Adds the default_rev records that are missing for benchmarkIds assigned to an
 * enabled Asset in a Collection. Call it after creating STIG assignments.
 *
 * Creating an assignment cannot change an existing default_rev record, so existing
 * records are only read. A shared lock keeps a concurrent transaction from deleting
 * them until this transaction commits. Missing records are calculated as
 * v_default_rev does, without reading stig_asset_map: the caller has just created
 * an assignment, and reading that table inside an INSERT would lock the
 * assignments of other Assets.
 * @param {PoolConnection} connection - The transaction connection.
 * @param {Object} params
 * @param {string|number} params.collectionId
 * @param {string[]} params.benchmarkIds
 */
module.exports.addDefaultRevs = async function (connection, {collectionId, benchmarkIds}) {
  if (!connection) { throw new Error ('Connection required')}
  if (!benchmarkIds?.length) return
  const sqlExisting = `SELECT benchmarkId FROM default_rev WHERE collectionId = ? AND benchmarkId IN ?`
  const sqlInsert = `
    INSERT IGNORE INTO default_rev (collectionId, benchmarkId, revId, revisionPinned)
    SELECT
      ?,
      cr.benchmarkId,
      coalesce(crm.revId, cr.revId),
      crm.revId is not null
    FROM
      current_rev cr
      left join collection_rev_map crm on (crm.collectionId = ? and crm.benchmarkId = cr.benchmarkId)
    WHERE
      cr.benchmarkId IN ?`
  const insertMissing = async (existing) => {
    const existingSet = new Set(existing.map(row => row.benchmarkId))
    const missing = benchmarkIds.filter(benchmarkId => !existingSet.has(benchmarkId))
    if (missing.length) {
      await connection.query(sqlInsert, [collectionId, collectionId, [missing]])
    }
  }
  // Records that look missing are inserted before any locking read. A locking read
  // of a missing record holds a gap lock, and concurrent transactions that each
  // hold one deadlock when they insert.
  const [unlocked] = await connection.query(sqlExisting, [collectionId, [benchmarkIds]])
  await insertMissing(unlocked)
  // The locking read then finds the records and locks only them. It also catches
  // a record that was deleted after the unlocked read.
  const [locked] = await connection.query(`${sqlExisting} FOR SHARE`, [collectionId, [benchmarkIds]])
  await insertMissing(locked)
}

/**
 * Brings the default_rev and collection_rev_map records for the given benchmarkIds
 * in line with the STIG assignments of a Collection. Call it after removing STIG
 * assignments, or after an operation that might have added or removed them.
 *
 * For each benchmarkId that is still assigned to an enabled Asset in the Collection,
 * a missing default_rev record is added. For each that is no longer assigned, the
 * default_rev record and any revision pin are deleted.
 *
 * The assignment check is a locking read that stops at the first assignment found.
 * It reads stig_asset_map before default_rev is written, the same order used when
 * assignments are created, so the two do not deadlock each other. Its locks also
 * keep an assignment from being created in the Collection until this transaction
 * commits.
 * @param {PoolConnection} connection - The transaction connection.
 * @param {Object} params
 * @param {string|number} params.collectionId
 * @param {string[]} params.benchmarkIds
 */
module.exports.syncDefaultRevs = async function (connection, {collectionId, benchmarkIds}) {
  if (!connection) { throw new Error ('Connection required')}
  // The join order is fixed so the check reads only the Collection's assets. Left to
  // the optimizer it can read the benchmarkId's assignments in every Collection.
  const sqlIsAssigned = `
    SELECT 1
    FROM
      asset a FORCE INDEX (INDEX_COLLECTIONID)
      straight_join stig_asset_map sa on sa.assetId = a.assetId
    WHERE
      a.collectionId = ? and a.state = 'enabled' and sa.benchmarkId = ?
    LIMIT 1
    FOR SHARE`
  const assigned = []
  for (const benchmarkId of new Set(benchmarkIds ?? [])) {
    // The first check skips records locked by other transactions, so it never
    // waits. An assignment it finds is committed, which settles the question. Only
    // when it finds none does the second check wait on the locked records.
    let [rows] = await connection.query(`${sqlIsAssigned} SKIP LOCKED`, [collectionId, benchmarkId])
    if (!rows.length) {
      ;[rows] = await connection.query(sqlIsAssigned, [collectionId, benchmarkId])
    }
    if (rows.length) {
      assigned.push(benchmarkId)
    }
    else {
      await connection.query(`DELETE FROM collection_rev_map WHERE collectionId = ? and benchmarkId = ?`, [collectionId, benchmarkId])
      await connection.query(`DELETE FROM default_rev WHERE collectionId = ? and benchmarkId = ?`, [collectionId, benchmarkId])
    }
  }
  await _this.addDefaultRevs(connection, {collectionId, benchmarkIds: assigned})
}

module.exports.updateDefaultRev = async function (connection, {collectionId, collectionIds, benchmarkId}) {
  const predicates = []
  const binds = []
  let whereClause = ''
  if (collectionId) {
    predicates.push(`collectionId = ?`)
    binds.push(collectionId)
  }
  if (collectionIds?.length) {
    predicates.push(`collectionId IN ?`)
    binds.push([collectionIds])
  }
  if (benchmarkId) {
    predicates.push(`benchmarkId = ?`)
    binds.push(benchmarkId)
  }
  if (predicates.length > 0) {
    whereClause = `where  ${predicates.join(' and ')}`
  }
  const sqlDelete = `DELETE FROM default_rev ${whereClause}`
  const sqlInsert = `INSERT INTO default_rev(collectionId, benchmarkId, revId, revisionPinned) SELECT collectionId, benchmarkId, revId, revisionPinned FROM v_default_rev ${whereClause}`
  await (connection ?? _this.pool).query(sqlDelete, binds)
  await (connection ?? _this.pool).query(sqlInsert, binds)
  
}

module.exports.jsonArrayAggDistinct = function (valueStr) {
  return `cast(concat('[', group_concat(distinct ${valueStr}), ']') as json)`
}

module.exports.jsonArrayAgg = function ({value, orderBy = '', distinct = false}) {
  return `cast(concat('[', group_concat(${distinct ? 'distinct ' : ''}${value} ${orderBy ? `order by ${orderBy}` : ''}), ']') as json)`
}

module.exports.sqlGrantees = function ({collectionId, collectionIds, userId, username, nameMatch, includeColumnCollectionId = true, returnCte = false}) {
  const predicates = {
    statements: [],
    binds: []
  }
  if (collectionId) {
    predicates.statements.push('cg.collectionId = ?')
    predicates.binds.push(collectionId)
  }
  if (collectionIds) {
    predicates.statements.push('cg.collectionId IN (?)')
    predicates.binds.push(collectionIds)
  }
  if (userId) {
    predicates.statements.push('ud.userId = ?')
    predicates.binds.push(userId)
  }
  if (username) {
    let matchStr = '= ?'
    if ( nameMatch && nameMatch !== 'exact') {
      matchStr = 'LIKE ?'
      switch (nameMatch) {
        case 'startsWith':
          username = `${username}%`
          break
        case 'endsWith':
          username = `%${username}`
          break
        case 'contains':
          username = `%${username}%`
          break
      }
    }
    predicates.statements.push(`ud.username ${matchStr}`)
    predicates.binds.push(username)
  }

  // final query will be a UNION of sqlDirectGrants and sqlGroupGrants
  const sqlDirectGrants = `select 
  ${includeColumnCollectionId ? 'cg.collectionId,' : ''}
  cast(cg.userId as char) as userId,
  cg.roleId,
  json_array(json_object('userId', cast(ud.userId as char),'username', ud.username)) as grantees,
  json_array(cg.grantId) as grantIds
from
  collection_grant cg
  inner join enabled_collection c on (cg.collectionId = c.collectionId)
  left join user_data ud on cg.userId = ud.userId
where
    cg.userId is not null
    ${predicates.statements.length ? `and ${predicates.statements.join(' and ')}` : ''}`
  const sqlFormattedDirectGrants = mysql.format(sqlDirectGrants, predicates.binds)

  const sqlGroupGrants = `select
  ${includeColumnCollectionId ? 'collectionId,' : ''}
  userId,
  roleId,
  grantees,
  grantIds
from
  (select
    ROW_NUMBER() OVER(PARTITION BY ugu.userId, cg.collectionId ORDER BY cg.roleId desc) as rn,
    ${includeColumnCollectionId ? 'cg.collectionId,' : ''} 
    cast(ugu.userId as char) as userId, 
    cg.roleId,
    json_arrayagg(json_object('userGroupId', cast(cg.userGroupId as char),'name', ug.name)) OVER (PARTITION BY ugu.userId, cg.collectionId, cg.roleId) as grantees,
    json_arrayagg(cg.grantId) OVER (PARTITION BY ugu.userId, cg.collectionId, cg.roleId) as grantIds
from 
    collection_grant cg
    inner join enabled_collection c on cg.collectionId = c.collectionId
    left join user_group_user_map ugu on cg.userGroupId = ugu.userGroupId
    left join user_group ug on ugu.userGroupId = ug.userGroupId
    left join user_data ud on ugu.userId = ud.userId
    left join collection_grant cgDirect on (cg.collectionId = cgDirect.collectionId and ugu.userId = cgDirect.userId)
  where
    cg.userGroupId is not null
    and cgDirect.userId is null
    ${predicates.statements.length ? `and ${predicates.statements.join(' and ')}` : ''}
  ) dt
where
  dt.rn = 1`
  const sqlFormattedGroupGrants = mysql.format(sqlGroupGrants, predicates.binds)

  const sqlFormatted = `${sqlFormattedDirectGrants} union ${sqlFormattedGroupGrants}`
  return returnCte ? `cteGrantees as (${sqlFormatted})` : sqlFormatted
}

/**
 * Returns a SELECT with one row for each assignment (stig_asset_map row) covered by each access rule of
 * the given grants. Rules that name an Asset or a Label reach stig_asset_map through its assetId index.
 * Rules that name neither (one STIG across the Collection, or the whole Collection) start from the
 * Assets of the Collection. A condition wrapped in CASE cannot use an index, so the plain assetId
 * equalities must stay.
 * @param {Object} options
 * @param {string[]} options.columns - select list, may reference cga, cg, cla, cl, sa, a and any alias in joins
 * @param {string} [options.joins] - additional joins to cga or cg
 * @param {string} options.inClause - list or subquery of grantIds; appears twice in the returned SQL
 * @returns {string}
 */
module.exports.sqlAclRules = function ({columns, joins = '', inClause}) {
  const select = `select
	${columns.join(',\n\t')},
	case when cga.benchmarkId is not null then 1 else 0 end +
	  case when cga.assetId is not null then 1 else 0 end +
	  case when cga.assetId is not null and cga.benchmarkId is not null then 1 else 0 end +
	  case when cga.clId is not null then 1 else 0 end as specificity
from
	collection_grant_acl cga
	left join collection_grant cg on cga.grantId = cg.grantId
	left join collection_label_asset_map cla on cga.clId = cla.clId
	left join collection_label cl on cla.clId = cl.clId
	${joins}`
  const ruleCoversSa = `case when cga.assetId is not null 
		then cga.assetId = sa.assetId 
		else true
	  end and 
	  case when cga.benchmarkId is not null 
		then cga.benchmarkId = sa.benchmarkId
		else true
	  end and
	  case when cga.clId is not null 
		then cla.assetId = sa.assetId
		else true
	  end`
  return `${select}
	inner join stig_asset_map sa on (
	  sa.assetId = coalesce(cga.assetId, cla.assetId) and
	  ${ruleCoversSa})
	inner join enabled_asset a on sa.assetId = a.assetId and cg.collectionId = a.collectionId
where
	cga.grantId in (${inClause})
	and (cga.assetId is not null or cga.clId is not null)
union all
${select}
	inner join enabled_asset a on cg.collectionId = a.collectionId
	inner join stig_asset_map sa on (
	  sa.assetId = a.assetId and
	  ${ruleCoversSa})
where
	cga.grantId in (${inClause})
	and cga.assetId is null
	and cga.clId is null`
}

module.exports.cteAclEffective = function ({grantIds = [], includeColumnCollectionId = true, inClauseTable = 'cteGrantees', inClauseColumn = 'grantIds', inClauseUserId = ''}) {
  const inClause = grantIds.length ? '?' : `select jt.grantId from ${inClauseTable} left join json_table (${inClauseTable}.${inClauseColumn}, '$[*]' COLUMNS (grantId INT PATH '$')) jt on true${inClauseUserId ? ` where ${inClauseTable}.userId = ${inClauseUserId}` : ''}`
  const columns = ['sa.saId', 'cga.access']
  if (includeColumnCollectionId) columns.unshift('a.collectionId')
  const sql = `cteAclRules as (${_this.sqlAclRules({columns, inClause})}
),
cteAclRulesRanked as (
    select /*+ NO_MERGE() */ ${includeColumnCollectionId ? ' collectionId,' : ''}
		saId,
    access,
		row_number() over (partition by saId order by specificity desc, access asc) as rn
	from 
		cteAclRules),
cteAclEffective as (select${includeColumnCollectionId ? ' collectionId,' : ''} saId, access from cteAclRulesRanked where rn = 1 and access != 'none')`

  // inClause appears once in each branch of cteAclRules
  const sqlFormatted = mysql.format(sql, [grantIds, grantIds])
  return sqlFormatted
}

module.exports.selectInvalidUserIds = async function (userIds) {
  const sql = `select jt.inUserId as userId,ud.status from
JSON_TABLE(?,'$[*]' COLUMNS( inUserId INT PATH '$')) as jt
left join user_data ud on jt.inUserId = ud.userId
where ud.userId is null or ud.status='unavailable'`
  const [results] = await _this.pool.query(sql, [JSON.stringify(userIds)])
  return results
}

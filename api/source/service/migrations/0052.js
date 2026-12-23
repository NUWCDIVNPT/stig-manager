const path = require('path')
const MigrationHandler = require('./lib/MigrationHandler')
const logger = require('../../utils/logger')
const config = require('../../utils/config')

// Gives user_data.username a binary collation, so the username from an access token
// matches a user only when it is the same string.
//
// The column had the table default, utf8mb4_0900_ai_ci, which also matches usernames
// that differ in case, accents or character width (victim, Victim, víctim). An OIDC
// Provider can issue those to different accounts, and each must be a different user.
//
// utf8mb4_0900_bin compares code points and is NO PAD, so trailing spaces count too.
// It distinguishes everything the previous collation did, so the unique index on
// username cannot gain duplicates.
//
// A user whose stored username is not exactly the username in their tokens no longer
// matches it, and their next request creates a new user with no grants. This can be
// a pre-registered user whose username was entered in a different case. up() logs
// these users, from the claims of their last token, so an Application Manager can
// correct the stored username.

const upMigration = [
  `ALTER TABLE user_data MODIFY username varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin NOT NULL`
]

const downMigration = [
  `ALTER TABLE user_data MODIFY username varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL`
]

// The claims that can supply the username, in the order auth.js setupUser() reads them
const usernameClaims = [config.oauth.claims.username, 'preferred_username', config.oauth.claims.servicename, 'azp', 'client_id', 'clientId']

async function logUnmatchedUsernames (pool, migrationName) {
  const [rows] = await pool.query(`SELECT userId, username, lastClaims FROM user_data WHERE lastAccess IS NOT NULL`)
  const users = []
  for (const row of rows) {
    const tokenUsername = row.lastClaims?.[usernameClaims.find(claim => !!row.lastClaims?.[claim])]
    if (tokenUsername !== undefined && tokenUsername !== row.username) {
      users.push({ userId: row.userId, username: row.username, tokenUsername })
    }
  }
  if (users.length) {
    logger.writeWarn('mysql', 'migration', {
      name: migrationName,
      message: 'The stored username of these users differs from the username in their last token. Each will be created as a new user at their next request unless the stored username is changed to match.',
      users
    })
  }
}

const migrationHandler = new MigrationHandler(upMigration, downMigration)
module.exports = {
  up: async (pool) => {
    await migrationHandler.up(pool, __filename)
    await logUnmatchedUsernames(pool, path.basename(__filename, '.js'))
  },
  down: async (pool) => {
    await migrationHandler.down(pool, __filename)
  }
}

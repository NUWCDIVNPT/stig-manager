const MigrationHandler = require('./lib/MigrationHandler')

// Appends resultId and statusId to review.idx_asset_vcd so the Collection findings
// query (CollectionService.getFindingsByCollection) can select the failed and the
// accepted Reviews of an Asset from the index alone, without fetching each Review row.
//
// The leading columns are unchanged, so lookups on (assetId, version, checkDigest)
// and the foreign key on assetId use the index as before.
//
// The index is dropped and added in one statement because FK_REVIEWS_1 requires an
// index that starts with assetId to exist at all times. MySQL builds the new index
// in place; the time grows with the number of Reviews.

const upMigration = [
  `ALTER TABLE review
    DROP INDEX idx_asset_vcd,
    ADD INDEX idx_asset_vcd (assetId, \`version\`, checkDigest, resultId, statusId)`
]

const downMigration = [
  `ALTER TABLE review
    DROP INDEX idx_asset_vcd,
    ADD INDEX idx_asset_vcd (assetId, \`version\`, checkDigest)`
]

const migrationHandler = new MigrationHandler(upMigration, downMigration)
module.exports = {
  up: async (pool) => {
    await migrationHandler.up(pool, __filename)
  },
  down: async (pool) => {
    await migrationHandler.down(pool, __filename)
  }
}

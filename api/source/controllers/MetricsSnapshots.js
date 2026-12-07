const MetricsSnapshotsService = require('../service/MetricsSnapshotsService')
const Collection = require('./Collection')
const Security = require('../utils/roles')

// Snapshot reads require a Full or higher Grant (see the access model in
// MetricsSnapshotsService). Every handler is the same shape: check the Grant,
// mark the response privately cacheable for five minutes, and hand the
// validated query (the OpenAPI validator has already typed and defaulted it)
// to one service read.
function snapshotRead (serviceFn) {
  return async function (req, res, next) {
    try {
      const { collectionId } = await Collection.getCollectionInfoAndCheckPermission(req, Security.ROLES.Full)
      res.set('Cache-Control', 'private, max-age=300')
      res.json(await serviceFn({ collectionId, ...req.query }))
    }
    catch (e) {
      next(e)
    }
  }
}

module.exports.getMetricsSnapshotsIndex = snapshotRead(MetricsSnapshotsService.getIndex)
module.exports.getMetricsSnapshotsCollection = snapshotRead(MetricsSnapshotsService.getCollectionSeries)
module.exports.getMetricsSnapshotsStig = snapshotRead(MetricsSnapshotsService.getStigSeries)
module.exports.getMetricsSnapshotsStigAsset = snapshotRead(MetricsSnapshotsService.getStigAssetSeries)

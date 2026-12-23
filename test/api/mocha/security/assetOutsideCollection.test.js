/**
 * Requests that name an Asset outside the Collection in the URL path.
 *
 * The API must answer these the same way it answers a request naming an assetId that does
 * not exist: 403, with the same body.
 */

import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { iterations } from '../iterations.js'
import { expect } from 'chai'

const collectionId = reference.testCollection.collectionId
const ruleId = reference.testCollection.ruleId
const unknownAssetId = '99999999'
const user = Object.fromEntries(iterations.map(i => [i.name, i]))

// An Asset in a new Collection where only stigmanadmin has a grant
async function createForeignAsset () {
  const collection = await utils.createTempCollection({
    name: 'foreignCollection' + utils.getUUIDSubString(),
    description: '',
    settings: {
      fields: { detail: { enabled: 'always', required: 'findings' }, comment: { enabled: 'always', required: 'findings' } },
      status: { canAccept: true, minAcceptGrant: 2, resetCriteria: 'result' },
      history: { maxReviews: 11 }
    },
    metadata: {},
    grants: [{ userId: user.stigmanadmin.userId, roleId: 4 }],
    labels: []
  })
  const asset = await utils.createTempAsset({
    name: 'foreignAsset' + utils.getUUIDSubString(),
    collectionId: collection.collectionId,
    description: '',
    ip: '1.1.1.1',
    noncomputing: false,
    labelNames: [],
    metadata: {},
    stigs: [reference.benchmark]
  })
  await utils.putReviewByAssetRule(collection.collectionId, asset.assetId, ruleId, {
    result: 'pass', detail: 'foreign', comment: '', status: 'saved'
  })
  return { collectionId: collection.collectionId, assetId: asset.assetId }
}

describe('Review writes for an Asset whose Collection was deleted', function () {
  let orphan
  const review = { result: 'pass', detail: 'detail', comment: 'comment', status: 'saved' }
  const requests = [
    { name: 'postReviewsByAsset', method: 'POST', path: assetId => assetId, body: [{ ruleId, ...review }] },
    { name: 'putReviewByAssetRule', method: 'PUT', path: assetId => `${assetId}/${ruleId}`, body: review },
    { name: 'patchReviewByAssetRule', method: 'PATCH', path: assetId => `${assetId}/${ruleId}`, body: { detail: 'detail' } }
  ]

  before(async function () {
    await utils.loadAppData()
    orphan = await createForeignAsset()
    await utils.deleteCollection(orphan.collectionId)
  })

  for (const { name, method, path, body } of requests) {
    for (const iteration of [user.stigmanadmin, user.lvl1, user.lvl2]) {
      it(`${name} returns the same 403 as for an unknown Asset, iteration:${iteration.name}`, async function () {
        const base = `${config.baseUrl}/collections/${collectionId}/reviews`
        const orphaned = await utils.executeRequest(`${base}/${path(orphan.assetId)}`, method, iteration.token, body)
        const unknown = await utils.executeRequest(`${base}/${path(unknownAssetId)}`, method, iteration.token, body)
        expect(orphaned.status).to.eql(403)
        expect(unknown.status).to.eql(403)
        expect(orphaned.body).to.eql(unknown.body)
      })
    }
  }
})

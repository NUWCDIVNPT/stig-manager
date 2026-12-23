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

describe('Review reads for an Asset in another Collection', function () {
  let foreign, orphan

  before(async function () {
    await utils.loadAppData()
    foreign = await createForeignAsset()
    orphan = await createForeignAsset()
    await utils.deleteCollection(orphan.collectionId)
  })

  for (const { name, suffix } of [
    { name: 'getReviewsByAsset', suffix: '' },
    { name: 'getReviewByAssetRule', suffix: `/${ruleId}` }
  ]) {
    // stigmanadmin has a grant in both Collections, the others only in the one in the path
    for (const iteration of [user.stigmanadmin, user.lvl1, user.lvl2]) {
      const get = assetId => utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${assetId}${suffix}`, 'GET', iteration.token)

      it(`${name} returns the same 403 as for an unknown Asset, iteration:${iteration.name}`, async function () {
        const unknown = await get(unknownAssetId)
        expect(unknown.status).to.eql(403)
        for (const assetId of [foreign.assetId, orphan.assetId]) {
          const res = await get(assetId)
          expect(res.status).to.eql(403)
          expect(res.body).to.eql(unknown.body)
        }
      })
      it(`${name} still returns 200 for an Asset in the Collection, iteration:${iteration.name}`, async function () {
        const res = await get(reference.testAsset.assetId)
        expect(res.status).to.eql(200)
      })
    }
  }

  it('getReviewByAssetRule still returns 204 for an Asset in the Collection that has no Review', async function () {
    const res = await utils.executeRequest(
      `${config.baseUrl}/collections/${collectionId}/reviews/${reference.testAsset.assetId}/SV-0r0_rule`, 'GET', user.lvl2.token)
    expect(res.status).to.eql(204)
  })
})

describe('Archive and export-to requests for an Asset in another Collection', function () {
  let foreign, orphan

  before(async function () {
    await utils.loadAppData()
    foreign = await createForeignAsset()
    orphan = await createForeignAsset()
    await utils.deleteCollection(orphan.collectionId)
  })

  const exportTo = `export-to/${reference.scrapCollection.collectionId}`
  for (const { path, iteration } of [
    { path: 'archive/ckl', iteration: user.lvl1 },
    { path: 'archive/ckl', iteration: user.lvl2 },
    { path: 'archive/ckl?mode=multi', iteration: user.lvl2 },
    { path: 'archive/cklb', iteration: user.lvl2 },
    { path: 'archive/xccdf', iteration: user.lvl2 },
    // export-to also requires a Manage grant in the destination
    { path: exportTo, iteration: user.lvl4 },
    { path: exportTo, iteration: user.stigmanadmin }
  ]) {
    it(`${path} returns the same 403 as for an unknown Asset, iteration:${iteration.name}`, async function () {
      const post = body => utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/${path}`, 'POST', iteration.token, body)
      const own = { assetId: reference.testAsset.assetId }
      const unknown = await post([{ assetId: unknownAssetId }])
      expect(unknown.status).to.eql(403)
      for (const assetId of [foreign.assetId, orphan.assetId]) {
        for (const body of [[{ assetId }], [own, { assetId }], [{ assetId, stigs: ['Not_A_STIG'] }]]) {
          const res = await post(body)
          expect(res.status).to.eql(403)
          expect(res.body).to.eql(unknown.body)
        }
      }
    })
  }
})

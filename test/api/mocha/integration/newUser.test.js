import MockOidc from '../../../utils/mockOidc.js'
import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { expect } from 'chai'

const oidc = new MockOidc({ keyCount: 0, includeInsecureKid: true })

const collectionId = reference.testCollection.collectionId
const assetId = reference.testAsset.assetId
const benchmarkId = reference.testCollection.benchmark
const ruleId = reference.testCollection.ruleId

const review = { result: 'pass', detail: 'detail', comment: 'comment', status: 'saved' }
const asset = {
  name: 'newUserAsset',
  collectionId,
  description: 'test',
  ip: '1.1.1.1',
  noncomputing: false,
  labelNames: [],
  metadata: {},
  stigs: []
}

// Each request is the first one made by its user, who has no row in the database yet
const requests = [
  { name: 'getCollection', method: 'GET', path: `/collections/${collectionId}` },
  { name: 'getChecklistByCollectionStig', method: 'GET', path: `/collections/${collectionId}/checklists/${benchmarkId}/latest` },
  { name: 'getMetricsSummaryByCollection', method: 'GET', path: `/collections/${collectionId}/metrics/summary` },
  { name: 'getAsset', method: 'GET', path: `/assets/${assetId}` },
  { name: 'getAssets', method: 'GET', path: `/assets?collectionId=${collectionId}` },
  { name: 'createAsset', method: 'POST', path: '/assets', body: asset },
  { name: 'updateAsset', method: 'PATCH', path: `/assets/${assetId}`, body: { description: 'changed' } },
  { name: 'postReviewsByAsset', method: 'POST', path: `/collections/${collectionId}/reviews/${assetId}`, body: [{ ruleId, ...review }] },
  { name: 'putReviewByAssetRule', method: 'PUT', path: `/collections/${collectionId}/reviews/${assetId}/${ruleId}`, body: review }
]

describe('First request from a new user', () => {

  before(async function () {
    await utils.loadAppData()
  })

  for (const { name, method, path, body } of requests) {
    it(`${name} should respond 403, as it does for the user's second request`, async () => {
      const token = oidc.getToken({ username: `newUser-${name}`, privileges: [] })
      const first = await utils.executeRequest(`${config.baseUrl}${path}`, method, token, body)
      expect(first.status).to.equal(403)
      const second = await utils.executeRequest(`${config.baseUrl}${path}`, method, token, body)
      expect(second.status).to.equal(403)
      expect(second.body).to.eql(first.body)
    })
  }

  it('getCollections should respond with an empty list', async () => {
    const token = oidc.getToken({ username: 'newUser-getCollections', privileges: [] })
    const res = await utils.executeRequest(`${config.baseUrl}/collections`, 'GET', token)
    expect(res.status).to.equal(200)
    expect(res.body).to.eql([])
  })
})

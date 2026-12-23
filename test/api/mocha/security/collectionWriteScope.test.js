/**
 * Security Regression Tests: Collection write operations require the write scope
 *
 * createCollectionLabel  (POST /collections/{collectionId}/labels)
 * createCollectionLabels (POST /collections/{collectionId}/labels/batch)
 * exportToCollection     (POST /collections/{collectionId}/export-to/{dstCollectionId})
 *
 * Each operation writes data, so a token limited to stig-manager:collection:read must be
 * rejected with 403 even when the user's Grant would allow the operation, and a token with
 * stig-manager:collection must be accepted.
 */

import MockOidc from '../../../utils/mockOidc.js'
import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { expect } from 'chai'

const oidc = new MockOidc({ keyCount: 0, includeInsecureKid: true })

// lvl4 is an Owner of both the source and destination Collections
const getToken = (scope) => oidc.getToken({ username: 'lvl4', privileges: [], scope })
const readToken = getToken('stig-manager:collection:read')
const writeToken = getToken('stig-manager:collection')

const srcCollectionId = reference.testCollection.collectionId
const dstCollectionId = reference.scrapCollection.collectionId
const labelsUrl = `${config.baseUrl}/collections/${dstCollectionId}/labels`
const assetsUrl = `${config.baseUrl}/assets?collectionId=${dstCollectionId}`

const operations = [
  {
    operationId: 'createCollectionLabel',
    url: labelsUrl,
    body: { name: 'scope-single', description: 'scope test', color: 'aa34cc' },
    successStatus: 201,
    readBackUrl: labelsUrl,
    createdName: 'scope-single'
  },
  {
    operationId: 'createCollectionLabels',
    url: `${labelsUrl}/batch`,
    body: [{ name: 'scope-batch', description: 'scope test', color: 'aa34cc' }],
    successStatus: 201,
    readBackUrl: labelsUrl,
    createdName: 'scope-batch'
  },
  {
    operationId: 'exportToCollection',
    url: `${config.baseUrl}/collections/${srcCollectionId}/export-to/${dstCollectionId}`,
    body: [{ assetId: reference.testAsset.assetId }],
    successStatus: 200,
    readBackUrl: assetsUrl,
    createdName: reference.testAsset.name
  }
]

const getNames = async (url) => {
  const res = await utils.executeRequest(url, 'GET', readToken)
  expect(res.status).to.equal(200)
  return res.body.map(item => item.name)
}

describe('SECURITY - Collection write operations require stig-manager:collection', function () {

  before(async function () {
    await utils.loadAppData()
  })

  for (const { operationId, url, body, successStatus, readBackUrl, createdName } of operations) {
    describe(operationId, function () {

      it('should reject a token with only stig-manager:collection:read and write nothing', async function () {
        const res = await utils.executeRequest(url, 'POST', readToken, body)
        expect(res.status).to.equal(403)
        expect(res.body.error).to.equal('Required scopes were not found in token.')
        expect(await getNames(readBackUrl)).to.not.include(createdName)
      })

      it('should accept a token with stig-manager:collection', async function () {
        const res = await utils.executeRequest(url, 'POST', writeToken, body)
        expect(res.status).to.equal(successStatus)
        expect(await getNames(readBackUrl)).to.include(createdName)
      })
    })
  }
})

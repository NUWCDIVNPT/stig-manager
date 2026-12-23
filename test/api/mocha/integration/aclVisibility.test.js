import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { iterations } from '../iterations.js'
import { expect } from 'chai'

const restricted = iterations.find(i => i.name === 'lvl1')
const full = iterations.find(i => i.name === 'lvl2')

const collectionId = reference.testCollection.collectionId
const vpn = 'VPN_SRG_TEST'
const windows = 'Windows_10_STIG_TEST'

// Assets 42, 62 and 154 are each assigned VPN_SRG_TEST and Windows_10_STIG_TEST. Asset 29 has no STIGs, so no rule can match it.
const assetRw = '42'
const assetR = '62'
const assetNone = '154'
const assetNoStigs = '29'
const allAssets = [assetNoStigs, assetRw, assetR, assetNone]

const setAcl = async (grantId, acl) => {
  const res = await utils.executeRequest(`${config.baseUrl}/collections/${collectionId}/grants/${grantId}/acl`, 'PUT', config.adminToken, acl)
  expect(res.status).to.eql(200)
}

const getProjections = async (token) => {
  const res = await utils.executeRequest(`${config.baseUrl}/collections/${collectionId}?projection=assets&projection=stigs&projection=statistics`, 'GET', token)
  expect(res.status).to.eql(200)
  return {
    assetIds: res.body.assets.map(a => a.assetId),
    benchmarkIds: res.body.stigs.map(s => s.benchmarkId),
    stigs: res.body.stigs,
    statistics: res.body.statistics
  }
}

const getMetadata = (assetId, path, token) =>
  utils.executeRequest(`${config.baseUrl}/assets/${assetId}/metadata${path}`, 'GET', token)

const setAssetMetadata = async () => {
  for (const assetId of allAssets) {
    const res = await utils.executeRequest(`${config.baseUrl}/assets/${assetId}/metadata`, 'PUT', config.adminToken, { testKey: `value-${assetId}` })
    expect(res.status).to.eql(200)
  }
}

const itReturnsMetadata = (assetId, token, description) => {
  it(`should return metadata, keys and value for ${description}`, async function () {
    const metadata = await getMetadata(assetId, '', token)
    expect(metadata.status).to.eql(200)
    expect(metadata.body).to.eql({ testKey: `value-${assetId}` })
    const keys = await getMetadata(assetId, '/keys', token)
    expect(keys.status).to.eql(200)
    expect(keys.body).to.eql(['testKey'])
    const value = await getMetadata(assetId, '/keys/testKey', token)
    expect(value.status).to.eql(200)
    expect(value.body).to.eql(`value-${assetId}`)
  })
}

const itRejectsMetadata = (assetId, token, description) => {
  for (const path of ['', '/keys', '/keys/testKey']) {
    it(`should return 403 from /metadata${path} for ${description}`, async function () {
      const res = await getMetadata(assetId, path, token)
      expect(res.status).to.eql(403)
    })
  }
}

describe('Effective ACL applied to Collection projections and Asset metadata', function () {

  before(async function () {
    await utils.loadAppData()
    await setAssetMetadata()
  })

  describe('Restricted user, rules with rw, r and none access', function () {
    before(async function () {
      await setAcl(restricted.grantId, [
        { assetId: assetRw, benchmarkId: vpn, access: 'rw' },
        { assetId: assetR, benchmarkId: vpn, access: 'r' },
        { assetId: assetNone, benchmarkId: vpn, access: 'none' },
        { benchmarkId: windows, access: 'none' }
      ])
    })

    it('should project only Assets having rw or r access', async function () {
      const { assetIds, statistics } = await getProjections(restricted.token)
      expect(assetIds).to.have.members([assetRw, assetR])
      expect(statistics.assetCount).to.eql(2)
    })

    it('should project only STIGs having rw or r access', async function () {
      const { benchmarkIds } = await getProjections(restricted.token)
      expect(benchmarkIds).to.eql([vpn])
    })

    itReturnsMetadata(assetRw, restricted.token, 'an Asset with rw access')
    itReturnsMetadata(assetR, restricted.token, 'an Asset with r access')
    itRejectsMetadata(assetNone, restricted.token, 'an Asset with none access')
    itRejectsMetadata(assetNoStigs, restricted.token, 'an Asset with no STIGs')
  })

  describe('Restricted user, broad rw rule with a more specific none rule', function () {
    before(async function () {
      await setAcl(restricted.grantId, [
        { benchmarkId: vpn, access: 'rw' },
        { assetId: assetNone, benchmarkId: vpn, access: 'none' }
      ])
    })

    it('should not project the Asset matched by the more specific rule', async function () {
      const { assetIds, benchmarkIds } = await getProjections(restricted.token)
      expect(assetIds).to.have.members([assetRw, assetR])
      expect(benchmarkIds).to.eql([vpn])
    })

    itReturnsMetadata(assetRw, restricted.token, 'an Asset matched by the broad rule')
    itRejectsMetadata(assetNone, restricted.token, 'the Asset matched by the more specific rule')
  })

  describe('Restricted user, only a none rule', function () {
    before(async function () {
      await setAcl(restricted.grantId, [{ benchmarkId: vpn, access: 'none' }])
    })

    it('should project no Assets and no STIGs', async function () {
      const { assetIds, benchmarkIds } = await getProjections(restricted.token)
      expect(assetIds).to.eql([])
      expect(benchmarkIds).to.eql([])
    })

    itRejectsMetadata(assetRw, restricted.token, 'an Asset with a STIG matched by no rule')
  })

  describe('Full user, with an r rule', function () {
    before(async function () {
      await setAcl(full.grantId, [{ assetId: assetR, benchmarkId: vpn, access: 'r' }])
    })

    it('should project every Asset and STIG in the Collection', async function () {
      const { assetIds, benchmarkIds } = await getProjections(full.token)
      expect(assetIds).to.have.members(allAssets)
      expect(benchmarkIds).to.have.members([vpn, windows])
    })

    for (const assetId of allAssets) {
      itReturnsMetadata(assetId, full.token, `Asset ${assetId}`)
    }
  })
})

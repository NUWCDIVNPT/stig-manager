import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { expect } from 'chai'
import { readFileSync } from 'node:fs'

// admin: Application Manager + Owner grant on testCollection (collectionId=21)
const admin = {
  name: 'admin',
  grant: 'Owner',
  token:
    'eyJhbGciOiJSUzI1NiIsInR5cCIgOiAiSldUIiwia2lkIiA6ICJGSjg2R2NGM2pUYk5MT2NvNE52WmtVQ0lVbWZZQ3FvcXRPUWVNZmJoTmxFIn0.eyJleHAiOjE4NjQ2ODEwMzUsImlhdCI6MTY3MDU0MDIzNiwiYXV0aF90aW1lIjoxNjcwNTQwMjM1LCJqdGkiOiI0N2Y5YWE3ZC1iYWM0LTQwOTgtOWJlOC1hY2U3NTUxM2FhN2YiLCJpc3MiOiJodHRwOi8vbG9jYWxob3N0OjgwODAvYXV0aC9yZWFsbXMvc3RpZ21hbiIsImF1ZCI6WyJyZWFsbS1tYW5hZ2VtZW50IiwiYWNjb3VudCJdLCJzdWIiOiJiN2M3OGE2Mi1iODRmLTQ1NzgtYTk4My0yZWJjNjZmZDllZmUiLCJ0eXAiOiJCZWFyZXIiLCJhenAiOiJzdGlnLW1hbmFnZXIiLCJub25jZSI6IjMzNzhkYWZmLTA0MDQtNDNiMy1iNGFiLWVlMzFmZjczNDBhYyIsInNlc3Npb25fc3RhdGUiOiI4NzM2NWIzMy0yYzc2LTRiM2MtODQ4NS1mYmE1ZGJmZjRiOWYiLCJhY3IiOiIwIiwicmVhbG1fYWNjZXNzIjp7InJvbGVzIjpbImNyZWF0ZV9jb2xsZWN0aW9uIiwiZGVmYXVsdC1yb2xlcy1zdGlnbWFuIiwiYWRtaW4iXX0sInJlc291cmNlX2FjY2VzcyI6eyJyZWFsbS1tYW5hZ2VtZW50Ijp7InJvbGVzIjpbInZpZXctdXNlcnMiLCJxdWVyeS1ncm91cHMiLCJxdWVyeS11c2VycyJdfSwiYWNjb3VudCI6eyJyb2xlcyI6WyJtYW5hZ2UtYWNjb3VudCIsIm1hbmFnZS1hY2NvdW50LWxpbmtzIiwidmlldy1wcm9maWxlIl19fSwic2NvcGUiOiJvcGVuaWQgc3RpZy1tYW5hZ2VyOmNvbGxlY3Rpb24gc3RpZy1tYW5hZ2VyOnN0aWc6cmVhZCBzdGlnLW1hbmFnZXI6dXNlcjpyZWFkIHN0aWctbWFuYWdlcjpvcCBzdGlnLW1hbmFnZXI6Y29sbGVjdGlvbjpyZWFkIHN0aWctbWFuYWdlcjpvcDpyZWFkIHN0aWctbWFuYWdlcjp1c2VyIHN0aWctbWFuYWdlciBzdGlnLW1hbmFnZXI6c3RpZyIsInNpZCI6Ijg3MzY1YjMzLTJjNzYtNGIzYy04NDg1LWZiYTVkYmZmNGI5ZiIsIm5hbWUiOiJTVElHTUFOIEFkbWluIiwicHJlZmVycmVkX3VzZXJuYW1lIjoic3RpZ21hbmFkbWluIiwiZ2l2ZW5fbmFtZSI6IlNUSUdNQU4iLCJmYW1pbHlfbmFtZSI6IkFkbWluIn0.a1XwJZw_FIzwMXKo-Dr-n11me5ut-SF9ni7ylX-7t7AVrH1eAqyBxX9DXaxFK0xs6YOhoPsh9NyW8UFVaYgtF68Ps6yzoiqFEeiRXkpN5ygICN3H3z6r-YwanLlEeaYR3P2EtHRcrBtCnt0VEKKbGPWOfeiNCVe3etlp9-NQo44'
}

// lvl3: Manage grant (roleId=3) on testCollection (collectionId=21), no Application Manager role
const lvl3 = {
  name: 'lvl3',
  grant: 'Manage',
  token:
    'eyJhbGciOiJSUzI1NiIsInR5cCIgOiAiSldUIiwia2lkIiA6ICJGSjg2R2NGM2pUYk5MT2NvNE52WmtVQ0lVbWZZQ3FvcXRPUWVNZmJoTmxFIn0.eyJleHAiOjE4NjQ3MDkxMjUsImlhdCI6MTY3MDU2ODMyNSwiYXV0aF90aW1lIjoxNjcwNTY4MzI1LCJqdGkiOiI4NTI5MjZmZi0xYzM4LTQwMDYtOTYwYi1kOWE0YmNhMjcxZjkiLCJpc3MiOiJodHRwOi8vbG9jYWxob3N0OjgwODAvYXV0aC9yZWFsbXMvc3RpZ21hbiIsImF1ZCI6WyJyZWFsbS1tYW5hZ2VtZW50IiwiYWNjb3VudCJdLCJzdWIiOiIzNWZhYmMwNi0wNzZlLTRmZjQtOGJkZS1mMzI1ZWE3ZGQ0ZmIiLCJ0eXAiOiJCZWFyZXIiLCJhenAiOiJzdGlnLW1hbmFnZXIiLCJub25jZSI6IjQxNmMwYmJkLTJmNjktNGZkMC04MmE1LTdjZDBmNmRlNzUzNSIsInNlc3Npb25fc3RhdGUiOiIzMThkOGNmZi0wY2U1LTQ3MzktODEyYy1iNWI0NjdlMWQ2YzEiLCJhY3IiOiIwIiwicmVhbG1fYWNjZXNzIjp7InJvbGVzIjpbImRlZmF1bHQtcm9sZXMtc3RpZ21hbiJdfSwicmVzb3VyY2VfYWNjZXNzIjp7InJlYWxtLW1hbmFnZW1lbnQiOnsicm9sZXMiOlsidmlldy11c2VycyIsInF1ZXJ5LWdyb3VwcyIsInF1ZXJ5LXVzZXJzIl19LCJhY2NvdW50Ijp7InJvbGVzIjpbIm1hbmFnZS1hY2NvdW50IiwibWFuYWdlLWFjY291bnQtbGlua3MiLCJ2aWV3LXByb2ZpbGUiXX19LCJzY29wZSI6Im9wZW5pZCBzdGlnLW1hbmFnZXI6Y29sbGVjdGlvbiBzdGlnLW1hbmFnZXI6c3RpZzpyZWFkIHN0aWctbWFuYWdlcjp1c2VyOnJlYWQgc3RpZy1tYW5hZ2VyOmNvbGxlY3Rpb246cmVhZCIsInNpZCI6IjMxOGQ4Y2ZmLTBjZTUtNDczOS04MTJjLWI1YjQ2N2UxZDZjMSIsInByZWZlcnJlZF91c2VybmFtZSI6Imx2bDMifQ.KduimV7h4DSySAWBbWlpN1xwbfXBfNsscvx2qIx9SVAeZFSGbPZ0JtgThD9uray9xZjrk6qLNYnkoVyYQLS4M-pg8IlFp5yKJBCIeCpcTxA25MdV5VwZQcCD9pgwtEav-cgaDD2Ue6cHj_02cQGMClsfkJ2SuOUJ9nIu4B3m3Qk'
}

// lvl1: Restricted grant (roleId=1) on testCollection (collectionId=21)
const lvl1 = {
  name: 'lvl1',
  grant: 'Restricted',
  token:
    'eyJhbGciOiJSUzI1NiIsInR5cCIgOiAiSldUIiwia2lkIiA6ICJGSjg2R2NGM2pUYk5MT2NvNE52WmtVQ0lVbWZZQ3FvcXRPUWVNZmJoTmxFIn0.eyJleHAiOjE4NjQ3MDg5ODQsImlhdCI6MTY3MDU2ODE4NCwiYXV0aF90aW1lIjoxNjcwNTY4MTg0LCJqdGkiOiIxMDhmMDc2MC0wYmY5LTRkZjEtYjE0My05NjgzNmJmYmMzNjMiLCJpc3MiOiJodHRwOi8vbG9jYWxob3N0OjgwODAvYXV0aC9yZWFsbXMvc3RpZ21hbiIsImF1ZCI6WyJyZWFsbS1tYW5hZ2VtZW50IiwiYWNjb3VudCJdLCJzdWIiOiJlM2FlMjdiOC1kYTIwLTRjNDItOWRmOC02MDg5ZjcwZjc2M2IiLCJ0eXAiOiJCZWFyZXIiLCJhenAiOiJzdGlnLW1hbmFnZXIiLCJub25jZSI6IjE0ZmE5ZDdkLTBmZTAtNDQyNi04ZmQ5LTY5ZDc0YTZmMzQ2NCIsInNlc3Npb25fc3RhdGUiOiJiNGEzYWNmMS05ZGM3LTQ1ZTEtOThmOC1kMzUzNjJhZWM0YzciLCJhY3IiOiIxIiwicmVhbG1fYWNjZXNzIjp7InJvbGVzIjpbImRlZmF1bHQtcm9sZXMtc3RpZ21hbiJdfSwicmVzb3VyY2VfYWNjZXNzIjp7InJlYWxtLW1hbmFnZW1lbnQiOnsicm9sZXMiOlsidmlldy11c2VycyIsInF1ZXJ5LWdyb3VwcyIsInF1ZXJ5LXVzZXJzIl19LCJhY2NvdW50Ijp7InJvbGVzIjpbIm1hbmFnZS1hY2NvdW50IiwibWFuYWdlLWFjY291bnQtbGlua3MiLCJ2aWV3LXByb2ZpbGUiXX19LCJzY29wZSI6Im9wZW5pZCBzdGlnLW1hbmFnZXI6Y29sbGVjdGlvbiBzdGlnLW1hbmFnZXI6c3RpZzpyZWFkIHN0aWctbWFuYWdlcjp1c2VyOnJlYWQgc3RpZy1tYW5hZ2VyOmNvbGxlY3Rpb246cmVhZCIsInNpZCI6ImI0YTNhY2YxLTlkYzctNDVlMS05OGY4LWQzNTM2MmFlYzRjNyIsIm5hbWUiOiJyZXN0cmljdGVkIiwicHJlZmVycmVkX3VzZXJuYW1lIjoibHZsMSIsImdpdmVuX25hbWUiOiJyZXN0cmljdGVkIn0.OqLARi5ILt3j2rMikXy0ECTTqjWco0-CrMwzE88gUv2i8rVO9kMgVsXbtPk2L2c9NNNujnxqg7QIr2_sqA51saTrZHvzXcsT8lBruf74OubRMwcTQqJap-COmrzb60S7512k0WfKTYlHsoCn_uAzOb9sp8Trjr0NksU8OXCElDU'
}

const collectionId = reference.testCollection.collectionId
const baseConfigUrl = `${config.baseUrl}/collections/${collectionId}/tasks/review-aging/config`
const baseOutputUrl = `${config.baseUrl}/collections/${collectionId}/tasks/review-aging/output`

const sampleConfig = [
  {
    triggerField: 'ts',
    triggerInterval: 86400,
    triggerAction: 'update',
    updateField: 'status',
    updateValue: 'saved',
    enabled: true
  }
]

describe('Collection Task Config - /collections/{collectionId}/tasks/review-aging/config', function () {

  beforeEach(async function () {
    await utils.loadAppData()
  })

  afterEach(async function () {
    // Clean up any config set during tests
    await utils.executeRequest(baseConfigUrl, 'DELETE', admin.token)
  })

  describe('GET getCollectionTaskConfigReviewAging', function () {
    it('should return 404 when no config exists', async function () {
      const res = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
      expect(res.status).to.eql(404)
    })

    it('should return config after PUT', async function () {
      await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, sampleConfig)
      const res = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
      expect(res.status).to.eql(200)
      expect(res.body).to.be.an('array').with.length(1)
      expect(res.body[0]).to.have.property('triggerField', 'ts')
      expect(res.body[0]).to.have.property('enabled', true)
    })

    it('should allow Manage grant user to GET config', async function () {
      await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, sampleConfig)
      const res = await utils.executeRequest(baseConfigUrl, 'GET', lvl3.token)
      expect(res.status).to.eql(200)
    })

    it('should deny Restricted grant user GET config (403)', async function () {
      const res = await utils.executeRequest(baseConfigUrl, 'GET', lvl1.token)
      expect(res.status).to.eql(403)
    })
  })

  describe('PUT putCollectionTaskConfigReviewAging', function () {
    it('should set config and return it', async function () {
      const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, sampleConfig)
      expect(res.status).to.eql(200)
      expect(res.body).to.be.an('array').with.length(1)
      expect(res.body[0]).to.have.property('triggerField', 'ts')
      expect(res.body[0]).to.have.property('triggerInterval', 86400)
      expect(res.body[0]).to.have.property('triggerAction', 'update')
      expect(res.body[0]).to.have.property('updateField', 'status')
      expect(res.body[0]).to.have.property('updateValue', 'saved')
      expect(res.body[0]).to.have.property('enabled', true)
      expect(res.body[0]).to.not.have.property('triggerBasis')
      expect(res.body[0]).to.not.have.property('updateFilter')
      expect(res.body[0]).to.not.have.property('target')
    })

    it('should overwrite config on second PUT', async function () {
      await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, sampleConfig)
      const newConfig = [
        {
          triggerField: 'statusTs',
          triggerInterval: 3600,
          triggerAction: 'delete',
          enabled: false
        }
      ]
      const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, newConfig)
      expect(res.status).to.eql(200)
      expect(res.body[0]).to.have.property('triggerField', 'statusTs')
      expect(res.body[0]).to.have.property('enabled', false)

      const getRes = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
      expect(getRes.body[0]).to.have.property('triggerInterval', 3600)
    })

    it('should deny Manage grant user PUT config (403)', async function () {
      const res = await utils.executeRequest(baseConfigUrl, 'PUT', lvl3.token, sampleConfig)
      expect(res.status).to.eql(403)
    })

    it('should return 400 for invalid triggerField', async function () {
      const invalidConfig = [{ ...sampleConfig[0], triggerField: 'invalidField' }]
      const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, invalidConfig)
      expect(res.status).to.eql(400)
    })

    // Intervals below one hour are rejected; 0 would put the cutoff at "now" and match every review in scope
    for (const rule of [
      { triggerField: 'ts', triggerAction: 'delete', enabled: true },
      { triggerField: 'ts', triggerAction: 'update', updateField: 'status', updateValue: 'saved', enabled: true },
      { triggerField: 'ts', triggerAction: 'update', updateField: 'result', updateValue: 'notchecked', enabled: true }
    ]) {
      const ruleType = rule.updateField ? `update ${rule.updateField}` : 'delete'
      for (const interval of [0, 3599]) {
        it(`should return 400 for triggerInterval ${interval} (${ruleType})`, async function () {
          const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, [{ ...rule, triggerInterval: interval }])
          expect(res.status).to.eql(400)
        })
      }

      it(`should accept triggerInterval 3600 (${ruleType})`, async function () {
        const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, [{ ...rule, triggerInterval: 3600 }])
        expect(res.status).to.eql(200)
        expect(res.body[0]).to.have.property('triggerInterval', 3600)
      })
    }

    it('should accept a config with a benchmark target and return it expanded', async function () {
      const configWithTarget = [{ ...sampleConfig[0], target: { benchmarkId: 'VPN_SRG_TEST' } }]
      const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, configWithTarget)
      expect(res.status).to.eql(200)
      expect(res.body[0]).to.have.property('target')
      expect(res.body[0].target).to.have.property('benchmarkId', 'VPN_SRG_TEST')
    })

    it('should return 422 for a target referencing an asset not in the collection', async function () {
      const invalidConfig = [{ ...sampleConfig[0], target: { assetId: '99999' } }]
      const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, invalidConfig)
      expect(res.status).to.eql(422)
    })
  })

  describe('DELETE deleteCollectionTaskConfigReviewAging', function () {
    it('should delete config and subsequent GET returns 404', async function () {
      await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, sampleConfig)
      const delRes = await utils.executeRequest(baseConfigUrl, 'DELETE', admin.token)
      expect(delRes.status).to.eql(204)

      const getRes = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
      expect(getRes.status).to.eql(404)
    })

    it('should return 404 when deleting nonexistent config', async function () {
      const res = await utils.executeRequest(baseConfigUrl, 'DELETE', admin.token)
      expect(res.status).to.eql(404)
    })

    it('should deny Manage grant user DELETE config (403)', async function () {
      await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, sampleConfig)
      const res = await utils.executeRequest(baseConfigUrl, 'DELETE', lvl3.token)
      expect(res.status).to.eql(403)
    })
  })
})

describe('Collection Task Config - rules targeting Assets that left the Collection', function () {

  const assetId = reference.testAsset.assetId
  const otherCollectionId = reference.scrapCollection.collectionId
  const otherConfigUrl = `${config.baseUrl}/collections/${otherCollectionId}/tasks/review-aging/config`
  const assetUrl = `${config.baseUrl}/assets/${assetId}`

  const rule = (title, target) => ({ ...sampleConfig[0], title, ...(target && { target }) })
  const titles = res => res.body.map(r => r.title)

  // Convert the GET response to the PUT request, as a client would
  const toPut = body => body.map(({ target, ...rest }) => {
    if (!target) return rest
    const { asset, label, ...putTarget } = target
    if (asset) putTarget.assetId = asset.assetId
    if (label) putTarget.labelId = label.labelId
    return { ...rest, target: putTarget }
  })

  // Load the test data with records in review_aging_rule that the API would not accept
  const loadAppDataWithRules = async function (rules) {
    const file = new URL('../../appdata/appdata.jsonl', import.meta.url)
    const lines = readFileSync(file, 'utf-8').split('\n')
    const idx = lines.findIndex(line => line.startsWith('{"table":"review_aging_rule"'))
    const table = JSON.parse(lines[idx])
    const defaults = { enabled: 1, triggerField: 'ts', triggerInterval: 86400, triggerAction: 'update', updateField: 'status', updateValue: 'saved' }
    const records = rules.map((r, i) => {
      const record = { ...defaults, ruleId: i + 1, ordinal: i, ...r }
      return JSON.stringify(table.columns.replaceAll('`', '').split(',').map(column => record[column] ?? null))
    })
    lines.splice(idx, 1, JSON.stringify({ ...table, rowCount: records.length }), ...records)
    const res = await fetch(`${config.baseUrl}/op/appdata?elevate=true`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${admin.token}`, 'Content-Type': 'application/jsonl' },
      body: lines.join('\n')
    })
    expect(res.status).to.eql(200)
    await res.text()
  }

  describe('when an Asset is transferred', function () {

    beforeEach(async function () {
      await utils.loadAppData()
      const res = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, [
        rule('collection'),
        rule('asset', { assetId }),
        rule('stig', { benchmarkId: reference.testCollection.benchmark }),
        rule('asset and stig', { assetId, benchmarkId: reference.testCollection.benchmark }),
        rule('label', { labelId: reference.testCollection.fullLabel })
      ])
      expect(res.status).to.eql(200)
      expect(res.body).to.have.length(5)
    })

    const expectOnlyOtherRules = async function () {
      const res = await utils.executeRequest(baseConfigUrl, 'GET', lvl3.token)
      expect(res.status).to.eql(200)
      expect(titles(res)).to.eql(['collection', 'stig', 'label'])
      expect(res.body[0]).to.not.have.property('target')
      expect(res.body[1].target).to.eql({ benchmarkId: reference.testCollection.benchmark })
      expect(res.body[2].target.label.labelId).to.eql(reference.testCollection.fullLabel)

      // the config can be sent back, which renumbers the remaining rules
      const putRes = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, toPut(res.body))
      expect(putRes.status).to.eql(200)
      expect(putRes.body).to.eql(res.body)

      // the rules do not follow the Asset
      const otherRes = await utils.executeRequest(otherConfigUrl, 'GET', admin.token)
      expect(otherRes.status).to.eql(404)
    }

    it('should remove the rules that target the Asset (PATCH)', async function () {
      const res = await utils.executeRequest(assetUrl, 'PATCH', admin.token, { collectionId: otherCollectionId })
      expect(res.status).to.eql(200)
      await expectOnlyOtherRules()
    })

    it('should remove the rules that target the Asset (PUT)', async function () {
      const res = await utils.executeRequest(assetUrl, 'PUT', admin.token, {
        name: 'transferred', collectionId: otherCollectionId, description: '', ip: '', noncomputing: false,
        metadata: {}, stigs: [reference.testCollection.benchmark], labelNames: []
      })
      expect(res.status).to.eql(200)
      await expectOnlyOtherRules()
    })

    it('should not restore the rules when the Asset is transferred back', async function () {
      for (const collectionId of [otherCollectionId, reference.testCollection.collectionId]) {
        const res = await utils.executeRequest(assetUrl, 'PATCH', admin.token, { collectionId })
        expect(res.status).to.eql(200)
      }
      await expectOnlyOtherRules()
    })

    it('should keep the rules when the Asset is updated without a transfer', async function () {
      const res = await utils.executeRequest(assetUrl, 'PATCH', admin.token, {
        collectionId: reference.testCollection.collectionId, description: 'updated'
      })
      expect(res.status).to.eql(200)
      const getRes = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
      expect(titles(getRes)).to.eql(['collection', 'asset', 'stig', 'asset and stig', 'label'])
    })
  })

  describe('when rules remain from an earlier transfer', function () {

    // scrapAsset is in the other Collection
    const strayRule = { collectionId, title: 'stray', assetId: reference.scrapAsset.assetId }
    const collectionRule = { collectionId, title: 'collection' }

    it('should omit them, and accept the config when it is sent back', async function () {
      await loadAppDataWithRules([strayRule, collectionRule, { ...strayRule, title: 'stray and stig', benchmarkId: reference.testCollection.benchmark }])
      const res = await utils.executeRequest(baseConfigUrl, 'GET', lvl3.token)
      expect(res.status).to.eql(200)
      expect(titles(res)).to.eql(['collection'])

      const putRes = await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, toPut(res.body))
      expect(putRes.status).to.eql(200)
      expect(putRes.body).to.eql(res.body)
    })

    it('should return 404 when there are no other rules, and allow DELETE', async function () {
      await loadAppDataWithRules([strayRule])
      const res = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
      expect(res.status).to.eql(404)
      const delRes = await utils.executeRequest(baseConfigUrl, 'DELETE', admin.token)
      expect(delRes.status).to.eql(204)
    })

    it('should not restore them when the Asset is transferred back', async function () {
      await loadAppDataWithRules([strayRule, collectionRule])
      const patchRes = await utils.executeRequest(`${config.baseUrl}/assets/${strayRule.assetId}`, 'PATCH', admin.token, { collectionId })
      expect(patchRes.status).to.eql(200)
      const res = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
      expect(titles(res)).to.eql(['collection'])
    })
  })

  it('should omit rules that target a deleted Asset', async function () {
    await utils.loadAppData()
    await utils.executeRequest(baseConfigUrl, 'PUT', admin.token, [
      rule('collection'),
      rule('asset', { assetId }),
      rule('asset and stig', { assetId, benchmarkId: reference.testCollection.benchmark })
    ])
    const delRes = await utils.executeRequest(assetUrl, 'DELETE', admin.token)
    expect(delRes.status).to.eql(200)
    const res = await utils.executeRequest(baseConfigUrl, 'GET', admin.token)
    expect(res.status).to.eql(200)
    expect(titles(res)).to.eql(['collection'])
  })
})

describe('Collection Task Output - /collections/{collectionId}/tasks/{taskName}/output', function () {

  before(async function () {
    await utils.loadAppData()
  })

  describe('GET getCollectionTaskOutput', function () {
    it('should return empty array when no output exists', async function () {
      const res = await utils.executeRequest(baseOutputUrl, 'GET', admin.token)
      expect(res.status).to.eql(200)
      expect(res.body).to.be.an('array')
    })

    it('should return 403 for Restricted grant user', async function () {
      const res = await utils.executeRequest(baseOutputUrl, 'GET', lvl1.token)
      expect(res.status).to.eql(403)
    })

    it('should allow Manage grant user to GET output', async function () {
      const res = await utils.executeRequest(baseOutputUrl, 'GET', lvl3.token)
      expect(res.status).to.eql(200)
    })

    it('should accept start and end query parameters', async function () {
      const start = encodeURIComponent('2020-01-01T00:00:00Z')
      const end = encodeURIComponent('2030-01-01T00:00:00Z')
      const res = await utils.executeRequest(
        `${baseOutputUrl}?start=${start}&end=${end}`,
        'GET',
        admin.token
      )
      expect(res.status).to.eql(200)
      expect(res.body).to.be.an('array')
    })
  })
})

import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { expect } from 'chai'

const assetId = reference.testAsset.assetId // mapped to VPN_SRG_TEST and Windows_10_STIG_TEST
const collectionId = reference.testCollection.collectionId
const benchmarkId = reference.benchmark // VPN_SRG_TEST
const revisionStr = reference.revisionStr // V1R1, re-imported below with a marking prefix

// Intended rule (#1718): NONE counts as U; a U or CUI server gives CUI if a CUI or FOUO STIG is included, else U
function expectedMarking (classification, stigMarking) {
  const base = classification === 'NONE' ? 'U' : classification
  if (base !== 'U' && base !== 'CUI') return base
  return stigMarking === 'CUI' || stigMarking === 'FOUO' ? 'CUI' : 'U'
}

const archiveBody = [{ assetId, stigs: [{ benchmarkId, revisionStr }] }]
const archiveLatestBody = [{ assetId, stigs: [{ benchmarkId, revisionStr: 'latest' }] }]
const downloads = [
  { name: 'single-STIG ckl', path: `/assets/${assetId}/checklists/${benchmarkId}/${revisionStr}?format=ckl` },
  { name: 'single-STIG cklb', path: `/assets/${assetId}/checklists/${benchmarkId}/${revisionStr}?format=cklb` },
  { name: 'single-STIG xccdf', path: `/assets/${assetId}/checklists/${benchmarkId}/${revisionStr}?format=xccdf` },
  { name: 'multi-STIG ckl', path: `/assets/${assetId}/checklists?format=ckl` },
  { name: 'multi-STIG cklb', path: `/assets/${assetId}/checklists?format=cklb` },
  { name: 'ckl archive', path: `/collections/${collectionId}/archive/ckl`, method: 'POST', body: archiveBody },
  { name: 'cklb archive', path: `/collections/${collectionId}/archive/cklb`, method: 'POST', body: archiveBody },
  { name: 'xccdf archive', path: `/collections/${collectionId}/archive/xccdf`, method: 'POST', body: archiveBody },
  { name: 'ckl archive, latest revision', path: `/collections/${collectionId}/archive/ckl`, method: 'POST', body: archiveLatestBody },
  { name: 'cklb archive, latest revision', path: `/collections/${collectionId}/archive/cklb`, method: 'POST', body: archiveLatestBody },
  { name: 'xccdf archive, latest revision', path: `/collections/${collectionId}/archive/xccdf`, method: 'POST', body: archiveLatestBody },
]

describe('Checklist download markings - filename prefix', function () {
  for (const stigMarking of [null, 'CUI', 'FOUO']) {
    describe(`${benchmarkId} ${revisionStr} marked ${stigMarking ?? 'U'}`, function () {
      let classification

      before(async function () {
        await utils.loadAppData()
        const res = await utils.executeRequest(`${config.baseUrl}/op/configuration`, 'GET', config.adminToken)
        classification = res.body.classification
        if (stigMarking) {
          await utils.uploadTestStig('U_VPN_SRG_V1R1_Manual-xccdf.xml', `${stigMarking}_VPN_SRG_V1R1_Manual-xccdf.xml`)
        }
      })

      it(`${revisionStr} is the latest revision, used by multi-STIG downloads`, async function () {
        const res = await utils.executeRequest(`${config.baseUrl}/stigs/${benchmarkId}/revisions/latest`, 'GET', config.adminToken)
        expect(res.status).to.eql(200)
        expect(res.body.revisionStr).to.eql(revisionStr)
      })

      for (const download of downloads) {
        it(`${download.name} filename starts with the expected marking`, async function () {
          const res = await utils.executeRequest(`${config.baseUrl}${download.path}`, download.method ?? 'GET', config.adminToken, download.body)
          expect(res.status).to.eql(200)
          const prefix = res.headers['content-disposition']?.match(/filename="([A-Za-z]+)_/)?.[1]
          expect(prefix, res.headers['content-disposition']).to.eql(expectedMarking(classification, stigMarking))
        })
      }
    })
  }
})

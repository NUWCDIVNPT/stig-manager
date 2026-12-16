import { config } from '../../testConfig.js'
import * as utils from '../../utils/testUtils.js'
import reference from '../../referenceData.js'
import { expect } from 'chai'

const collectionId = reference.testCollection.collectionId
const collectionPaths = ['', '/asset', '/collection', '/label', '/stig']
const metaPaths = ['', '/collection', '/stig']

const endpoints = ['detail', 'summary'].flatMap(style => [
  ...collectionPaths.map(agg => `/collections/${collectionId}/metrics/${style}${agg}`),
  ...metaPaths.map(agg => `/collections/meta/metrics/${style}${agg}`)
])

const getCsv = async (path) => {
  const res = await utils.executeRequestText(`${config.baseUrl}${path}`, config.adminToken)
  expect(res.status).to.eql(200)
  const [header, ...rows] = res.body.split('\n').filter(line => line !== '')
  return { header, rows }
}

const getClassification = async () => {
  const res = await utils.executeRequest(`${config.baseUrl}/op/configuration`, 'GET', config.adminToken)
  return res.body.classification
}

describe('GET - Metrics CSV - classification Marking column', function () {
  let marking

  before(async function () {
    await utils.loadAppData()
    marking = `(${await getClassification()})`
  })

  for (const endpoint of endpoints) {
    it(`${endpoint}?format=csv leads every row with the Marking column`, async function () {
      const { header, rows } = await getCsv(`${endpoint}?format=csv`)
      expect(header).to.match(/^Marking,/)
      expect(header).to.not.include('cuiRevision')
      const names = header.split(',').map(name => name.toLowerCase())
      expect(new Set(names).size, `no headers differ only by case: ${header}`).to.eql(names.length)
      expect(rows).to.not.be.empty
      for (const row of rows) {
        expect(row.startsWith(`${marking},`), row).to.be.true
      }
    })
  }
})

// FOUO is the pre-CUI marking, so it raises to CUI as well
for (const revisionMarking of ['CUI', 'FOUO']) {
  describe(`GET - Metrics CSV - ${revisionMarking} revision in scope raises the Marking`, function () {
    let classification

    before(async function () {
      await utils.loadAppData()
      classification = await getClassification()
      // re-import the test Collection's default VPN_SRG_TEST revision with this marking
      await utils.uploadTestStig('U_VPN_SRG_V1R1_Manual-xccdf.xml', `${revisionMarking}_VPN_SRG_V1R1_Manual-xccdf.xml`)
    })

    it(`the revision is marked ${revisionMarking}`, async function () {
      const { header, rows } = await getCsv(`/collections/${collectionId}/metrics/summary/stig?benchmarkId=${reference.benchmark}&format=csv`)
      const column = header.split(',').indexOf('revisionMarking')
      expect(rows.map(row => row.split(',')[column])).to.eql([revisionMarking])
    })

    const inScope = [
      `/collections/${collectionId}/metrics/summary?format=csv`,
      `/collections/${collectionId}/metrics/summary/asset?format=csv`,
      `/collections/meta/metrics/summary/collection?collectionId=${collectionId}&format=csv`
    ]
    for (const path of inScope) {
      it(`${path} marks every row CUI`, async function () {
        const expected = ['NONE', 'U'].includes(classification) ? '(CUI)' : `(${classification})`
        const { rows } = await getCsv(path)
        expect(rows).to.not.be.empty
        for (const row of rows) {
          expect(row.startsWith(`${expected},`), row).to.be.true
        }
      })
    }

    it(`keeps the configured marking when a filter leaves the ${revisionMarking} revision out`, async function () {
      const { rows } = await getCsv(`/collections/${collectionId}/metrics/summary/asset?benchmarkId=Windows_10_STIG_TEST&format=csv`)
      expect(rows).to.not.be.empty
      for (const row of rows) {
        expect(row.startsWith(`(${classification}),`), row).to.be.true
      }
    })
  })
}

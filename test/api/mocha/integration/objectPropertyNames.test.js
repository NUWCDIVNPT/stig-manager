/**
 * Labels and client tours whose names are also properties of every JavaScript object
 */

import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { expect } from 'chai'

const names = ['constructor', 'toString', '__proto__']
const request = (method, path, body) => utils.executeRequest(`${config.baseUrl}${path}`, method, config.adminToken, body)

async function createCollection(labels) {
  const res = await request('POST', '/collections', {
    name: utils.getUUIDSubString(),
    description: '',
    settings: {},
    metadata: {},
    grants: [{ userId: reference.stigmanadmin.userId, roleId: 4 }],
    labels: labels.map(name => ({ name, description: '', color: 'aa0000' }))
  })
  expect(res.status).to.equal(201)
  return res.body.collectionId
}

async function transferLabeledAsset(name, destinationLabels) {
  const sourceId = await createCollection([name])
  const destinationId = await createCollection(destinationLabels)
  const resAsset = await request('POST', '/assets', {
    name: 'asset', collectionId: sourceId, description: '', ip: null, noncomputing: false, metadata: {}, stigs: [], labelNames: [name]
  })
  expect(resAsset.status).to.equal(201)
  const resTransfer = await request('PATCH', `/assets/${resAsset.body.assetId}`, { collectionId: destinationId })
  expect(resTransfer.status).to.equal(200)
  const resLabels = await request('GET', `/collections/${destinationId}/labels`)
  expect(resLabels.body.map(label => label.name)).to.eql([name])
  expect(resTransfer.body.labelIds).to.eql(resLabels.body.map(label => label.labelId))
}

describe('Names that are also properties of every JavaScript object', () => {
  before(async function () {
    await utils.loadAppData()
  })

  for (const name of names) {
    it(`transfers an Asset with the label ${name} to a Collection without that label`, async () => {
      await transferLabeledAsset(name, [])
    })
    it(`transfers an Asset with the label ${name} to a Collection with that label`, async () => {
      await transferLabeledAsset(name, [name])
    })
  }

  it('App Info counts the users who have seen a tour with such a name', async () => {
    const tours = Object.fromEntries(names.map(name => [name, '2026-01-01']))
    const resTours = await request('PATCH', '/user/web-preferences', { tours })
    expect(resTours.status).to.equal(200)
    const res = await request('GET', '/op/appinfo?elevate=true')
    expect(res.status).to.equal(200)
    for (const name of names) {
      expect(Object.getOwnPropertyDescriptor(res.body.users.userTourCounts, name)?.value, name).to.equal(1)
    }
  })
})

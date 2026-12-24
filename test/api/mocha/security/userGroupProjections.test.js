/**
 * Security Regression Tests: elevation for User Group projections
 *
 * The `collections` and `collectionGrants` projections of a User Group return
 * the same property: the Collections granted to the group and the group's Role
 * in each. Only `collections` required elevation, so any user could read the
 * grants of every User Group by requesting `collectionGrants`.
 *
 * CORRECT BEHAVIOUR
 * -----------------
 * Both projections require elevation, alone or combined with other projections.
 * The `users` and `attributions` projections do not.
 */

import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import { iterations } from '../iterations.js'
import { expect } from 'chai'

const admin = iterations.find(i => i.name === 'stigmanadmin')
// No Collection Grants and no admin privilege
const noGrants = iterations.find(i => i.name === 'collectioncreator')

describe('User Group projections that require elevation', () => {
  let userGroupId, collection

  before(async () => {
    await utils.loadAppData()
    const group = await utils.executeRequest(`${config.baseUrl}/user-groups?elevate=true`, 'POST', admin.token, {
      name: 'projection test group',
      description: '',
      userIds: [admin.userId]
    })
    expect(group.status).to.equal(201)
    userGroupId = group.body.userGroupId

    const created = await utils.executeRequest(`${config.baseUrl}/collections`, 'POST', admin.token, {
      name: 'projection test collection',
      description: '',
      metadata: {},
      grants: [{ userId: admin.userId, roleId: 4 }, { userGroupId, roleId: 2 }]
    })
    expect(created.status).to.equal(201)
    collection = { collectionId: created.body.collectionId, name: created.body.name }
  })

  after(async () => {
    await utils.loadAppData()
  })

  const operations = [
    { name: 'getUserGroups', path: () => '/user-groups', find: body => body.find(g => g.userGroupId === userGroupId) },
    { name: 'getUserGroup', path: () => `/user-groups/${userGroupId}`, find: body => body }
  ]
  const gated = [
    'projection=collections',
    'projection=collectionGrants',
    'projection=users&projection=collectionGrants',
    'projection=collectionGrants&elevate=false'
  ]

  for (const { name, path, find } of operations) {
    describe(name, () => {
      for (const query of gated) {
        for (const user of [noGrants, admin]) {
          it(`refuses ${query} without elevation for ${user.name}`, async () => {
            const res = await utils.executeRequest(`${config.baseUrl}${path()}?${query}`, 'GET', user.token)
            expect(res.status).to.equal(403)
            expect(JSON.stringify(res.body)).to.not.include(collection.name)
          })
        }
      }

      for (const projection of ['collections', 'collectionGrants']) {
        it(`returns the grants for ${projection} with elevation`, async () => {
          const res = await utils.executeRequest(`${config.baseUrl}${path()}?elevate=true&projection=${projection}`, 'GET', admin.token)
          expect(res.status).to.equal(200)
          expect(find(res.body).collectionGrants).to.eql([{ roleId: 2, collection }])
        })
      }

      it('returns users and attributions without elevation, and no grants', async () => {
        const res = await utils.executeRequest(`${config.baseUrl}${path()}?projection=users&projection=attributions`, 'GET', noGrants.token)
        expect(res.status).to.equal(200)
        const group = find(res.body)
        expect(group.users.map(u => u.userId)).to.eql([admin.userId])
        expect(group).to.have.property('attributions')
        expect(group).to.not.have.property('collectionGrants')
      })
    })
  }
})

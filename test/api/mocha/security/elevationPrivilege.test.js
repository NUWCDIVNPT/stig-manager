/**
 * Security Regression Tests: an elevated request requires the admin privilege
 *
 * The OpenAPI middleware parses a query parameter a second time when its name contains
 * "[". If that name also contains an encoded "&", as in
 * elevate%5BtoString%5D%3D1%26elevate=true, the second parse yields an elevate=true that
 * was not a parameter of the request as it arrived. A privilege check made on the arriving
 * query does not see it, and the operation handlers would act on it. The API now refuses
 * a name that contains "[" before the OpenAPI middleware runs.
 *
 * CORRECT BEHAVIOUR
 * -----------------
 * A request from a user without the admin privilege is never handled as elevated, in
 * whatever form the parameter is sent. Each such request is refused with 403, or with 400
 * when the name contains "[" or the form is not a valid boolean. A user with the admin
 * privilege can still elevate with elevate=true, and is refused the forms that are parsed a
 * second time.
 *
 * Tokens are signed with the insecure test key that the API accepts when
 * STIGMAN_DEV_ALLOW_INSECURE_TOKENS is true.
 */

import MockOidc from '../../../utils/mockOidc.js'
import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { iterations } from '../iterations.js'
import { expect } from 'chai'

const otherUser = iterations.find(i => i.name === 'lvl1')

const oidc = new MockOidc({ keyCount: 0, includeInsecureKid: true })
// Every scope, as a web client requests them, but not the admin privilege
const token = oidc.getToken({ username: 'elevationPrivilegeUser', privileges: ['create_collection'] })

// Parsed a second time into elevate=true
const reparsedForms = [
  'elevate%5BtoString%5D%3D1%26elevate=true',
  'elevate%5B__proto__%5D%3D1%26elevate=true',
  'elevate%5BhasOwnProperty%5D%3D1%26elevate=true',
  'elevate%5Bconstructor%5D%3D1%26elevate=true'
]

const forms = [
  ...reparsedForms,
  // Other forms of the parameter
  'elevate%5B%3D1%26elevate=true',
  'elevate%5Bx%5D%3D1%26elevate=true',
  'elevate%5B%5D=true',
  'elevate%5B0%5D=true',
  'elevate=true&elevate=true',
  'elevate=true'
]

describe('Elevation requires the admin privilege', () => {
  let userId
  const collectionId = reference.testCollection.collectionId

  const request = (path, method = 'GET', body = null) =>
    utils.executeRequest(`${config.baseUrl}${path}`, method, token, body)
  const asAdmin = (path) => utils.executeRequest(`${config.baseUrl}${path}`, 'GET', config.adminToken)
  const refused = res => expect(res.status, JSON.stringify(res.body)).to.be.oneOf([400, 403])

  before(async () => {
    await utils.loadAppData()
    const res = await request('/user')
    expect(res.status).to.equal(200)
    expect(res.body.privileges.admin).to.equal(false)
    expect(res.body.collectionGrants).to.eql([])
    userId = res.body.userId
  })

  after(async () => {
    await utils.loadAppData()
  })

  for (const form of forms) {
    describe(`?${form}`, () => {
      it('does not list every Collection', async () => {
        const res = await request(`/collections?${form}`)
        refused(res)
        expect(res.body).to.not.be.an('array')
      })

      it('does not read a Collection the user has no Grant in', async () => {
        refused(await request(`/collections/${collectionId}?${form}`))
      })

      it('does not grant the user a Role in a Collection', async () => {
        refused(await request(`/collections/${collectionId}/grants?${form}`, 'POST', [{ userId, roleId: 4 }]))
        const res = await request(`/assets?collectionId=${collectionId}`)
        expect(res.status).to.equal(403)
      })

      it('does not list the Grants of every user', async () => {
        refused(await request(`/users?projection=collectionGrants&${form}`))
      })

      it('does not change another user', async () => {
        refused(await request(`/users/${otherUser.userId}?${form}`, 'PATCH', { status: 'unavailable' }))
      })

      it('does not run an operation that requires elevation', async () => {
        refused(await request(`/jobs?${form}`))
      })

      it('does not return App Info', async () => {
        refused(await request(`/op/appinfo?${form}`))
      })

      it('does not delete a Collection', async () => {
        refused(await request(`/collections/${collectionId}?${form}`, 'DELETE'))
      })
    })
  }

  describe('after the refused requests', () => {
    it('the user has no Grants and no access to the Collection', async () => {
      const user = await request('/user')
      expect(user.body.collectionGrants).to.eql([])
      const collections = await request('/collections')
      expect(collections.status).to.equal(200)
      expect(collections.body).to.eql([])
    })

    it('the Collection and the other user are unchanged', async () => {
      const collection = await asAdmin(`/collections/${collectionId}?elevate=true&projection=grants`)
      expect(collection.status).to.equal(200)
      expect(collection.body.grants.some(g => g.user?.userId === userId)).to.equal(false)
      const user = await asAdmin(`/users/${otherUser.userId}?elevate=true`)
      expect(user.status).to.equal(200)
      expect(user.body.status).to.equal('available')
    })
  })

  describe('a user with the admin privilege', () => {
    it('lists every Collection with elevate=true', async () => {
      const res = await asAdmin('/collections?elevate=true')
      expect(res.status).to.equal(200)
      expect(res.body.map(c => c.collectionId)).to.include(reference.scrapCollection.collectionId)
      const unelevated = await asAdmin('/collections')
      expect(res.body.length).to.be.greaterThan(unelevated.body.length)
    })

    it('runs an operation that requires elevation', async () => {
      const res = await asAdmin('/jobs?elevate=true')
      expect(res.status).to.equal(200)
    })

    it('is refused an operation that requires elevation without elevate', async () => {
      const res = await asAdmin('/jobs')
      expect(res.status).to.equal(403)
    })

    for (const form of reparsedForms) {
      it(`is refused ?${form}`, async () => {
        const res = await asAdmin(`/collections?${form}`)
        expect(res.status, JSON.stringify(res.body)).to.equal(400)
        expect(res.body.detail).to.equal('Query parameter names may not contain "[".')
        expect((await asAdmin(`/jobs?${form}`)).status).to.equal(400)
      })
    }
  })
})

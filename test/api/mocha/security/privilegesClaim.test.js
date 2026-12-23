/**
 * Security regression tests for the format of the privileges claim
 *
 * The privileges claim of an access token must be an array of strings. A string value
 * grants no privilege, even when it contains the name of one ('non-admin').
 *
 * Tokens are signed with the insecure test key that the API accepts when
 * STIGMAN_DEV_ALLOW_INSECURE_TOKENS is true.
 */

import MockOidc from '../../../utils/mockOidc.js'
import WebSocket from 'ws'
import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import { expect } from 'chai'

const oidc = new MockOidc({ keyCount: 0, includeInsecureKid: true })
// getToken() puts a string into an array, so the claim is set through extraClaims
const tokenFor = roles => oidc.getToken({
  username: 'privilegesClaimUser',
  privileges: null,
  extraClaims: { realm_access: { roles } }
})

const cases = [
  { claim: ['admin', 'create_collection'], privileges: { admin: true, create_collection: true } },
  { claim: ['admin'], privileges: { admin: true, create_collection: false } },
  { claim: ['non-admin', 'no_create_collection'], privileges: { admin: false, create_collection: false } },
  { claim: 'non-admin', privileges: { admin: false, create_collection: false } },
  { claim: 'admin', privileges: { admin: false, create_collection: false } },
  { claim: 'admin create_collection', privileges: { admin: false, create_collection: false } },
  { claim: { admin: true }, privileges: { admin: false, create_collection: false } },
  { claim: null, privileges: { admin: false, create_collection: false } }
]

describe('Security Regression: privileges are granted only by an array claim', () => {

  before(async function () {
    await utils.loadAppData()
  })

  for (const { claim, privileges } of cases) {
    describe(`privileges claim ${JSON.stringify(claim)}`, () => {
      const token = tokenFor(claim)

      it(`should ${privileges.admin ? 'allow' : 'reject'} elevate=true`, async () => {
        const res = await utils.executeRequest(`${config.baseUrl}/collections?elevate=true`, 'GET', token)
        expect(res.status).to.equal(privileges.admin ? 200 : 403)
      })

      it(`should ${privileges.create_collection ? 'allow' : 'reject'} creating a Collection`, async () => {
        const res = await utils.executeRequest(`${config.baseUrl}/collections`, 'POST', token, {
          name: `privilegesClaim-${utils.getUUIDSubString()}`,
          description: '',
          settings: {},
          metadata: {},
          grants: [{ userId: '1', roleId: 4 }],
          labels: []
        })
        expect(res.status).to.equal(privileges.create_collection ? 201 : 403)
      })

      it(`should ${privileges.admin ? 'authorize' : 'not authorize'} a log socket`, async () => {
        const messages = await authorizeLogSocket(token)
        expect(messages.map(m => m.data.state)).to.eql(['unauthorized', privileges.admin ? 'authorized' : 'unauthorized'])
      })
    })
  }
})

// Opens a log socket, sends the token and resolves with the first two messages received
function authorizeLogSocket(token) {
  return new Promise((resolve, reject) => {
    const messages = []
    const ws = new WebSocket(`ws://${new URL(config.baseUrl).host}/socket/log-socket`)
    ws.on('error', reject)
    ws.on('message', (data) => {
      messages.push(JSON.parse(data))
      if (messages.length === 1) {
        ws.send(JSON.stringify({ type: 'authorize', data: { token } }))
      }
      if (messages.length === 2) {
        ws.close()
        resolve(messages)
      }
    })
  })
}

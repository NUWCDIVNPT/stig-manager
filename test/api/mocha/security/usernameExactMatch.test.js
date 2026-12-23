/**
 * Security regression tests for matching a token username to a user
 *
 * The username claim of an access token identifies an existing user only when it is
 * exactly the stored username. A username that differs in case, accents, character
 * width or trailing spaces belongs to a different account at the OIDC Provider, and
 * must be a different user with none of the existing user's grants.
 *
 * A username claim that is not a string is rejected. If it reached the database lookup,
 * a number, boolean or array would match more than one stored username, whatever the
 * collation.
 *
 * Fixtures (standard appdata)
 * ---------------------------
 * - lvl2 (userId 21) has grants in Collection X (21) and one other Collection.
 *
 * Tokens are signed with the insecure test key that the API accepts when
 * STIGMAN_DEV_ALLOW_INSECURE_TOKENS is true.
 */

import MockOidc from '../../../utils/mockOidc.js'
import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import { expect } from 'chai'

const oidc = new MockOidc({ keyCount: 0, includeInsecureKid: true })
const tokenFor = username => oidc.getToken({ username, privileges: [] })

const existingUser = { username: 'lvl2', userId: '21' }
const collectionX = '21'

const lookAlikes = [
  { difference: 'case', username: 'LVL2' },
  { difference: 'an accented letter', username: '\u013Avl2' },
  { difference: 'a full-width character', username: 'lvl\uFF12' },
  { difference: 'a superscript character', username: 'lvl\u00B2' },
  { difference: 'a trailing space', username: 'lvl2 ' }
]

const get = (path, token) => utils.executeRequest(`${config.baseUrl}${path}`, 'GET', token)

describe('Security Regression: a token username matches a user only when it is exactly the stored username', () => {

  describe('Usernames that resemble an existing username', () => {
    const userIds = new Set()

    before(async function () {
      await utils.loadAppData()
    })

    it('the exact username is the existing user, with their Collections', async () => {
      const token = tokenFor(existingUser.username)
      const resUser = await get('/user', token)
      expect(resUser.status).to.equal(200)
      expect(resUser.body.userId).to.equal(existingUser.userId)
      const resCollections = await get('/collections', token)
      expect(resCollections.status).to.equal(200)
      expect(resCollections.body.map(c => c.collectionId)).to.include(collectionX)
    })

    for (const { difference, username } of lookAlikes) {
      it(`a username that differs by ${difference} is a different user with no Collections`, async () => {
        const token = tokenFor(username)
        const resUser = await get('/user', token)
        expect(resUser.status).to.equal(200)
        expect(resUser.body.username).to.equal(username)
        expect(resUser.body.userId).to.not.equal(existingUser.userId)
        userIds.add(resUser.body.userId)

        const resCollections = await get('/collections', token)
        expect(resCollections.status).to.equal(200)
        expect(resCollections.body).to.eql([])

        const resCollection = await get(`/collections/${collectionX}`, token)
        expect(resCollection.status).to.equal(403)
      })
    }

    it('each of those usernames is its own user', () => {
      expect(userIds.size).to.equal(lookAlikes.length)
    })

    it('the existing user is unchanged', async () => {
      const res = await get(`/users/${existingUser.userId}?elevate=true`, config.adminToken)
      expect(res.status).to.equal(200)
      expect(res.body.username).to.equal(existingUser.username)
    })
  })

  describe('Pre-registered users', () => {
    let preRegistered

    before(async function () {
      await utils.loadAppData()
      const res = await utils.executeRequest(`${config.baseUrl}/users?elevate=true`, 'POST', config.adminToken, {
        username: 'PreRegistered',
        collectionGrants: [{ collectionId: collectionX, roleId: 2 }]
      })
      expect(res.status).to.equal(201)
      preRegistered = res.body
    })

    it('a token username in a different case is not the pre-registered user', async () => {
      const token = tokenFor('preregistered')
      const resUser = await get('/user', token)
      expect(resUser.status).to.equal(200)
      expect(resUser.body.userId).to.not.equal(preRegistered.userId)
      const resCollections = await get('/collections', token)
      expect(resCollections.body).to.eql([])
    })

    it('the exact token username is the pre-registered user, with the grant', async () => {
      const token = tokenFor('PreRegistered')
      const resUser = await get('/user', token)
      expect(resUser.status).to.equal(200)
      expect(resUser.body.userId).to.equal(preRegistered.userId)
      const resCollections = await get('/collections', token)
      expect(resCollections.body.map(c => c.collectionId)).to.eql([collectionX])
    })

    it('a username that resembles an existing username can be pre-registered as its own user', async () => {
      const res = await utils.executeRequest(`${config.baseUrl}/users?elevate=true`, 'POST', config.adminToken, {
        username: 'Lvl2',
        collectionGrants: []
      })
      expect(res.status).to.equal(201)
      expect(res.body.userId).to.not.equal(existingUser.userId)
    })
  })

  describe('A username claim that is not a string', () => {
    // Before the check in setupUser(), each of these resolved to the user named beside it
    const claims = [
      { type: 'a number', username: 1234, resembles: '1234abc' },
      { type: 'a boolean', username: true, resembles: '1' },
      { type: 'an array', username: [existingUser.username], resembles: existingUser.username },
      { type: 'an object', username: { username: existingUser.username }, resembles: null }
    ]

    before(async function () {
      await utils.loadAppData()
      for (const username of ['1234abc', '1']) {
        const res = await utils.executeRequest(`${config.baseUrl}/users?elevate=true`, 'POST', config.adminToken, {
          username,
          collectionGrants: [{ collectionId: collectionX, roleId: 2 }]
        })
        expect(res.status).to.equal(201)
      }
    })

    for (const { type, username } of claims) {
      it(`a token whose username claim is ${type} is rejected`, async () => {
        const token = oidc.getToken({ username, name: 'not a string', privileges: [] })
        const resUser = await get('/user', token)
        expect(resUser.status).to.equal(401)
        expect(resUser.body.detail).to.equal('Token claim mapped to username is not a string')
        const resCollections = await get('/collections', token)
        expect(resCollections.status).to.equal(401)
      })
    }

    it('no user was created or accessed by those tokens', async () => {
      const res = await get('/users?elevate=true', config.adminToken)
      expect(res.status).to.equal(200)
      expect(res.body.find(user => user.username === '[object Object]')).to.equal(undefined)
      for (const username of claims.map(claim => claim.resembles).filter(Boolean)) {
        const user = res.body.find(user => user.username === username)
        expect(user, username).to.exist
        if (username !== existingUser.username) {
          expect(user.lastAccess, username).to.equal(null)
        }
      }
    })
  })

  describe('GET /users username search', () => {

    before(async function () {
      await utils.loadAppData()
    })

    const search = async (username, match) => {
      const res = await get(`/users?elevate=true&username=${encodeURIComponent(username)}&username-match=${match}`, config.adminToken)
      expect(res.status).to.equal(200)
      return res.body.map(user => user.username)
    }

    it('an exact match finds only the same string', async () => {
      expect(await search('lvl2', 'exact')).to.eql(['lvl2'])
      expect(await search('LVL2', 'exact')).to.eql([])
    })

    it('a partial match ignores case', async () => {
      const lower = await search('lvl', 'startsWith')
      expect(lower).to.include('lvl2')
      expect(await search('LVL', 'startsWith')).to.eql(lower)
      expect(await search('VL2', 'endsWith')).to.eql(await search('vl2', 'endsWith'))
      expect(await search('VL', 'contains')).to.eql(await search('vl', 'contains'))
    })
  })
})

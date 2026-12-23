/**
 * Security regression tests for postReviewBatch (POST /collections/{collectionId}/reviews)
 *
 * The endpoint must write, and reveal, only Reviews the requesting user has rw access to
 * in the Collection named in the URL path:
 *
 * - Every assetId must be a member of that Collection, or the request is refused with 403.
 * - When several benchmarkIds are given, each Asset/Rule pair is checked against the
 *   user's access. rw access to one STIG on an Asset gives no access to another.
 * - A pair the user has no grant for fails validation whatever the action or
 *   updateFilters, so a dryRun cannot test whether its Review exists or what it contains.
 * - For a Restricted user, rules.benchmarkIds yields Rules only from STIGs their ACL
 *   includes, so the response cannot reveal a STIG assigned outside that ACL.
 *
 * Fixtures (standard appdata)
 * ---------------------------
 * - Collection X (21): lvl2 has a Full grant. lvl1 has a Restricted grant through a
 *   User Group, with an ACL that gives rw to VPN_SRG_TEST on Asset 42 and no access
 *   to Windows_10_STIG_TEST on Asset 42. Asset 29 is outside that ACL.
 * - RHEL_7_STIG_TEST and VPN_SRG_OTHER are installed and assigned to no Asset of
 *   Collection X.
 * - Collection Y (83): lvl1 and lvl2 have no grant. Asset 153 is a member, and has a
 *   submitted Review for SV-106179r1_rule.
 */

import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import { iterations } from '../iterations.js'
import { expect } from 'chai'

const lvl1 = iterations.find(i => i.name === 'lvl1')
const lvl2 = iterations.find(i => i.name === 'lvl2')

const collectionX = '21'
const collectionY = '83'
const assetX = '42'
const assetXOther = '62'
const assetXOutsideAcl = '29'
const assetY = '153'
const vpnStig = 'VPN_SRG_TEST'
const vpnRuleId = 'SV-106179r1_rule'
const win10Stig = 'Windows_10_STIG_TEST'
// Asset 42 has a Review for this Windows_10_STIG_TEST Rule, with result 'fail'
const win10ReviewedRuleId = 'SV-77813r6_rule'
const rhelStig = 'RHEL_7_STIG_TEST'
const unassignedStig = 'VPN_SRG_OTHER'
// These STIGs have two Rules in common, and three distinct Rules between them
const sharedRuleStigs = ['VPN_SRG_OTHER', 'VPN_SRG_Rule-fingerprint-match-test']
const sharedRuleStigsRuleCount = 3
const noGrantError = 'no grant for this asset/ruleId'
const intruderDetail = 'written without a grant'

const postBatch = (token, body, collectionId = collectionX) =>
  utils.executeRequest(`${config.baseUrl}/collections/${collectionId}/reviews`, 'POST', token, body)

// Reviews are read with the admin token, whose user is an Owner of both Collections
async function getReviews (collectionId, assetId, benchmarkId) {
  const query = benchmarkId ? `rules=all&benchmarkId=${benchmarkId}` : 'rules=all'
  const res = await utils.executeRequest(
    `${config.baseUrl}/collections/${collectionId}/reviews/${assetId}?${query}`,
    'GET',
    config.adminToken
  )
  expect(res.status).to.equal(200)
  return res.body.sort((a, b) => a.ruleId.localeCompare(b.ruleId))
}

describe('Security Regression: postReviewBatch authorization', () => {

  describe('assetIds that are not members of the Collection in the URL path', () => {
    let reviewsBefore

    before(async function () {
      await utils.loadAppData()
      reviewsBefore = await getReviews(collectionY, assetY)
      expect(reviewsBefore).to.have.lengthOf(1)
    })

    for (const user of [lvl2, lvl1]) {
      it(`${user.name}: a write to one Rule is refused with 403`, async () => {
        const res = await postBatch(user.token, {
          source: { review: { result: 'fail', detail: intruderDetail, comment: intruderDetail } },
          assets: { assetIds: [assetY] },
          rules: { ruleIds: [vpnRuleId] }
        })
        expect(res.status).to.equal(403)
        expect(await getReviews(collectionY, assetY)).to.eql(reviewsBefore)
      })

      it(`${user.name}: a write to a whole STIG is refused with 403`, async () => {
        const res = await postBatch(user.token, {
          source: { review: { result: 'pass', detail: intruderDetail, comment: intruderDetail, status: 'submitted' } },
          assets: { assetIds: [assetY] },
          rules: { benchmarkIds: [vpnStig] },
          action: 'merge'
        })
        expect(res.status).to.equal(403)
        expect(await getReviews(collectionY, assetY)).to.eql(reviewsBefore)
      })

      it(`${user.name}: a dryRun with updateFilters is refused with 403 whether or not the filter matches`, async () => {
        for (const value of ['test', 'no such text']) {
          const res = await postBatch(user.token, {
            source: { review: { comment: intruderDetail } },
            assets: { assetIds: [assetY] },
            rules: { ruleIds: [vpnRuleId] },
            action: 'update',
            dryRun: true,
            updateFilters: [{ field: 'detail', condition: 'beginsWith', value }]
          })
          expect(res.status).to.equal(403)
        }
      })
    }

    it('a list that mixes a member Asset with a non-member is refused as a whole', async () => {
      const memberReviewsBefore = await getReviews(collectionX, assetX, vpnStig)
      const res = await postBatch(lvl2.token, {
        source: { review: { result: 'fail', detail: intruderDetail, comment: intruderDetail } },
        assets: { assetIds: [assetX, assetY] },
        rules: { ruleIds: [vpnRuleId] }
      })
      expect(res.status).to.equal(403)
      expect(await getReviews(collectionY, assetY)).to.eql(reviewsBefore)
      expect(await getReviews(collectionX, assetX, vpnStig)).to.eql(memberReviewsBefore)
    })

    it('an Asset in another Collection gets the same response as an Asset that does not exist', async () => {
      const body = assetId => ({
        source: { review: { result: 'fail', detail: intruderDetail, comment: intruderDetail } },
        assets: { assetIds: [assetId] },
        rules: { ruleIds: [vpnRuleId] },
        dryRun: true
      })
      const resOther = await postBatch(lvl2.token, body(assetY))
      const resNone = await postBatch(lvl2.token, body('999999'))
      expect(resOther.status).to.equal(403)
      expect(resNone.status).to.equal(403)
      expect(resOther.body).to.eql(resNone.body)
    })
  })

  describe('several benchmarkIds given for both assets and rules', () => {

    beforeEach(async function () {
      await utils.loadAppData()
    })

    it('Restricted user with rw on one STIG of an Asset writes no Reviews for a STIG the ACL does not include', async () => {
      const win10Before = await getReviews(collectionX, assetX, win10Stig)
      const oneStig = await postBatch(lvl1.token, {
        source: { review: { result: 'pass', detail: intruderDetail, comment: intruderDetail } },
        assets: { benchmarkIds: [vpnStig] },
        rules: { benchmarkIds: [vpnStig] },
        dryRun: true
      })
      expect(oneStig.status).to.equal(200)
      expect(oneStig.body.willFailValidation).to.equal(0)
      expect(oneStig.body.willInsert + oneStig.body.willUpdate).to.be.greaterThan(0)

      const res = await postBatch(lvl1.token, {
        source: { review: { result: 'pass', detail: intruderDetail, comment: intruderDetail } },
        assets: { benchmarkIds: [win10Stig, vpnStig] },
        rules: { benchmarkIds: [vpnStig, win10Stig] }
      })
      expect(res.status).to.equal(200)
      // only the pairs for the STIG with rw access are written
      expect(res.body.inserted).to.equal(oneStig.body.willInsert)
      expect(res.body.updated).to.equal(oneStig.body.willUpdate)
      expect(res.body.failedValidation).to.be.greaterThan(0)
      for (const validationError of res.body.validationErrors) {
        expect(validationError.error).to.equal(noGrantError)
      }
      expect(await getReviews(collectionX, assetX, win10Stig)).to.eql(win10Before)
    })

    it('Full user with an ACL rule giving Read on one STIG of an Asset writes no Reviews for that STIG on that Asset', async () => {
      await utils.setRestrictedUsers(collectionX, lvl2.grantId, [
        { assetId: assetX, benchmarkId: win10Stig, access: 'r' }
      ])
      const win10Before = await getReviews(collectionX, assetX, win10Stig)

      const res = await postBatch(lvl2.token, {
        source: { review: { result: 'pass', detail: intruderDetail, comment: intruderDetail } },
        assets: { benchmarkIds: [vpnStig, win10Stig] },
        rules: { benchmarkIds: [vpnStig, win10Stig] }
      })
      expect(res.status).to.equal(200)
      expect(res.body.failedValidation).to.be.greaterThan(0)
      expect(await getReviews(collectionX, assetX, win10Stig)).to.eql(win10Before)

      // the same STIG on an Asset the ACL rule does not cover is written
      const win10Other = await getReviews(collectionX, assetXOther, win10Stig)
      expect(win10Other).to.not.be.empty
      for (const review of win10Other) {
        expect(review.detail).to.equal(intruderDetail)
      }
    })

    it('no Reviews are stored for a STIG that is not assigned to the Asset', async () => {
      const asset = await utils.createTempAsset({
        name: 'batchAuthzOneStig',
        collectionId: collectionX,
        description: '',
        ip: '',
        noncomputing: false,
        labelNames: [],
        metadata: {},
        stigs: [vpnStig]
      })

      const res = await postBatch(lvl2.token, {
        source: { review: { result: 'pass', detail: intruderDetail, comment: intruderDetail } },
        assets: { benchmarkIds: [vpnStig, win10Stig] },
        rules: { benchmarkIds: [vpnStig, win10Stig] }
      })
      expect(res.status).to.equal(200)
      expect(res.body.failedValidation).to.be.greaterThan(0)

      expect(await getReviews(collectionX, asset.assetId, vpnStig)).to.not.be.empty
      expect(await getReviews(collectionX, asset.assetId, win10Stig)).to.be.empty
    })
  })

  describe('Rules selected more than once', () => {

    beforeEach(async function () {
      await utils.loadAppData()
    })

    it('a Rule that two of the requested STIGs include is written once', async () => {
      const asset = await utils.createTempAsset({
        name: 'batchSharedRules',
        collectionId: collectionX,
        description: '',
        ip: '',
        noncomputing: false,
        labelNames: [],
        metadata: {},
        stigs: sharedRuleStigs
      })

      const res = await postBatch(lvl2.token, {
        source: { review: { result: 'pass', detail: 'shared', comment: 'shared' } },
        assets: { assetIds: [asset.assetId] },
        rules: { benchmarkIds: sharedRuleStigs }
      })
      expect(res.status).to.equal(200)
      expect(res.body.failedValidation).to.equal(0)
      expect(res.body.inserted).to.equal(sharedRuleStigsRuleCount)
    })

    it('Restricted user with several Assets in the ACL writes one Review for each Rule', async () => {
      const res = await postBatch(lvl1.token, {
        source: { review: { result: 'pass', detail: 'once', comment: 'once' } },
        assets: { benchmarkIds: [vpnStig] },
        rules: { benchmarkIds: [vpnStig] }
      })
      expect(res.status).to.equal(200)
      expect(res.body.failedValidation).to.equal(0)
      const reviews = await getReviews(collectionX, assetX, vpnStig)
      expect(res.body.inserted + res.body.updated).to.equal(reviews.length)
      expect(new Set(reviews.map(review => review.ruleId)).size).to.equal(reviews.length)
    })
  })

  describe('Asset/Rule pairs the user has no grant for', () => {
    let win10UnreviewedRuleId

    before(async function () {
      await utils.loadAppData()
      const reviewed = (await getReviews(collectionX, assetX, win10Stig)).map(review => review.ruleId)
      expect(reviewed).to.include(win10ReviewedRuleId)
      const res = await utils.executeRequest(
        `${config.baseUrl}/stigs/${win10Stig}/revisions/latest/rules`,
        'GET',
        config.adminToken
      )
      expect(res.status).to.equal(200)
      win10UnreviewedRuleId = res.body.find(rule => !reviewed.includes(rule.ruleId)).ruleId
    })

    const dryRun = (ruleId, action, updateFilters) => postBatch(lvl1.token, {
      source: { review: { result: 'pass', detail: intruderDetail, comment: intruderDetail } },
      assets: { assetIds: [assetX] },
      rules: { ruleIds: [ruleId] },
      action,
      updateFilters,
      dryRun: true
    })

    const expectOnlyNoGrant = (res, ruleId) => {
      expect(res.status).to.equal(200)
      expect(res.body).to.eql({
        willInsert: 0,
        willUpdate: 0,
        willFailValidation: 1,
        validationErrors: [{ assetId: assetX, ruleId, error: noGrantError }]
      })
    }

    for (const action of ['insert', 'update', 'merge']) {
      it(`action ${action}: the response is the same whether or not a Review exists`, async () => {
        expectOnlyNoGrant(await dryRun(win10ReviewedRuleId, action), win10ReviewedRuleId)
        expectOnlyNoGrant(await dryRun(win10UnreviewedRuleId, action), win10UnreviewedRuleId)
      })
    }

    const filterPairs = {
      result: [
        { field: 'result', value: 'fail' },
        { field: 'result', value: 'pass' }
      ],
      detail: [
        { field: 'detail', condition: 'beginsWith', value: 'test' },
        { field: 'detail', condition: 'beginsWith', value: 'no such text' }
      ],
      status: [
        { field: 'status', value: 'submitted' },
        { field: 'status', value: 'saved' }
      ]
    }
    for (const [field, filters] of Object.entries(filterPairs)) {
      for (const action of ['update', 'merge']) {
        it(`action ${action}: the response is the same whether or not a ${field} filter matches the Review`, async () => {
          for (const filter of filters) {
            expectOnlyNoGrant(await dryRun(win10ReviewedRuleId, action, [filter]), win10ReviewedRuleId)
          }
        })
      }
    }
  })

  describe('rules.benchmarkIds naming a STIG assigned outside a Restricted user\'s ACL', () => {

    const collectionStigs = async token => {
      const res = await utils.executeRequest(`${config.baseUrl}/collections/${collectionX}/stigs`, 'GET', token)
      expect(res.status).to.equal(200)
      return res.body.map(stig => stig.benchmarkId)
    }

    const dryRun = (token, assets, benchmarkIds, action) => postBatch(token, {
      source: { review: { result: 'pass', detail: intruderDetail, comment: intruderDetail } },
      assets,
      rules: { benchmarkIds },
      action,
      dryRun: true
    })

    const noCandidates = { willInsert: 0, willUpdate: 0, willFailValidation: 0, validationErrors: [] }

    before(async function () {
      await utils.loadAppData()
      // assign a STIG only to an Asset the lvl1 ACL does not include
      const res = await utils.executeRequest(
        `${config.baseUrl}/assets/${assetXOutsideAcl}/stigs/${rhelStig}`,
        'PUT',
        config.adminToken
      )
      expect(res.status).to.equal(200)
      expect(await collectionStigs(config.adminToken)).to.include(rhelStig).and.not.include(unassignedStig)
      expect(await collectionStigs(lvl1.token)).to.not.include(rhelStig)
    })

    for (const action of ['insert', 'update', 'merge']) {
      it(`action ${action}: the response is the same as for a STIG that is not assigned in the Collection`, async () => {
        for (const assets of [{ assetIds: [assetX] }, { benchmarkIds: [vpnStig] }]) {
          const outsideAcl = await dryRun(lvl1.token, assets, [rhelStig], action)
          const unassigned = await dryRun(lvl1.token, assets, [unassignedStig], action)
          expect(outsideAcl.status).to.equal(200)
          expect(outsideAcl.body).to.eql(noCandidates)
          expect(unassigned.status).to.equal(200)
          expect(unassigned.body).to.eql(noCandidates)
        }
      })
    }

    it('adding that STIG to a list of benchmarkIds does not change the response', async () => {
      const alone = await dryRun(lvl1.token, { assetIds: [assetX] }, [vpnStig])
      const withOutsideAcl = await dryRun(lvl1.token, { assetIds: [assetX] }, [vpnStig, rhelStig])
      expect(alone.status).to.equal(200)
      expect(alone.body.willInsert + alone.body.willUpdate).to.be.greaterThan(0)
      expect(withOutsideAcl.status).to.equal(200)
      expect(withOutsideAcl.body).to.eql(alone.body)
    })

    it('a STIG the ACL gives Read to still fails validation for each of its Rules', async () => {
      const res = await dryRun(lvl1.token, { assetIds: [assetX] }, [win10Stig])
      expect(res.status).to.equal(200)
      expect(res.body.willInsert + res.body.willUpdate).to.equal(0)
      expect(res.body.willFailValidation).to.be.greaterThan(0)
      for (const validationError of res.body.validationErrors) {
        expect(validationError.error).to.equal(noGrantError)
      }
    })

    it('Full user still gets a validation failure for each Rule of a STIG not assigned to the Asset', async () => {
      const res = await dryRun(lvl2.token, { assetIds: [assetX] }, [rhelStig])
      expect(res.status).to.equal(200)
      expect(res.body.willInsert + res.body.willUpdate).to.equal(0)
      expect(res.body.willFailValidation).to.be.greaterThan(0)
      for (const validationError of res.body.validationErrors) {
        expect(validationError.error).to.equal(noGrantError)
      }
    })
  })

  describe('Requests within the user\'s access still succeed', () => {

    beforeEach(async function () {
      await utils.loadAppData()
    })

    it('Full user writes to member Assets given as assetIds', async () => {
      const res = await postBatch(lvl2.token, {
        source: { review: { result: 'fail', detail: 'batch detail', comment: 'batch comment' } },
        assets: { assetIds: [assetX, assetXOther] },
        rules: { ruleIds: [vpnRuleId] }
      })
      expect(res.status).to.equal(200)
      expect(res.body.failedValidation).to.equal(0)
      expect(res.body.inserted + res.body.updated).to.equal(2)
      for (const assetId of [assetX, assetXOther]) {
        const review = (await getReviews(collectionX, assetId, vpnStig)).find(r => r.ruleId === vpnRuleId)
        expect(review.detail).to.equal('batch detail')
      }
    })

    it('Restricted user writes the one STIG the ACL gives rw to', async () => {
      const res = await postBatch(lvl1.token, {
        source: { review: { result: 'pass', detail: 'batch detail', comment: 'batch comment' } },
        assets: { benchmarkIds: [vpnStig] },
        rules: { benchmarkIds: [vpnStig] }
      })
      expect(res.status).to.equal(200)
      expect(res.body.failedValidation).to.equal(0)
      const reviews = await getReviews(collectionX, assetX, vpnStig)
      expect(reviews).to.have.lengthOf(res.body.inserted + res.body.updated)
      for (const review of reviews) {
        expect(review.detail).to.equal('batch detail')
      }
    })

    it('Full user writes every STIG named when several benchmarkIds are given', async () => {
      const res = await postBatch(lvl2.token, {
        source: { review: { result: 'pass', detail: 'batch detail', comment: 'batch comment' } },
        assets: { benchmarkIds: [vpnStig, win10Stig] },
        rules: { benchmarkIds: [vpnStig, win10Stig] }
      })
      expect(res.status).to.equal(200)
      expect(res.body.failedValidation).to.equal(0)
      for (const benchmarkId of [vpnStig, win10Stig]) {
        const reviews = await getReviews(collectionX, assetX, benchmarkId)
        expect(reviews).to.not.be.empty
        for (const review of reviews) {
          expect(review.detail).to.equal('batch detail')
        }
      }
    })

    it('updateFilters still select among the Reviews the user has a grant for', async () => {
      const current = (await getReviews(collectionX, assetX, vpnStig)).find(r => r.ruleId === vpnRuleId)
      const otherResult = current.result === 'pass' ? 'fail' : 'pass'
      const dryRun = value => postBatch(lvl1.token, {
        source: { review: { comment: 'batch comment' } },
        assets: { assetIds: [assetX] },
        rules: { ruleIds: [vpnRuleId] },
        action: 'update',
        updateFilters: [{ field: 'result', value }],
        dryRun: true
      })
      const resMatch = await dryRun(current.result)
      expect(resMatch.status).to.equal(200)
      expect(resMatch.body.willUpdate).to.equal(1)
      const resNoMatch = await dryRun(otherResult)
      expect(resNoMatch.status).to.equal(200)
      expect(resNoMatch.body.willUpdate).to.equal(0)
      expect(resNoMatch.body.willFailValidation).to.equal(0)
    })
  })
})

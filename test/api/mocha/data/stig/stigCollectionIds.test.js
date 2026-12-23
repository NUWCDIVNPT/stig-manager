import { config } from '../../testConfig.js'
import * as utils from '../../utils/testUtils.js'
import { iterations } from '../../iterations.js'
import deepEqualInAnyOrder from 'deep-equal-in-any-order'
import { use, expect } from 'chai'
use(deepEqualInAnyOrder)

/**
 * The collectionIds property of STIGs and revisions is scoped to the requester's grants.
 *
 * Fixtures from appdata.jsonl:
 *   VPN_SRG_TEST is assigned in Collections 1, 21 and 83
 *   Windows_10_STIG_TEST is assigned in Collections 1 and 21
 *   lvl1: Restricted in 21, with an ACL that gives access to both STIGs
 *   lvl2: Full in 1 and 21; lvl3: Manage in 1 and 21; lvl4: Owner in 1 and 21
 *   stigmanadmin: Owner in 1, 21 and 83
 *   collectioncreator: no grants
 *
 * The tests add a Collection ("temp") in which both STIGs are assigned to one Asset:
 *   lvl4: Owner; stigmanadmin: no grant
 *   lvl1: Restricted, ACL gives access to Windows_10_STIG_TEST and denies VPN_SRG_TEST
 *   lvl2: Restricted, ACL gives access to VPN_SRG_TEST only
 *
 * Every Collection pins the current revision of each STIG assigned to it.
 */
describe('GET - collectionIds of STIGs and revisions', () => {
  const vpn = 'VPN_SRG_TEST'
  const windows = 'Windows_10_STIG_TEST'
  const TEMP = 'temp'
  const user = Object.fromEntries(iterations.map(iteration => [iteration.name, iteration]))
  const revisionStrs = {}
  let tempCollectionId

  const cases = [
    { name: 'collectioncreator', role: 'no grants', [vpn]: [], [windows]: [] },
    { name: 'lvl1', role: 'Restricted grants only', [vpn]: ['21'], [windows]: ['21', TEMP] },
    { name: 'lvl2', role: 'Full and Restricted grants', [vpn]: ['1', '21', TEMP], [windows]: ['1', '21'] },
    { name: 'lvl3', role: 'Manage grants', [vpn]: ['1', '21'], [windows]: ['1', '21'] },
    { name: 'lvl4', role: 'Owner grants', [vpn]: ['1', '21', TEMP], [windows]: ['1', '21', TEMP] },
    { name: 'stigmanadmin', role: 'admin, not elevated', [vpn]: ['1', '21', '83'], [windows]: ['1', '21'] },
    { name: 'stigmanadmin', role: 'admin, elevated', elevate: true, [vpn]: ['1', '21', '83', TEMP], [windows]: ['1', '21', TEMP] },
  ]

  async function request(path, method, token, body, status = 200) {
    const res = await utils.executeRequest(`${config.baseUrl}${path}`, method, token, body)
    expect(res.status, `${method} ${path}`).to.eql(status)
    return res.body
  }

  before(async function () {
    await utils.loadAppData()

    const tempCollection = await utils.createTempCollection({
      name: 'stigCollectionIds' + utils.getUUIDSubString(),
      description: '',
      metadata: {},
      grants: [
        { userId: user.lvl4.userId, roleId: 4 },
        { userId: user.lvl1.userId, roleId: 1 },
        { userId: user.lvl2.userId, roleId: 1 },
      ],
      labels: []
    })
    tempCollectionId = tempCollection.collectionId

    await request('/assets', 'POST', user.lvl4.token, {
      name: 'stigCollectionIds',
      collectionId: tempCollectionId,
      description: '',
      ip: '1.1.1.1',
      noncomputing: false,
      labelNames: [],
      metadata: {},
      stigs: [vpn, windows]
    }, 201)

    const acls = {
      lvl1: [{ benchmarkId: windows, access: 'r' }, { benchmarkId: vpn, access: 'none' }],
      lvl2: [{ benchmarkId: vpn, access: 'rw' }]
    }
    const grants = await request(`/collections/${tempCollectionId}/grants`, 'GET', user.lvl4.token)
    for (const name in acls) {
      const { grantId } = grants.find(grant => grant.user?.userId === user[name].userId)
      await request(`/collections/${tempCollectionId}/grants/${grantId}/acl`, 'PUT', user.lvl4.token, acls[name])
    }

    for (const benchmarkId of [vpn, windows]) {
      revisionStrs[benchmarkId] = (await request(`/stigs/${benchmarkId}`, 'GET', user.stigmanadmin.token)).lastRevisionStr
    }
    const pins = [
      ['1', vpn, user.stigmanadmin],
      ['21', vpn, user.stigmanadmin],
      ['83', vpn, user.stigmanadmin],
      [tempCollectionId, vpn, user.lvl4],
      ['1', windows, user.stigmanadmin],
      ['21', windows, user.stigmanadmin],
      [tempCollectionId, windows, user.lvl4],
    ]
    for (const [collectionId, benchmarkId, { token }] of pins) {
      const stig = await request(`/collections/${collectionId}/stigs/${benchmarkId}`, 'POST', token,
        { defaultRevisionStr: revisionStrs[benchmarkId] })
      expect(stig.revisionPinned).to.eql(true)
    }
  })

  after(async function () {
    await utils.loadAppData()
  })

  for (const testCase of cases) {
    describe(`iteration:${testCase.name} (${testCase.role})`, () => {
      const { token } = user[testCase.name]
      const get = (path, params = {}) => {
        const query = new URLSearchParams(testCase.elevate ? { ...params, elevate: 'true' } : params)
        return request(`${path}?${query}`, 'GET', token)
      }

      for (const benchmarkId of [vpn, windows]) {
        describe(benchmarkId, () => {
          const expectScoped = item => {
            const expected = testCase[benchmarkId].map(id => id === TEMP ? tempCollectionId : id)
            expect(item.collectionIds).to.deep.equalInAnyOrder(expected)
          }
          const findRevision = revisions => revisions.find(revision => revision.revisionStr === revisionStrs[benchmarkId])

          it('getSTIGs - STIG', async () => {
            const stigs = await get('/stigs')
            expectScoped(stigs.find(stig => stig.benchmarkId === benchmarkId))
          })
          it('getSTIGs, projection=revisions - STIG', async () => {
            const stigs = await get('/stigs', { projection: 'revisions' })
            expectScoped(stigs.find(stig => stig.benchmarkId === benchmarkId))
          })
          it('getSTIGs, projection=revisions - revision', async () => {
            const stigs = await get('/stigs', { projection: 'revisions' })
            expectScoped(findRevision(stigs.find(stig => stig.benchmarkId === benchmarkId).revisions))
          })
          it('getStigById - STIG', async () => {
            expectScoped(await get(`/stigs/${benchmarkId}`))
          })
          it('getStigById - revision', async () => {
            expectScoped(findRevision((await get(`/stigs/${benchmarkId}`)).revisions))
          })
          it('getRevisionsByBenchmarkId', async () => {
            expectScoped(findRevision(await get(`/stigs/${benchmarkId}/revisions`)))
          })
          it('getRevisionByString - revisionStr', async () => {
            expectScoped(await get(`/stigs/${benchmarkId}/revisions/${revisionStrs[benchmarkId]}`))
          })
          it('getRevisionByString - latest', async () => {
            expectScoped(await get(`/stigs/${benchmarkId}/revisions/latest`))
          })
        })
      }
    })
  }
})

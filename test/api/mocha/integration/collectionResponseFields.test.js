/**
 * Which properties Collection responses include, by the requester's Role and by elevation.
 *
 * - `metadata` and the `grants` and `users` projections require the Manage Role or above.
 * - The `metadata` filter of getCollections matches only Collections where the requester has the
 *   Manage Role or above, so it does not confirm values the requester cannot read.
 * - `settings` and the `owners` projection are available to every grantee.
 * - Elevated requests manage a Collection's name, description and Grants. They never return
 *   `settings`, `metadata`, or the `assets`, `stigs` and `labels` projections, even when the
 *   requester also has a Grant to the Collection.
 */
import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import reference from '../referenceData.js'
import { iterations } from '../iterations.js'
import { expect } from 'chai'

const tokenOf = name => iterations.find(i => i.name === name).token
const adminToken = tokenOf('stigmanadmin')
const creator = iterations.find(i => i.name === 'collectioncreator')

const collectionId = reference.testCollection.collectionId
const contentProperties = ['settings', 'metadata', 'assets', 'stigs', 'labels']
const allProjections = ['assets', 'grants', 'users', 'owners', 'statistics', 'stigs', 'labels']

const request = (path, method, token, body) => utils.executeRequest(`${config.baseUrl}${path}`, method, token, body)
const projectionQuery = projections => projections.map(p => `projection=${p}`).join('&')

const belowManage = ['lvl1', 'lvl2']
const manageAndAbove = ['lvl3', 'lvl4', 'stigmanadmin']

describe('Collection response properties', function () {

  before(async function () {
    await utils.loadAppData()
  })

  for (const name of belowManage) {
    describe(`below Manage: ${name}`, function () {
      const token = tokenOf(name)

      for (const projection of ['grants', 'users']) {
        it(`getCollection rejects the ${projection} projection`, async function () {
          const res = await request(`/collections/${collectionId}?projection=${projection}`, 'GET', token)
          expect(res.status).to.eql(403)
        })
        it(`getCollection rejects the ${projection} projection when combined with others`, async function () {
          const res = await request(`/collections/${collectionId}?projection=owners&projection=${projection}`, 'GET', token)
          expect(res.status).to.eql(403)
        })
      }
      it('getCollection returns settings and the other projections, without metadata', async function () {
        const projections = ['assets', 'owners', 'statistics', 'stigs', 'labels']
        const res = await request(`/collections/${collectionId}?${projectionQuery(projections)}`, 'GET', token)
        expect(res.status).to.eql(200)
        expect(res.body).to.have.all.keys('collectionId', 'name', 'description', 'settings', ...projections)
        expect(res.body.settings).to.have.property('fields')
        expect(res.body.owners).to.have.lengthOf(reference.testCollection.owners.length)
      })
      it('getCollections returns settings, without metadata', async function () {
        const res = await request('/collections?projection=owners', 'GET', token)
        expect(res.status).to.eql(200)
        const collection = res.body.find(c => c.collectionId === collectionId)
        expect(collection).to.have.all.keys('collectionId', 'name', 'description', 'settings', 'owners')
        expect(collection.settings).to.have.property('fields')
      })
    })
  }

  for (const name of manageAndAbove) {
    describe(`Manage and above: ${name}`, function () {
      const token = tokenOf(name)

      it('getCollection returns every property', async function () {
        const res = await request(`/collections/${collectionId}?${projectionQuery(allProjections)}`, 'GET', token)
        expect(res.status).to.eql(200)
        expect(res.body).to.have.all.keys('collectionId', 'name', 'description', 'settings', 'metadata', ...allProjections)
        expect(res.body.metadata).to.be.an('object')
      })
      it('getCollections returns settings and metadata', async function () {
        const res = await request('/collections', 'GET', token)
        expect(res.status).to.eql(200)
        const collection = res.body.find(c => c.collectionId === collectionId)
        expect(collection).to.have.all.keys('collectionId', 'name', 'description', 'settings', 'metadata')
        expect(collection.metadata).to.be.an('object')
      })
    })
  }

  describe('Role differs between Collections', function () {
    let managed

    before(async function () {
      managed = await utils.createTempCollection({
        name: `managed-${utils.getUUIDSubString()}`,
        metadata: { key: 'value' },
        grants: [
          { userId: '1', roleId: 4 },
          { userId: iterations.find(i => i.name === 'lvl1').userId, roleId: 3 }
        ]
      })
    })
    after(async function () {
      await utils.deleteCollection(managed.collectionId)
    })

    it('getCollections decides on metadata for each Collection separately', async function () {
      const res = await request('/collections', 'GET', tokenOf('lvl1'))
      expect(res.status).to.eql(200)
      expect(res.body.find(c => c.collectionId === managed.collectionId).metadata).to.eql({ key: 'value' })
      expect(res.body.find(c => c.collectionId === collectionId)).to.not.have.property('metadata')
    })
    it('the metadata filter matches only Collections the requester can manage', async function () {
      // lvl1 has a Grant to both Collections, and manages only one
      const { collectionMetadataKey, collectionMetadataValue } = reference.testCollection
      const unmanaged = await request(`/collections?metadata=${collectionMetadataKey}%3A${collectionMetadataValue}`, 'GET', tokenOf('lvl1'))
      expect(unmanaged.status).to.eql(200)
      expect(unmanaged.body).to.eql([])

      const res = await request('/collections?metadata=key%3Avalue', 'GET', tokenOf('lvl1'))
      expect(res.status).to.eql(200)
      expect(res.body.map(c => c.collectionId)).to.eql([managed.collectionId])
    })
    it('the metadata filter matches nothing when the requester manages no Collection', async function () {
      const { collectionMetadataKey, collectionMetadataValue } = reference.testCollection
      const res = await request(`/collections?metadata=${collectionMetadataKey}%3A${collectionMetadataValue}`, 'GET', tokenOf('lvl2'))
      expect(res.status).to.eql(200)
      expect(res.body).to.eql([])
    })
    it('the metadata filter still matches for a Manage user', async function () {
      const { collectionMetadataKey, collectionMetadataValue } = reference.testCollection
      const res = await request(`/collections?metadata=${collectionMetadataKey}%3A${collectionMetadataValue}`, 'GET', tokenOf('lvl3'))
      expect(res.status).to.eql(200)
      expect(res.body.map(c => c.collectionId)).to.include(collectionId)
    })
  })

  describe('elevated requests', function () {
    let ungranted
    const label = { name: 'label', description: '', color: 'ffffff' }

    function expectManagementPropertiesOnly (body, projections = []) {
      expect(body).to.include.keys('collectionId', 'name', 'description', ...projections)
      expect(body).to.not.have.any.keys(...contentProperties)
    }

    before(async function () {
      // A Collection in which the elevating user has no Grant
      const res = await request('/collections?projection=labels', 'POST', creator.token, {
        name: `ungranted-${utils.getUUIDSubString()}`,
        description: 'original',
        metadata: { key: 'value' },
        labels: [label],
        grants: [{ userId: creator.userId, roleId: 4 }]
      })
      expect(res.status).to.eql(201)
      ungranted = res.body
    })

    it('getCollection returns 403 without elevate', async function () {
      const res = await request(`/collections/${ungranted.collectionId}`, 'GET', adminToken)
      expect(res.status).to.eql(403)
    })
    it('getCollection omits content for a Collection with no Grant', async function () {
      const res = await request(`/collections/${ungranted.collectionId}?elevate=true&${projectionQuery(allProjections)}`, 'GET', adminToken)
      expect(res.status).to.eql(200)
      expectManagementPropertiesOnly(res.body, ['grants', 'users', 'owners', 'statistics'])
      expect(res.body.grants).to.have.lengthOf(1)
    })
    it('getCollection omits content for a Collection with a Grant', async function () {
      const res = await request(`/collections/${collectionId}?elevate=true&${projectionQuery(allProjections)}`, 'GET', adminToken)
      expect(res.status).to.eql(200)
      expectManagementPropertiesOnly(res.body, ['grants', 'users', 'owners', 'statistics'])
    })
    it('the getCollections metadata filter does not match a Collection with no Grant', async function () {
      const res = await request('/collections?elevate=true&metadata=key%3Avalue', 'GET', adminToken)
      expect(res.status).to.eql(200)
      expect(res.body.map(c => c.collectionId)).to.not.include(ungranted.collectionId)
    })
    it('getCollections omits content for every Collection', async function () {
      const res = await request('/collections?elevate=true&projection=owners&projection=statistics', 'GET', adminToken)
      expect(res.status).to.eql(200)
      expect(res.body.map(c => c.collectionId)).to.include.members([collectionId, ungranted.collectionId])
      for (const collection of res.body) {
        expectManagementPropertiesOnly(collection, ['owners', 'statistics'])
      }
    })
    it('updateCollection updates the Collection and omits content, including requested labels', async function () {
      const res = await request(`/collections/${ungranted.collectionId}?elevate=true&projection=labels`, 'PATCH', adminToken, { description: 'patched' })
      expect(res.status).to.eql(200)
      expect(res.body.description).to.eql('patched')
      expectManagementPropertiesOnly(res.body)
    })
    it('replaceCollection omits content', async function () {
      // the requester has a Grant to this Collection
      const temp = await utils.createTempCollection()
      const res = await request(`/collections/${temp.collectionId}?elevate=true&${projectionQuery(allProjections)}`, 'PUT', adminToken, {
        name: `replaced-${utils.getUUIDSubString()}`,
        description: 'replaced',
        grants: [{ userId: creator.userId, roleId: 4 }]
      })
      expect(res.status).to.eql(200)
      expectManagementPropertiesOnly(res.body, ['grants', 'users', 'owners', 'statistics'])
      await utils.deleteCollection(temp.collectionId)
    })
    it('createCollection and deleteCollection omit content', async function () {
      const created = await request(`/collections?elevate=true&${projectionQuery(allProjections)}`, 'POST', adminToken, {
        name: `elevated-${utils.getUUIDSubString()}`,
        grants: [{ userId: creator.userId, roleId: 4 }]
      })
      expect(created.status).to.eql(201)
      expectManagementPropertiesOnly(created.body, ['grants', 'users', 'owners', 'statistics'])

      const deleted = await request(`/collections/${created.body.collectionId}?elevate=true&${projectionQuery(allProjections)}`, 'DELETE', adminToken)
      expect(deleted.status).to.eql(200)
      expectManagementPropertiesOnly(deleted.body, ['grants', 'users', 'owners', 'statistics'])
    })
  })

  describe('write responses without elevation', function () {
    let created

    it('createCollection returns every property, including to a creator who takes no Grant', async function () {
      const res = await request(`/collections?${projectionQuery(allProjections)}`, 'POST', creator.token, {
        name: `created-${utils.getUUIDSubString()}`,
        metadata: { key: 'value' },
        grants: [{ userId: iterations.find(i => i.name === 'lvl3').userId, roleId: 3 }, { userId: '1', roleId: 4 }]
      })
      expect(res.status).to.eql(201)
      expect(res.body).to.include.keys('settings', 'metadata', ...allProjections)
      expect(res.body.metadata).to.eql({ key: 'value' })
      created = res.body
    })
    it('updateCollection returns every property to a Manage user', async function () {
      const res = await request(`/collections/${created.collectionId}?${projectionQuery(allProjections)}`, 'PATCH', tokenOf('lvl3'), { description: 'patched' })
      expect(res.status).to.eql(200)
      expect(res.body).to.include.keys('settings', 'metadata', ...allProjections)
    })
  })
})

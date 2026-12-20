
import {config } from '../../testConfig.js'
import * as utils from '../../utils/testUtils.js'
import reference from '../../referenceData.js'
import {iterations} from '../../iterations.js'
import { expect } from 'chai'

describe('GET - Op', () => {
  let disabledCollection
  before(async function () {
    await utils.loadAppData()
  })

  for(const iteration of iterations){
    describe(`iteration:${iteration.name}`, () => {
      describe('getAppData - /op/appdata', () => {
        it('Export application data', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/appdata?format=jsonl&elevate=true`, 'GET', iteration.token)
          if(iteration.name !== "stigmanadmin"){
            expect(res.status).to.eql(403)
            return
          }
          expect(res.status).to.eql(200)
        })
      })
      describe('getConfiguration - /op/configuration', () => {
        it('Return API version and configuration information', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/configuration`, 'GET', iteration.token)
          expect(res.status).to.eql(200)
        })
        it('delate alter test', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/configuration`, 'GET', iteration.token)
          expect(res.status).to.eql(200)
        })
      })
      describe('getAppInfo - /op/appinfo', () => {
        it('Return API Deployment Details', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', iteration.token)
          if(iteration.name !== "stigmanadmin"){
            expect(res.status).to.eql(403)
            return
          }
          expect(res.status).to.eql(200)
          expect(res.body).to.be.an('object')
          const rtc = reference.testCollection
          expect(res.body).to.nested.include({
            schema: 'stig-manager-appinfo-v1.1',
            [`collections.${rtc.collectionId}.state`]: rtc.appinfo.state,
            [`collections.${rtc.collectionId}.assets`]: rtc.appinfo.assets,
            [`collections.${rtc.collectionId}.assetsDisabled`]: rtc.appinfo.assetsDisabled,
            [`collections.${rtc.collectionId}.reviews`]: rtc.appinfo.reviews,
            [`collections.${rtc.collectionId}.reviewsDisabled`]: rtc.appinfo.reviewsDisabled,

          })
        })

        const tourId = 'appinfoTest'
        const usersWithTour = appinfo => Object.values(appinfo.users.userInfo).filter(user => tourId in user.tours)

        it('Return the tours each user has seen and a count of users by tour', async () => {
          if(iteration.name === "stigmanadmin"){
            const patched = await utils.executeRequest(`${config.baseUrl}/user/web-preferences`, 'PATCH', iteration.token, { tours: { [tourId]: '2026-01-01' } })
            expect(patched.status).to.eql(200)
          }
          const res = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', iteration.token)
          if(iteration.name !== "stigmanadmin"){
            expect(res.status).to.eql(403)
            return
          }
          expect(res.status).to.eql(200)
          const { userInfo, userTourCounts } = res.body.users
          const users = Object.values(userInfo)
          for (const user of users) {
            expect(user.tours).to.be.an('object')
          }
          const usersWithoutTours = users.filter(user => Object.keys(user.tours).length === 0).length
          expect(userTourCounts.none).to.eql(usersWithoutTours)
          expect(usersWithTour(res.body)).to.have.lengthOf(1)
          expect(userTourCounts[tourId]).to.eql(1)
        })

        it('Stop counting a tour the user has forgotten', async () => {
          if(iteration.name !== "stigmanadmin"){
            return
          }
          await utils.executeRequest(`${config.baseUrl}/user/web-preferences`, 'PATCH', iteration.token, { tours: { [tourId]: null } })
          const res = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', iteration.token)
          expect(res.status).to.eql(200)
          expect(usersWithTour(res.body)).to.have.lengthOf(0)
          expect(res.body.users.userTourCounts).to.not.have.property(tourId)
        })

        it('Return API Deployment Details with includeRowCounts=true', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true&includeRowCounts=true`, 'GET', iteration.token)
          if(iteration.name !== "stigmanadmin"){
            expect(res.status).to.eql(403)
            return
          }
          expect(res.status).to.eql(200)
          expect(res.body).to.be.an('object')
          expect(res.body.mysql).to.be.an('object')
          expect(res.body.mysql.tables).to.be.an('object')
          
          // When includeRowCounts=true, rowCount should be actual numbers
          for (const tableName in res.body.mysql.tables) {
            const table = res.body.mysql.tables[tableName]
            expect(table).to.have.property('rowCount')
            expect(table.rowCount).to.be.a('number')
          }
        })

        it('Return API Deployment Details with includeRowCounts=false', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true&includeRowCounts=false`, 'GET', iteration.token)
          if(iteration.name !== "stigmanadmin"){
            expect(res.status).to.eql(403)
            return
          }
          expect(res.status).to.eql(200)
          expect(res.body).to.be.an('object')
          expect(res.body.mysql).to.be.an('object')
          expect(res.body.mysql.tables).to.be.an('object')
          
          // When includeRowCounts=false, rowCount should be null
          for (const tableName in res.body.mysql.tables) {
            const table = res.body.mysql.tables[tableName]
            expect(table).to.have.property('rowCount')
            expect(table.rowCount).to.be.null
          }
        })

        it('Return API Deployment Details without includeRowCounts param (should default to false)', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', iteration.token)
          if(iteration.name !== "stigmanadmin"){
            expect(res.status).to.eql(403)
            return
          }
          expect(res.status).to.eql(200)
          expect(res.body).to.be.an('object')
          expect(res.body.mysql).to.be.an('object')
          expect(res.body.mysql.tables).to.be.an('object')
          
          // When includeRowCounts is not specified, it defaults to false, so rowCount should be null
          for (const tableName in res.body.mysql.tables) {
            const table = res.body.mysql.tables[tableName]
            expect(table).to.have.property('rowCount')
            expect(table.rowCount).to.be.null
          }
        })
      })
      describe('getDefinition - /op/definition', () => {
        it('Return API Deployment Definition', async () => {
          const res = await utils.executeRequest(`${config.baseUrl}/op/definition`, 'GET', iteration.token)
          expect(res.status).to.eql(200)
        })
      })
      describe('getDefinition - /op/definition - with jsonPath param', () => {
        // The API validator rejects the reserved characters !'()* unless they are encoded, which encodeURIComponent does not do
        const getByJsonpath = (jsonpath) => {
          const encoded = encodeURIComponent(jsonpath).replace(/[!'()*]/g, c => '%' + c.charCodeAt(0).toString(16))
          return utils.executeRequest(`${config.baseUrl}/op/definition?jsonpath=${encoded}`, 'GET', iteration.token)
        }
        it('Return API Deployment Definition', async () => {
          const res = await getByJsonpath('$.components.schemas.RoleId')
          expect(res.status).to.eql(200)
          const expectedSchema =  [
            {
              maximum: 4,
              minimum: 1,
              type: "integer"
            }
          ]
          expect(res.body[0]).to.deep.equal(expectedSchema[0])
        })
        it('Return a value selected by array position', async () => {
          const res = await getByJsonpath('$.components.parameters.TaskNamePath.schema.enum.0')
          expect(res.status).to.eql(200)
          expect(res.body).to.eql(['review-aging'])
        })
        it('Return a value selected by endpoint path', async () => {
          const res = await getByJsonpath('$.paths./op/state/sse')
          expect(res.status).to.eql(200)
          expect(res.body).to.have.lengthOf(1)
          expect(res.body[0]).to.have.property('get')
        })
        it('Return a value selected by endpoint path with a path parameter', async () => {
          const res = await getByJsonpath('$.paths./collections/{collectionId}.get.operationId')
          expect(res.status).to.eql(200)
          expect(res.body).to.eql(['getCollection'])
        })
        it('Return a value selected by a $ref key', async () => {
          const res = await getByJsonpath('$.components.schemas.ApiVersion.$ref')
          expect(res.status).to.eql(200)
          expect(res.body).to.eql(['#/components/schemas/Version'])
        })
        it('Return an empty array when nothing matches', async () => {
          for (const jsonpath of ['$.info.nope', '$.info.version.nope', '$.constructor', '$.__proto__']) {
            const res = await getByJsonpath(jsonpath)
            expect(res.status, jsonpath).to.eql(200)
            expect(res.body, jsonpath).to.eql([])
          }
        })
        const unsupported = {
          'filter': '$.paths[?(@.get)]',
          'script': '$.servers[(@.length-1)]',
          'union': '$[$,$].nope',
          'wildcard': '$.paths[*]',
          'recursive descent': '$..operationId',
          'slice': '$.servers[0:1]',
          'quoted name': "$.paths['/op/definition']",
          'array index': '$.servers[0]'
        }
        for (const [name, jsonpath] of Object.entries(unsupported)) {
          it(`Reject a ${name} expression`, async () => {
            const res = await getByJsonpath(jsonpath)
            expect(res.status).to.eql(400)
          })
        }
      })
    })
  }
})

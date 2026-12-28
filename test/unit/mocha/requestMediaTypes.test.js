import { expect } from 'chai'
import http from 'node:http'
import fs from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const apiSourceDir = fileURLToPath(new URL('../../../api/source/', import.meta.url))
const apiRequire = createRequire(join(apiSourceDir, 'index.js'))
const express = apiRequire('express')
const yaml = apiRequire('js-yaml')
const config = require('../../../api/source/utils/config.js')
const logger = require('../../../api/source/utils/logger.js')
const state = require('../../../api/source/utils/state.js')
const OperationService = require('../../../api/source/service/OperationService.js')
const configureMiddleware = require('../../../api/source/bootstrap/middlewares.js')
// The OpenAPI middleware calls useAjvCache() each time it builds a validator
const validatorUtil = require(join(dirname(apiRequire.resolve('express-openapi-validator')), 'middlewares/util.js'))

// The project's own middleware, API definition and controllers run. Only the service is replaced.
describe('request media types', function () {
  const originals = {
    getConfiguration: OperationService.getConfiguration,
    useAjvCache: validatorUtil.useAjvCache,
    responseValidation: config.settings.responseValidation,
    logMode: config.log.mode
  }
  const servers = []
  let built

  async function startApp () {
    const app = express()
    configureMiddleware(app)
    const server = app.listen(0, '127.0.0.1')
    servers.push(server)
    await new Promise(resolve => server.once('listening', resolve))
    return (path, contentType) => new Promise((resolve, reject) => {
      const headers = contentType === undefined ? {} : { 'Content-Type': contentType }
      http.get({ host: '127.0.0.1', port: server.address().port, path, headers, agent: false }, res => {
        res.resume()
        res.on('end', () => resolve(res.statusCode))
      }).on('error', reject)
    })
  }

  before(function () {
    this.previousState = state.currentState
    state.setState('available')
    OperationService.getConfiguration = async () => ({})
    validatorUtil.useAjvCache = function () {
      built++
      return originals.useAjvCache.apply(this, arguments)
    }
  })
  after(function () {
    OperationService.getConfiguration = originals.getConfiguration
    validatorUtil.useAjvCache = originals.useAjvCache
    for (const server of servers) server.close()
    state.setState(this.previousState)
  })
  beforeEach(function () { built = 0 })
  afterEach(function () {
    config.settings.responseValidation = originals.responseValidation
    config.log.mode = originals.logMode
  })

  const manyValues = {
    'media types': i => `a/b${i}`,
    'parameters of a media type the API uses': i => `application/json; p${i}=${i}`,
    'charsets': i => `application/json; charset=c${i}`,
    'values without a media type': i => `; p=${i}`
  }

  // These operations need no token
  for (const path of ['/api/op/state', '/api/op/configuration', '/api/op/definition?jsonpath=%24.info.title']) {
    describe(`GET ${path}`, function () {
      let request
      before(async function () { request = await startApp() })
      for (const [title, value] of Object.entries(manyValues)) {
        it(`does not build validators for new ${title}`, async function () {
          expect(await request(path, value('first'))).to.equal(200)
          built = 0
          for (let i = 0; i < 10; i++) {
            expect(await request(path, value(i))).to.equal(200)
          }
          expect(built).to.equal(0)
        })
      }
    })
  }

  it('builds a validator for the first request, so the tests above count the right thing', async function () {
    const request = await startApp()
    await request('/api/op/state')
    expect(built).to.be.greaterThan(0)
  })

  it('does not build response validators for new values', async function () {
    config.settings.responseValidation = 'logOnly'
    const request = await startApp()
    await request('/api/op/state', 'a/first')
    expect(built).to.be.greaterThan(2) // two for the request, the others for the responses
    built = 0
    for (let i = 0; i < 10; i++) await request('/api/op/state', `a/b${i}`)
    expect(built).to.equal(0)
  })

  it('logs the value the client sent', async function () {
    config.log.mode = 'combined'
    const request = await startApp()
    const logged = new Promise(resolve => {
      logger.loggerEvents.on('log', function onLog (entry) {
        if (entry.type !== 'transaction') return
        logger.loggerEvents.off('log', onLog)
        resolve(entry)
      })
    })
    await request('/api/op/state', 'Text/X-Sent; p=1')
    const { headers } = JSON.parse(JSON.stringify((await logged).data.request))
    expect(headers['content-type']).to.equal('Text/X-Sent; p=1')
    expect(headers.authorization).to.equal(false)
  })

  it('knows every request media type in the API definition', function () {
    const { requestMediaTypes, OTHER_MEDIA_TYPE } = require('../../../api/source/bootstrap/requestMediaType.js')
    const spec = yaml.load(fs.readFileSync(join(apiSourceDir, 'specification/stig-manager.yaml'), 'utf8'))
    const defined = new Set()
    for (const pathItem of Object.values(spec.paths)) {
      for (const operation of Object.values(pathItem)) {
        let body = operation?.requestBody
        if (body?.$ref) body = spec.components.requestBodies[body.$ref.split('/').pop()]
        for (const type of Object.keys(body?.content ?? {})) defined.add(type)
      }
    }
    expect([...requestMediaTypes]).to.have.members([...defined])
    // Operations that accept either of these would need a change to requestMediaType()
    expect([...defined]).to.not.include(OTHER_MEDIA_TYPE)
    expect([...defined].filter(type => type.includes('*'))).to.deep.equal([])
  })

  it('treats an empty value like a missing one', function () {
    const { requestMediaType } = require('../../../api/source/bootstrap/requestMediaType.js')
    const req = { headers: { 'content-type': '' } }
    requestMediaType(req, {}, () => {})
    expect(req.headers['content-type']).to.equal('')
  })
})

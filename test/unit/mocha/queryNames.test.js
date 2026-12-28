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
const state = require('../../../api/source/utils/state.js')
const OperationService = require('../../../api/source/service/OperationService.js')
const configureMiddleware = require('../../../api/source/bootstrap/middlewares.js')
// The OpenAPI middleware calls handleBracketNotationQueryFields() with the query of each request it validates
const { RequestParameterMutator } = require(join(dirname(apiRequire.resolve('express-openapi-validator')), 'middlewares/parsers/req.parameter.mutator.js'))

// The project's own middleware, API definition and controllers run. Only the service is replaced.
describe('query parameter names', function () {
  const originals = {
    getConfiguration: OperationService.getConfiguration,
    handleBrackets: RequestParameterMutator.prototype.handleBracketNotationQueryFields
  }
  const REFUSED = { error: 'Incorrect request.', detail: 'Query parameter names may not contain "[".' }
  let server, validated

  const request = (path, { method = 'GET', headers = {} } = {}) => new Promise((resolve, reject) => {
    http.request({ host: '127.0.0.1', port: server.address().port, method, path, headers, agent: false }, res => {
      let body = ''
      res.on('data', chunk => { body += chunk })
      res.on('end', () => resolve({ status: res.statusCode, body: body && JSON.parse(body) }))
    }).on('error', reject).end()
  })

  before(async function () {
    this.previousState = state.currentState
    state.setState('available')
    OperationService.getConfiguration = async () => ({})
    RequestParameterMutator.prototype.handleBracketNotationQueryFields = function (query) {
      validated.push(Object.keys(query))
      return originals.handleBrackets.call(this, query)
    }
    const app = express()
    configureMiddleware(app)
    server = app.listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
  })
  after(function () {
    OperationService.getConfiguration = originals.getConfiguration
    RequestParameterMutator.prototype.handleBracketNotationQueryFields = originals.handleBrackets
    server.close()
    state.setState(this.previousState)
  })
  beforeEach(function () { validated = [] })

  const refused = {
    'a bracketed name': 'a[b]=1',
    'an encoded bracketed name': 'a%5Bb%5D=1',
    'an encoded bracketed name in lower case': 'a%5bb%5d=1',
    'only an opening bracket': 'a[=1',
    'a closing bracket encoded in the value': 'a[b=%5D%3D1',
    'a name that starts with a bracket': '[a]=1',
    'a bracketed name without a value': 'a[b]',
    'a bracketed name after other names': 'x=1&y=2&a[b]=1',
    'a bracketed form of a name the operation defines': 'jsonpath[]=x',
    'a second parameter encoded in the name': 'elevate%5Bx%5D%3D1%26elevate=true',
    'many bracketed names': Array.from({ length: 1000 }, (_, i) => `a[${i}]=1`).join('&')
  }

  // These operations need no token
  for (const path of ['/api/op/state', '/api/op/configuration', '/api/op/definition']) {
    describe(`GET ${path}`, function () {
      for (const [title, query] of Object.entries(refused)) {
        it(`refuses ${title} before the OpenAPI middleware`, async function () {
          const { status, body } = await request(`${path}?${query}`)
          expect(status).to.equal(400)
          expect(body).to.deep.equal(REFUSED)
          expect(validated).to.deep.equal([])
        })
      }
    })
  }

  it('refuses a token that is not valid before it checks the names', async function () {
    const { status } = await request('/api/collections?a[b]=1', { headers: { Authorization: 'Bearer x' } })
    expect(status).to.equal(401)
    expect(validated).to.deep.equal([])
  })

  it('allows brackets in a value', async function () {
    const value = encodeURIComponent('a[b]')
    const { body } = await request(`/api/op/definition?jsonpath=${value}`)
    // This parameter has a pattern without brackets, so the OpenAPI middleware refuses the value
    expect(body.error).to.include('request/query/jsonpath must match pattern')
    expect(validated).to.deep.equal([['jsonpath']])
  })

  it('leaves other unknown names to the OpenAPI middleware', async function () {
    const { status, body } = await request('/api/op/state?a]=1')
    expect(status).to.equal(400)
    expect(body.error).to.include('Unknown query parameter')
    expect(validated).to.deep.equal([['a]']])
  })

  it('no query parameter in the API definition needs a bracket in its name', function () {
    const spec = yaml.load(fs.readFileSync(join(apiSourceDir, 'specification/stig-manager.yaml'), 'utf8'))
    const queryParameters = []
    ;(function collect (node) {
      if (node === null || typeof node !== 'object') return
      if (node.in === 'query' && typeof node.name === 'string') queryParameters.push(node)
      Object.values(node).forEach(collect)
    })(spec)
    expect(queryParameters.length).to.be.greaterThan(20)
    expect(queryParameters.filter(p => p.name.includes('[')).map(p => p.name)).to.deep.equal([])
    // Clients send a deepObject parameter as name[property]=value
    expect(queryParameters.filter(p => p.style === 'deepObject').map(p => p.name)).to.deep.equal([])
  })
})

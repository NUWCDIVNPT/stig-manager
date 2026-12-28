import { expect } from 'chai'
import net from 'node:net'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const require = createRequire(import.meta.url)
const apiSourceDir = fileURLToPath(new URL('../../../api/source/', import.meta.url))
const express = require(require.resolve('express', { paths: [apiSourceDir] }))
const state = require('../../../api/source/utils/state.js')
const JobService = require('../../../api/source/service/JobService.js')
const OperationService = require('../../../api/source/service/OperationService.js')
const STIGService = require('../../../api/source/service/STIGService.js')
const UserService = require('../../../api/source/service/UserService.js')
const configureMiddleware = require('../../../api/source/bootstrap/middlewares.js')

// These requests are written to a socket because HTTP clients rewrite the forms under test.
// The project's own middleware, API definition and controllers run. Only the services are replaced.
describe('request path check', function () {
  const servers = []
  const originals = []
  let called

  function stub (service, name, value) {
    originals.push([service, name, service[name]])
    service[name] = async () => { called.push(name); return value }
  }

  // Each app has its own OpenAPI middleware, which builds its routes on the first request
  async function startApp () {
    const app = express()
    configureMiddleware(app)
    app.use((req, res) => res.status(299).send('not handled by the API'))
    const server = app.listen(0, '127.0.0.1')
    servers.push(server)
    await new Promise(resolve => server.once('listening', resolve))
    return (method, target) => send(server.address().port, method, target)
  }

  function send (port, method, target) {
    return new Promise((resolve, reject) => {
      let data = ''
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.write(Buffer.from(`${method} ${target} HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n`, 'latin1'))
      })
      socket.on('data', chunk => { data += chunk })
      socket.on('error', reject)
      socket.on('close', () => resolve({ status: Number(data.slice(9, 12)), text: data }))
    })
  }

  before(function () {
    this.previousState = state.currentState
    state.setState('available')
    stub(UserService, 'getUsers', [])
    stub(UserService, 'queryUserGroups', [])
    stub(JobService, 'getJobs', [])
    stub(JobService, 'getJob', { jobId: '101' })
    stub(JobService, 'getAllTasks', [])
    stub(JobService, 'runImmediateJob', 'run')
    stub(JobService, 'deleteJob', true)
    stub(JobService, 'deleteRunById', true)
    stub(JobService, 'getOutputByRun', [])
    stub(STIGService, 'getRuleByRuleId', {})
    stub(OperationService, 'getConfiguration', {})
  })
  after(function () {
    for (const [service, name, original] of originals) service[name] = original
    for (const server of servers) server.close()
    state.setState(this.previousState)
  })
  beforeEach(function () { called = [] })

  const operations = [
    ['GET', '/users'],
    ['GET', '/user-groups'],
    ['GET', '/jobs'],
    ['GET', '/jobs/101'],
    ['GET', '/jobs/tasks'],
    ['GET', '/jobs/runs/1/output'],
    ['POST', '/jobs/101/runs'],
    ['DELETE', '/jobs/101'],
    ['DELETE', '/jobs/runs/1'],
    ['GET', '/stigs/rules/SV-1']
  ]
  const forms = {
    'an upper case mount': path => `/API${path}`,
    'a mixed case mount': path => `/aPi${path}`,
    'a full URL': path => `http://x/api${path}`,
    'a full URL with an upper case mount': path => `http://x/API${path}`,
    'a fragment': path => `/api${path}#`,
    'a fragment with an upper case mount': path => `/API${path}#/x`,
    'a fragment before the query': path => `/API${path}#?elevate=true`,
    'backslashes': path => `/api/${path.slice(1).replaceAll('/', '\\')}#`,
    'backslashes with an upper case mount': path => `/API/${path.slice(1).replaceAll('/', '\\')}#`,
    'a backslash after the mount': path => `/API\\${path.slice(1)}#`
  }

  describe('without a token', function () {
    let request
    before(async function () {
      request = await startApp()
      await request('GET', '/api/op/configuration')
    })
    for (const [form, spell] of Object.entries(forms)) {
      it(`runs no operation for ${form}`, async function () {
        for (const [method, path] of operations) {
          const target = spell(path)
          const { status } = await request(method, target)
          expect(status, `${method} ${target}`).to.be.oneOf([400, 401, 404, 405])
          expect(called, `${method} ${target}`).to.deep.equal([])
        }
      })
    }

    it('requires a token for the usual form', async function () {
      for (const [method, path] of operations) {
        const { status } = await request(method, `/api${path}`)
        expect(status, `${method} /api${path}`).to.equal(401)
      }
      expect(called).to.deep.equal([])
    })
  })

  describe('requests that must still be handled', function () {
    let request
    before(async function () { request = await startApp() })
    // An operation that needs no token, so a 200 shows the request reached its handler
    const accepted = ['/api/op/state', '/api/op/state/', '/api/OP/state', '/api/op/state?']
    for (const target of accepted) {
      it(`handles ${target}`, async function () {
        const { status } = await request('GET', target)
        expect(status).to.equal(200)
      })
    }

    // Browsers send these characters as they are in a query, so they must reach the validator
    it('does not refuse a backslash or a second question mark in the query', async function () {
      for (const query of ['name=a\\b', 'name=a?b', 'name=/API/x']) {
        const { status } = await request('GET', `/api/collections?${query}`)
        expect(status, query).to.equal(401)
      }
    })

    it('leaves other paths alone', async function () {
      for (const target of ['/', '/api-docs', '/client-v2/', '/apix']) {
        const { status } = await request('GET', target)
        expect(status, target).to.equal(299)
      }
    })
  })

  // The OpenAPI middleware builds its routes for the path the first request was mounted at
  for (const target of ['/API/op/state', 'http://x/API/op/state', '/API/op/state#']) {
    it(`handles later requests when the first is ${target}`, async function () {
      const request = await startApp()
      expect((await request('GET', target)).status).to.equal(404)
      expect((await request('GET', '/api/op/state')).status).to.equal(200)
    })
  }

  it('refuses another spelling of the mount while the API is not available', async function () {
    const request = await startApp()
    // The first request sets up the routes, so the next one could reach an operation
    await request('GET', '/api/op/state')
    state.setState('unavailable')
    try {
      expect((await request('GET', 'http://x/API/users')).status).to.be.oneOf([404, 503])
      expect(called).to.deep.equal([])
    }
    finally {
      state.setState('available')
    }
  })
})

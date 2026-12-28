import { expect } from 'chai'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { getPorts, spawnApiPromise, spawnMySQL } from './lib.js'
import MockOidc from '../../utils/mockOidc.js'
import addContext from 'mochawesome/addContext.js'

/**
 * The API must decide whether to accept a request body before it reads that body.
 *
 * To observe the order, the refused requests below send only part of the body they
 * declare and then stay open. An API that reads the body first has nothing to
 * answer yet, and the request times out here.
 */
describe('Request body handling', function () {
  const {apiPort, dbPort, oidcPort, apiOrigin, oidcOrigin} = getPorts(54140)
  const BOUNDARY = 'request-body-test'
  const MULTIPART = `multipart/form-data; boundary=${BOUNDARY}`
  const ANSWER_TIMEOUT = 3000
  let api, mysql, oidc, adminToken, userToken

  const filePart = `--${BOUNDARY}\r\nContent-Disposition: form-data; name="importFile"; filename="test.xml"\r\nContent-Type: text/xml\r\n\r\n<Benchmark`
  const fieldPart = `--${BOUNDARY}\r\nContent-Disposition: form-data; name="field"\r\n\r\nvalue`

  function requestWithUnfinishedBody ({path, type, body, token}) {
    return new Promise((resolve, reject) => {
      const headers = { 'Content-Type': type, 'Content-Length': 1024 * 1024 }
      if (token) headers.Authorization = `Bearer ${token}`
      const req = http.request(`${apiOrigin}${path}`, { method: 'POST', headers, agent: false })
      const timer = setTimeout(() => {
        req.destroy()
        reject(new Error(`no answer in ${ANSWER_TIMEOUT} ms, the API is waiting for the rest of the body`))
      }, ANSWER_TIMEOUT)
      req.on('response', res => {
        clearTimeout(timer)
        resolve(res.statusCode)
        res.resume()
        req.destroy()
      })
      req.on('error', err => {
        clearTimeout(timer)
        reject(err)
      })
      req.write(body)
    })
  }

  function upload ({url = '/api/stigs?elevate=true&clobber=true', token = adminToken, files = ['importFile'], fields = []}) {
    const xml = readFileSync(new URL('../../api/form-data-files/U_VPN_SRG_V1R1_Manual-xccdf.xml', import.meta.url))
    const form = new FormData()
    for (const name of fields) form.append(name, 'value')
    for (const name of files) form.append(name, new Blob([xml], {type: 'text/xml'}), 'U_VPN_SRG_V1R1_Manual-xccdf.xml')
    return fetch(`${apiOrigin}${url}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: form })
  }

  before(async function () {
    this.timeout(60000)
    oidc = new MockOidc({keyCount: 1, includeInsecureKid: false})
    await oidc.start({port: oidcPort})
    mysql = await spawnMySQL({tag: '8.4', port: dbPort})
    api = await spawnApiPromise({
      resolveOnType: 'started',
      resolveOnClose: false,
      env: {
        STIGMAN_API_PORT: apiPort,
        STIGMAN_DEPENDENCY_RETRIES: 2,
        STIGMAN_DB_PASSWORD: 'stigman',
        STIGMAN_DB_HOST: '127.0.0.1',
        STIGMAN_DB_PORT: dbPort,
        STIGMAN_OIDC_PROVIDER: oidcOrigin,
        STIGMAN_EXPERIMENTAL_APPDATA: 'true'
      }
    })
    // An EventEmitter throws on an 'error' event that has no listener, and the API logs records of that type
    api.logEvents.on('error', () => {})
    adminToken = oidc.getToken({username: 'admin', privileges: ['admin', 'create_collection']})
    userToken = oidc.getToken({username: 'user', privileges: ['create_collection']})
  })

  after(async function () {
    this.timeout(60000)
    if (api) await api.stop().catch(() => {})
    if (mysql) await mysql.stop().catch(() => {})
    if (oidc) await oidc.stop().catch(() => {})
    if (api) addContext(this, {title: 'api-log', value: api.logRecords})
  })

  describe('answers without waiting for the body', function () {
    this.timeout(10000)

    const cases = [
      { title: 'file, no token', status: 401, path: '/api/stigs?elevate=true', type: MULTIPART, body: filePart },
      { title: 'file, no token, operation that takes JSON', status: 401, path: '/api/collections', type: MULTIPART, body: filePart },
      { title: 'text field, no token', status: 401, path: '/api/stigs?elevate=true', type: MULTIPART, body: fieldPart },
      { title: 'JSON, no token', status: 401, path: '/api/collections', type: 'application/json', body: '{"name":' },
      { title: 'urlencoded, no token', status: 401, path: '/api/collections', type: 'application/x-www-form-urlencoded', body: 'name=' },
      { title: 'file, invalid token', status: 401, path: '/api/stigs', type: MULTIPART, body: filePart, token: () => 'not-a-token' },
      { title: 'file, user is not an admin', status: 403, path: '/api/stigs', type: MULTIPART, body: filePart, token: () => userToken },
      { title: 'file, user is not an admin and asks to elevate', status: 403, path: '/api/stigs?elevate=true', type: MULTIPART, body: filePart, token: () => userToken },
      { title: 'file, admin who does not elevate', status: 403, path: '/api/stigs', type: MULTIPART, body: filePart, token: () => adminToken },
      { title: 'file, admin, operation that takes JSON', status: 415, path: '/api/collections?elevate=true', type: MULTIPART, body: filePart, token: () => adminToken }
    ]
    for (const {title, status, token, ...request} of cases) {
      it(`${title}: ${status}`, async function () {
        expect(await requestWithUnfinishedBody({...request, token: token?.()})).to.equal(status)
      })
    }
  })

  // Express's own 404 handler discards the body before it answers, so timing shows nothing here.
  // These bodies are complete and malformed: a parser that read one would answer 400.
  describe('does not parse a body sent outside the API', function () {
    this.timeout(10000)
    for (const [title, type, body] of [
      ['file', MULTIPART, `${filePart.replace('importFile', 'other')}\r\n--${BOUNDARY}--\r\n`],
      ['JSON', 'application/json', '{"name":']
    ]) {
      it(`${title}: 404`, async function () {
        const res = await fetch(`${apiOrigin}/`, { method: 'POST', headers: { 'Content-Type': type }, body })
        expect(res.status).to.equal(404)
      })
    }
  })

  describe('accepts the bodies it should', function () {
    this.timeout(20000)

    it('imports a STIG for an admin who elevates', async function () {
      const res = await upload({})
      expect(res.status).to.equal(200)
      expect((await res.json()).benchmarkId).to.equal('VPN_SRG_TEST')
    })
    it('imports a STIG when the path is in another case with a trailing slash', async function () {
      const res = await upload({url: '/api/STIGS/?elevate=true&clobber=true'})
      expect(res.status).to.equal(200)
    })
    it('parses JSON for a signed-in user', async function () {
      const res = await fetch(`${apiOrigin}/api/collections`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'request-body-test' })
      })
      // The body lacks required properties; naming one shows the body was parsed and validated
      expect(res.status).to.equal(400)
      expect(JSON.stringify(await res.json())).to.include('/body')
    })
    for (const type of ['application/json; charset=utf-8', 'application/json;charset=UTF-8', 'Application/JSON; charset=utf-8; v=1']) {
      it(`accepts JSON sent as ${type}`, async function () {
        const user = await (await fetch(`${apiOrigin}/api/user`, { headers: { Authorization: `Bearer ${adminToken}` } })).json()
        const res = await fetch(`${apiOrigin}/api/collections`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': type },
          body: JSON.stringify({ name: `caf\u00e9 ${type}`, description: null, metadata: {}, grants: [{ userId: user.userId, roleId: 4 }] })
        })
        const body = await res.json()
        expect(res.status, JSON.stringify(body)).to.equal(201)
        expect(body.name).to.equal(`caf\u00e9 ${type}`)
      })
    }
    for (const type of ['text/plain', 'application/xml', 'application/gzip']) {
      it(`refuses ${type} for an operation that takes JSON`, async function () {
        const res = await fetch(`${apiOrigin}/api/collections`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${userToken}`, 'Content-Type': type },
          body: '{}'
        })
        expect(res.status).to.equal(415)
      })
    }
  })

  describe('limits a permitted upload to one file and no text fields', function () {
    this.timeout(10000)
    for (const [title, parts] of [
      ['two files', {files: ['importFile', 'importFile']}],
      ['a file in another field', {files: ['other']}],
      ['a text field', {fields: ['field']}]
    ]) {
      it(`${title}: 400`, async function () {
        const res = await upload(parts)
        expect(res.status).to.equal(400)
        expect((await res.json()).error).to.equal('Incorrect request.')
      })
    }
  })

  // Last, because each import replaces all data
  describe('imports app data', function () {
    this.timeout(60000)
    const jsonl = readFileSync(new URL('../../api/appdata/appdata.jsonl', import.meta.url))
    for (const [type, body] of [
      ['application/gzip', gzipSync(jsonl)],
      ['application/x-gzip', gzipSync(jsonl)],
      ['Application/GZIP; v=1', gzipSync(jsonl)],
      ['application/jsonl', jsonl],
      ['application/jsonl; charset=utf-8', jsonl]
    ]) {
      it(`sent as ${type}`, async function () {
        const res = await fetch(`${apiOrigin}/api/op/appdata?elevate=true`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': type },
          body
        })
        expect(res.status).to.equal(200)
        const progress = (await res.text()).trim().split('\n').map(line => JSON.parse(line))
        expect(progress.at(-1)).to.deep.equal({ status: 'success' })
        expect(progress.some(({ valueCount }) => valueCount > 0)).to.equal(true)
      })
    }
  })
})

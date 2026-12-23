import { expect } from 'chai'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const require = createRequire(import.meta.url)
const apiSourceDir = fileURLToPath(new URL('../../../api/source/', import.meta.url))
const fromApi = name => require(require.resolve(name, { paths: [apiSourceDir] }))
const express = fromApi('express')
const multer = fromApi('multer')
const eovErrors = require(path.join(
  path.dirname(require.resolve('express-openapi-validator', { paths: [apiSourceDir] })),
  'framework', 'types.js'
))
const logger = require('../../../api/source/utils/logger.js')
const SmError = require('../../../api/source/utils/error.js')
const configureErrorHandlers = require('../../../api/source/bootstrap/errorHandlers.js')
const { UNEXPECTED_ERROR_MESSAGE } = require('../../../api/source/utils/unexpectedError.js')

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

describe('error handler response bodies', () => {
  let server, baseUrl, logs
  const onLog = entry => logs.push(entry)

  before(async () => {
    const app = express()
    // Same order as bootstrap/middlewares.js: multer runs before the request logger
    app.use(multer({ storage: multer.memoryStorage(), limits: { fileSize: 16 } }).single('importFile'))
    app.use(logger.requestLogger)
    const routes = {
      plain: () => { throw new Error('connect ECONNREFUSED db.internal.example:3306') },
      dup: () => {
        const e = new Error("Duplicate entry 'secret-name' for key 'collection.index2'")
        e.code = 'ER_DUP_ENTRY'
        throw e
      },
      object500: () => { throw { status: 500, message: 'raw message', stack: 'raw stack' } },
      internal: () => { throw new SmError.InternalError(new Error('internal detail')) },
      client: () => { throw new SmError.ClientError('bad field') },
      notfound: () => { throw new SmError.NotFoundError('no such thing') },
      lock: () => { throw new SmError.LockContentionError() },
      validator: () => {
        throw new eovErrors.BadRequest({ path: '/body/name', message: 'must be string' })
      },
      upload: (req, res) => res.json({ ok: true })
    }
    for (const [name, handler] of Object.entries(routes)) {
      app.all(`/api/${name}`, (req, res, next) => { try { handler(req, res) } catch (e) { next(e) } })
    }
    app.get('/api/streamed', (req, res, next) => {
      res.setHeader('Content-Type', 'application/x-ndjson')
      res.write(JSON.stringify({ stage: 'one' }) + '\n')
      next(new Error('failed after headers were sent'))
    })
    configureErrorHandlers(app)
    await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve) })
    baseUrl = `http://127.0.0.1:${server.address().port}`
  })

  after(async () => {
    await new Promise(resolve => server.close(resolve))
  })

  beforeEach(() => {
    logs = []
    logger.loggerEvents.on('log', onLog)
  })

  afterEach(() => {
    logger.loggerEvents.off('log', onLog)
  })

  const errorLogs = () => logs.filter(l => l.type === 'error' && l.component === 'rest')

  for (const name of ['plain', 'dup', 'object500', 'internal']) {
    it(`returns a generic 500 body for "${name}" and logs the full error under the same requestId`, async () => {
      const res = await fetch(`${baseUrl}/api/${name}`)
      const body = await res.json()
      expect(res.status).to.equal(500)
      expect(body).to.have.all.keys('error', 'requestId')
      expect(body.error).to.equal(UNEXPECTED_ERROR_MESSAGE)
      expect(body.requestId).to.match(UUID)

      const [entry] = errorLogs()
      expect(entry, 'error log entry').to.exist
      expect(entry.data.request.requestId).to.equal(body.requestId)
      expect(entry.data.error.stack).to.be.a('string').and.not.be.empty
    })
  }

  it('keeps the raw message and code out of the body but in the log', async () => {
    const res = await fetch(`${baseUrl}/api/dup`)
    const text = await res.text()
    expect(text).to.not.include('secret-name')
    expect(text).to.not.include('ER_DUP_ENTRY')
    const [entry] = errorLogs()
    expect(entry.data.error.message).to.include('secret-name')
    expect(entry.data.error.code).to.equal('ER_DUP_ENTRY')
  })

  it('writes a generic body into a stream whose headers were already sent', async () => {
    const res = await fetch(`${baseUrl}/api/streamed`)
    const lines = (await res.text()).trim().split('\n').map(l => JSON.parse(l))
    expect(res.status).to.equal(200)
    const last = lines.at(-1)
    expect(last).to.have.all.keys('error', 'requestId')
    expect(last.error).to.equal(UNEXPECTED_ERROR_MESSAGE)
    expect(errorLogs()[0].data.request.requestId).to.equal(last.requestId)
  })

  it('returns SmError 4xx bodies unchanged and does not log them as errors', async () => {
    const res = await fetch(`${baseUrl}/api/client`)
    expect(res.status).to.equal(400)
    expect(await res.json()).to.eql({ error: 'Incorrect request.', detail: 'bad field' })
    const nf = await fetch(`${baseUrl}/api/notfound`)
    expect(nf.status).to.equal(404)
    expect(await nf.json()).to.eql({ error: 'Resource not found.', detail: 'no such thing' })
    expect(errorLogs()).to.have.length(0)
  })

  it('returns the 503 lock contention message and Retry-After header unchanged', async () => {
    const res = await fetch(`${baseUrl}/api/lock`)
    expect(res.status).to.equal(503)
    expect(res.headers.get('retry-after')).to.equal('1')
    const body = await res.json()
    expect(body.error).to.equal(new SmError.LockContentionError().message)
    expect(body).to.not.have.property('stack')
  })

  it('returns validator 4xx bodies unchanged', async () => {
    const res = await fetch(`${baseUrl}/api/validator`)
    expect(res.status).to.equal(400)
    const body = await res.json()
    expect(body.error).to.include('must be string')
    expect(body).to.not.have.property('stack')
  })

  describe('multer errors (no token needed: multer runs before auth)', () => {
    function form(field, size) {
      const fd = new FormData()
      fd.append(field, new Blob(['x'.repeat(size)]), 'f.ckl')
      return fd
    }

    it('accepts the expected field', async () => {
      const res = await fetch(`${baseUrl}/api/upload`, { method: 'POST', body: form('importFile', 4) })
      expect(res.status).to.equal(200)
    })

    it('returns 400 for an unexpected field name', async () => {
      const res = await fetch(`${baseUrl}/api/upload`, { method: 'POST', body: form('wrongName', 4) })
      const body = await res.json()
      expect(res.status).to.equal(400)
      // The detail is multer's message plus the field name; multer's wording varies by version
      expect(body).to.have.all.keys('error', 'detail')
      expect(body.error).to.equal('Incorrect request.')
      expect(body.detail).to.match(/: wrongName$/)
    })

    it('returns 400 for a file over the size limit', async () => {
      const res = await fetch(`${baseUrl}/api/upload`, { method: 'POST', body: form('importFile', 64) })
      const body = await res.json()
      expect(res.status).to.equal(400)
      expect(body.error).to.equal('Incorrect request.')
      expect(body.detail).to.include('File too large')
      expect(body).to.not.have.property('stack')
    })
  })
})

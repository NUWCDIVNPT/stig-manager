import { expect } from 'chai'
import { createRequire } from 'node:module'
import http from 'node:http'

const require = createRequire(import.meta.url)
const logger = require('../../../api/source/utils/logger.js')

// Sends one request through requestLogger, answered with the given status, and
// resolves when the logger has counted it. Log output is silenced meanwhile.
async function countRequest({ operationId, projection, status }) {
  const counted = new Promise(resolve => {
    const onLog = (entry) => {
      if (entry.type === 'response' || entry.type === 'transaction') {
        logger.loggerEvents.off('log', onLog)
        resolve()
      }
    }
    logger.loggerEvents.on('log', onLog)
  })
  const server = http.createServer((req, res) => {
    req.originalUrl = req.url
    req.query = { projection }
    req.openapi = { schema: { operationId } }
    res.req = req
    logger.requestLogger(req, res, () => {
      res.statusCode = status
      res.end()
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const stdoutWrite = process.stdout.write
  process.stdout.write = () => true
  try {
    const res = await fetch(`http://127.0.0.1:${server.address().port}/api/test`)
    await res.arrayBuffer()
    await counted
  }
  finally {
    process.stdout.write = stdoutWrite
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
  return logger.requestStats.operationIds[operationId]
}

describe('operation statistics', () => {
  const originalKeys = Object.getOwnPropertyNames(Object.prototype)
  const addedKeys = () => Object.getOwnPropertyNames(Object.prototype).filter(key => !originalKeys.includes(key))

  afterEach(() => {
    for (const key of addedKeys()) delete Object.prototype[key]
  })

  for (const status of [200, 400, 401]) {
    it(`a projection named __proto__ leaves Object.prototype unchanged, status ${status}`, async () => {
      await countRequest({ operationId: `proto${status}`, projection: ['__proto__', 'x'], status })
      expect(addedKeys()).to.eql([])
    })
  }

  for (const status of [400, 401, 403]) {
    it(`a request refused with ${status} is counted, but not its projections`, async () => {
      const stats = await countRequest({ operationId: `refused${status}`, projection: ['a', 'b'], status })
      expect(stats.totalRequests).to.equal(1)
      expect(Object.keys(stats.projections ?? {})).to.eql([])
    })
  }

  it('a single projection value is counted as one projection', async () => {
    const stats = await countRequest({ operationId: 'single', projection: 'webPreferences', status: 200 })
    expect(Object.keys(stats.projections)).to.eql(['webPreferences'])
  })

  it('the projections of an accepted request are counted', async () => {
    await countRequest({ operationId: 'accepted', projection: ['a', 'b'], status: 200 })
    const stats = await countRequest({ operationId: 'accepted', projection: ['a'], status: 200 })
    expect(stats.projections.a.totalRequests).to.equal(2)
    expect(stats.projections.b.totalRequests).to.equal(1)
  })
})

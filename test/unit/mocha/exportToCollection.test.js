import { expect } from 'chai'
import CollectionService from '../../../api/source/service/CollectionService.js'
import dbUtils from '../../../api/source/service/utils.js'
import logger from '../../../api/source/utils/logger.js'

describe('exportToCollection error reporting', () => {
  let savedPool
  let connection

  beforeEach(() => {
    savedPool = dbUtils.pool
    connection = {
      rolledBack: false,
      released: false,
      async query(sql) {
        if (sql === 'START TRANSACTION') {
          throw new Error('database went away')
        }
        return [[]]
      },
      async rollback() { this.rolledBack = true },
      release() { this.released = true },
    }
    dbUtils.pool = { getConnection: async () => connection }
  })

  afterEach(() => {
    dbUtils.pool = savedPool
  })

  it('reports a failure as a top-level error event, as clone does', async () => {
    const events = []
    const logs = []
    const onLog = entry => logs.push(entry)
    logger.loggerEvents.on('log', onLog)

    const result = await CollectionService.exportToCollection({
      srcCollectionId: 1,
      dstCollectionId: 2,
      assetStigArguments: [],
      userObject: { userId: 1 },
      progressCb: json => events.push(JSON.parse(JSON.stringify(json))),
      requestId: 'test-request-id',
    })
    logger.loggerEvents.off('log', onLog)

    const [event] = events.slice(-1)
    expect(result).to.equal(null)
    expect(connection.rolledBack).to.equal(true)
    expect(event).to.include({ stage: 'prepare', status: 'error', message: 'Unhandled error' })
    expect(event.requestId).to.equal('test-request-id')
    // The raw error stays out of the stream and goes to the log under the same requestId
    expect(event).to.not.have.any.keys('error', 'stack')
    expect(JSON.stringify(event)).to.not.include('database went away')
    const entry = logs.find(l => l.type === 'error' && l.data.requestId === 'test-request-id')
    expect(entry.data.context).to.equal('exportToCollection')
    expect(entry.data.error.stack).to.include('database went away')
  })
})

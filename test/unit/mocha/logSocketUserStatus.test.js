import { expect } from 'chai'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { mock } from 'node:test'
import crypto from 'node:crypto'
import EventEmitter from 'node:events'

const require = createRequire(import.meta.url)
const apiSourceDir = fileURLToPath(new URL('../../../api/source/', import.meta.url))
const requireFromApi = (id) => require(require.resolve(id, { paths: [apiSourceDir] }))
const auth = require('../../../api/source/utils/auth.js')
const config = require('../../../api/source/utils/config.js')
const logger = require('../../../api/source/utils/logger.js')
const logSocket = require('../../../api/source/utils/logSocket.js')
const UserService = require('../../../api/source/service/UserService.js')
const jwt = requireFromApi('jsonwebtoken')
// The ws module instance that logSocket.js uses
const ws = requireFromApi('ws')
const logSocketSpecPath = fileURLToPath(new URL('../../../api/source/specification/log-socket.yaml', import.meta.url))

const heartbeatMs = 30000
const dbErrorMessage = 'connect ECONNREFUSED 10.0.0.1:3306'
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })

function getToken({ username = 'log-admin', privileges = ['admin'], ...claims } = {}) {
  const payload = { realm_access: { roles: privileges }, ...claims }
  if (username !== null) payload.preferred_username = username
  return jwt.sign(payload, privateKey, { algorithm: 'RS256', expiresIn: '1h', keyid: 'unit-test' })
}

// Lets pending promise callbacks run. setImmediate is not mocked.
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve))
}

// Starts a session on a socket object that is not connected to anything
async function openLogSession() {
  const Server = ws.Server
  let wss
  ws.Server = class extends Server {
    constructor(options) {
      super(options)
      wss = this
    }
  }
  try {
    await logSocket.setupLogSocket(new EventEmitter(), logSocketSpecPath)
  }
  finally {
    ws.Server = Server
  }
  const socket = new EventEmitter()
  socket.sent = []
  socket.closed = []
  socket.send = (message) => socket.sent.push(JSON.parse(message))
  socket.ping = () => {}
  socket.close = (code, reason) => socket.closed.push({ code, reason })
  socket.terminated = 0
  socket.terminate = () => { socket.terminated++ }
  socket._socket = { remoteAddress: '127.0.0.1', remotePort: 0 }
  socket.receive = async (message) => {
    socket.emit('message', JSON.stringify(message))
    await settle()
  }
  socket.authorize = (token) => socket.receive({ type: 'authorize', data: { token } })
  socket.startStream = () => socket.receive({ type: 'command', data: { command: 'stream-start' } })
  // The state messages sent after the one that opens the session
  socket.states = () => socket.sent.filter(m => m.type === 'authorize').slice(1).map(m => m.data)
  // Writes a log record and returns true if the socket was sent it
  socket.streams = () => {
    const marker = crypto.randomUUID()
    logger.writeInfo('app', 'unit-test', { marker })
    return socket.sent.some(m => m.type === 'log' && m.data.data?.marker === marker)
  }
  wss.emit('connection', socket)
  return socket
}

describe('Log Stream user status', () => {
  const original = {}
  let socket
  let entries
  let lookups
  // What the user lookup does. Each test sets it.
  let lookup
  let stdoutWrite
  const onLog = (logObj) => entries.push(JSON.parse(JSON.stringify(logObj)))

  const nextHeartbeat = async () => {
    mock.timers.tick(heartbeatMs)
    await settle()
  }

  before(() => {
    original.getSigningKey = auth.getSigningKey
    original.getUserObject = UserService.getUserObject
    auth.getSigningKey = async () => publicKey
    UserService.getUserObject = async (username) => {
      lookups.push(username)
      return lookup(username)
    }
  })

  after(() => {
    auth.getSigningKey = original.getSigningKey
    UserService.getUserObject = original.getUserObject
  })

  beforeEach(async () => {
    entries = []
    lookups = []
    lookup = (username) => ({ userId: '1', username, status: 'available' })
    mock.timers.enable({ apis: ['setInterval', 'setTimeout'] })
    stdoutWrite = process.stdout.write
    process.stdout.write = () => true
    logger.loggerEvents.on('log', onLog)
    socket = await openLogSession()
  })

  afterEach(() => {
    socket.emit('close')
    logger.loggerEvents.off('log', onLog)
    process.stdout.write = stdoutWrite
    mock.timers.reset()
  })

  describe('when a token is presented', () => {
    it('authorizes an available admin', async () => {
      await socket.authorize(getToken())
      expect(socket.states()).to.deep.equal([{ state: 'authorized' }])
      expect(lookups).to.deep.equal(['log-admin'])
    })

    it('authorizes an admin who has no user record yet', async () => {
      lookup = () => undefined
      await socket.authorize(getToken())
      expect(socket.states()).to.deep.equal([{ state: 'authorized' }])
    })

    it('refuses an unavailable admin and closes the connection', async () => {
      lookup = (username) => ({ userId: '1', username, status: 'unavailable' })
      await socket.authorize(getToken())
      await socket.startStream()
      expect(socket.states()).to.deep.equal([
        { state: 'unauthorized', reason: 'Authorization failed: User status is "unavailable".' }
      ])
      expect(socket.closed[0].code).to.equal(4001)
      expect(socket.streams()).to.equal(false)
    })

    it('refuses a token without a username and closes the connection', async () => {
      await socket.authorize(getToken({ username: null }))
      expect(socket.states()).to.deep.equal([
        { state: 'unauthorized', reason: 'Authorization failed: No token claim mappable to username found' }
      ])
      expect(socket.closed[0].code).to.equal(4001)
      expect(lookups).to.deep.equal([])
    })

    it('refuses a token whose username is not a string, without looking up a user', async () => {
      for (const username of [1234, true, ['log-admin']]) {
        socket = await openLogSession()
        await socket.authorize(getToken({ username }))
        expect(socket.states()).to.deep.equal([
          { state: 'unauthorized', reason: 'Authorization failed: Token claim mapped to username is not a string' }
        ])
        expect(socket.closed[0].code).to.equal(4001)
      }
      expect(lookups).to.deep.equal([])
    })

    it('refuses the token if the user lookup fails, without sending the database error', async () => {
      lookup = () => { throw new Error(dbErrorMessage) }
      await socket.authorize(getToken())
      expect(socket.states()).to.deep.equal([
        { state: 'unauthorized', reason: 'Authorization failed: User status could not be checked.' }
      ])
      expect(socket.closed[0].code).to.equal(4001)
      expect(JSON.stringify(socket.sent)).to.not.include(dbErrorMessage)
      expect(JSON.stringify(entries.filter(e => e.type === 'authorize-failed'))).to.include(dbErrorMessage)
    })

    it('ends an open stream if its user presents a new token while unavailable', async () => {
      await socket.authorize(getToken())
      await socket.startStream()
      lookup = (username) => ({ userId: '1', username, status: 'unavailable' })
      await socket.authorize(getToken())
      expect(socket.states().at(-1).state).to.equal('unauthorized')
      expect(socket.streams()).to.equal(false)
    })

    it('sends nothing if the connection closes during the user lookup', async () => {
      let finishLookup
      lookup = () => new Promise(resolve => { finishLookup = resolve })
      await socket.authorize(getToken())
      socket.emit('close')
      const sentCount = socket.sent.length
      finishLookup({ userId: '1', username: 'log-admin', status: 'available' })
      await settle()
      expect(socket.sent).to.have.lengthOf(sentCount)
    })

    it('sends nothing if the connection closes during a user lookup that fails', async () => {
      let failLookup
      lookup = () => new Promise((resolve, reject) => { failLookup = reject })
      await socket.authorize(getToken())
      socket.emit('close')
      const sentCount = socket.sent.length
      failLookup(new Error(dbErrorMessage))
      await settle()
      expect(socket.sent).to.have.lengthOf(sentCount)
    })
  })

  describe('while a stream is open', () => {
    beforeEach(async () => {
      await socket.authorize(getToken())
      await socket.startStream()
      expect(socket.streams()).to.equal(true)
      lookups = []
    })

    it('keeps the stream of an available admin', async () => {
      await nextHeartbeat()
      await nextHeartbeat()
      expect(lookups).to.deep.equal(['log-admin', 'log-admin'])
      expect(socket.states()).to.deep.equal([{ state: 'authorized' }])
      expect(socket.closed).to.deep.equal([])
      expect(socket.streams()).to.equal(true)
    })

    it('ends the stream at the next heartbeat after the user becomes unavailable', async () => {
      lookup = (username) => ({ userId: '1', username, status: 'unavailable' })
      await nextHeartbeat()
      expect(socket.states().at(-1)).to.deep.equal(
        { state: 'unauthorized', reason: 'Authorization failed: User status is "unavailable".' }
      )
      expect(socket.closed[0].code).to.equal(4001)
      expect(socket.streams()).to.equal(false)
    })

    it('keeps the stream and logs a warning if the user lookup fails', async () => {
      lookup = () => { throw new Error(dbErrorMessage) }
      await nextHeartbeat()
      expect(socket.states()).to.deep.equal([{ state: 'authorized' }])
      expect(socket.streams()).to.equal(true)
      const warnings = entries.filter(e => e.component === 'logSocket' && e.type === 'user-check-failed')
      expect(warnings).to.have.lengthOf(1)
      expect(warnings[0].level).to.equal(2)
      expect(warnings[0].data.message).to.equal(dbErrorMessage)
    })

    it('ends the stream of an unavailable user at the first lookup that succeeds', async () => {
      lookup = () => { throw new Error(dbErrorMessage) }
      await nextHeartbeat()
      lookup = (username) => ({ userId: '1', username, status: 'unavailable' })
      await nextHeartbeat()
      expect(socket.states().at(-1).state).to.equal('unauthorized')
      expect(socket.streams()).to.equal(false)
    })

    it('ignores a lookup that finishes after another user is authorized', async () => {
      let finishLookup
      lookup = () => new Promise(resolve => { finishLookup = resolve })
      await nextHeartbeat()
      lookup = (username) => ({ userId: '2', username, status: 'available' })
      await socket.authorize(getToken({ username: 'other-admin' }))
      finishLookup({ userId: '1', username: 'log-admin', status: 'unavailable' })
      await settle()
      expect(socket.states().at(-1).state).to.equal('authorized')
      expect(socket.streams()).to.equal(true)
    })
  })

  it('only logs when the check of a token fails after the session has ended', async () => {
    const getSigningKey = auth.getSigningKey
    let failLookup
    auth.getSigningKey = () => new Promise((resolve, reject) => { failLookup = reject })
    try {
      await socket.authorize(getToken())
      socket.emit('close')
      const sentCount = socket.sent.length
      failLookup(new Error('no key'))
      await settle()
      mock.timers.tick(10000)
      expect(socket.sent).to.have.lengthOf(sentCount)
      expect(entries.filter(e => e.type === 'session-stop')).to.have.lengthOf(1)
      expect(entries.filter(e => e.type === 'authorize-failed')).to.have.lengthOf(1)
    }
    finally {
      auth.getSigningKey = getSigningKey
    }
  })

  it('logs the first pong after each ping', async () => {
    const pongs = () => entries.filter(e => e.type === 'pong-received').length
    await socket.authorize(getToken())
    socket.emit('pong')
    expect(pongs()).to.equal(0)
    await nextHeartbeat()
    socket.emit('pong')
    socket.emit('pong')
    expect(pongs()).to.equal(1)
    await nextHeartbeat()
    socket.emit('pong')
    expect(pongs()).to.equal(2)
  })

  describe('when no token is presented', () => {
    it('ends the session after 5 seconds, without looking up a user', async () => {
      mock.timers.tick(4999)
      expect(socket.closed).to.deep.equal([])
      mock.timers.tick(1)
      await settle()
      expect(socket.closed).to.have.lengthOf(1)
      expect(lookups).to.deep.equal([])
    })

    it('ignores messages after the session ends, and drops the connection if there are too many', async () => {
      mock.timers.tick(5000)
      const sentCount = socket.sent.length
      for (let i = 0; i < 5; i++) await socket.authorize(getToken())
      expect(socket.terminated).to.equal(0)
      for (let i = 0; i < 5; i++) await socket.authorize(getToken())
      expect(socket.terminated).to.equal(1)
      expect(socket.sent).to.have.lengthOf(sentCount)
      expect(lookups).to.deep.equal([])
    })
  })
})

describe('auth.getUsername', () => {
  const claims = config.oauth.claims
  const saved = { username: claims.username, servicename: claims.servicename }

  before(() => {
    claims.username = 'custom_username'
    claims.servicename = 'custom_service'
  })
  after(() => Object.assign(claims, saved))

  it('uses the first claim that has a value, in order of precedence', () => {
    const payload = {
      custom_username: 'a', preferred_username: 'b', custom_service: 'c', azp: 'd', client_id: 'e', clientId: 'f'
    }
    for (const claim of Object.keys(payload)) {
      expect(auth.getUsername(payload)).to.equal(payload[claim])
      payload[claim] = ''
    }
    expect(() => auth.getUsername(payload)).to.throw().with.property('status', 401)
  })
})

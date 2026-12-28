import { expect } from 'chai'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import http from 'node:http'
import crypto from 'node:crypto'

const require = createRequire(import.meta.url)
const apiSourceDir = fileURLToPath(new URL('../../../api/source/', import.meta.url))
const auth = require('../../../api/source/utils/auth.js')
const logger = require('../../../api/source/utils/logger.js')
const logSocket = require('../../../api/source/utils/logSocket.js')
const UserService = require('../../../api/source/service/UserService.js')
const jwt = require(require.resolve('jsonwebtoken', { paths: [apiSourceDir] }))
const WebSocket = require(require.resolve('ws', { paths: [apiSourceDir] }))
const logSocketSpecPath = fileURLToPath(new URL('../../../api/source/specification/log-socket.yaml', import.meta.url))

const maxMessageBytes = 64 * 1024
const maxUnauthorizedMessages = 5
const maxUnauthorizedConnections = 100

// These tests use a real server and real connections
describe('Log Stream message limits', () => {
  let server
  let clients
  let entries
  let uncaught
  let mochaListeners
  let stdoutWrite
  const onLog = (logObj) => entries.push(JSON.parse(JSON.stringify(logObj)))
  const onUncaught = (error) => uncaught.push(error.message)

  async function openClient() {
    const client = new WebSocket(`ws://127.0.0.1:${server.address().port}/socket/log-socket`)
    clients.push(client)
    client.received = []
    client.on('error', () => {})
    client.on('message', (data) => client.received.push(JSON.parse(data)))
    // The server sends its request for a token when the session has started
    await once(client, 'message')
    return client
  }

  // Resolves with the HTTP status of a connection that is refused, or 'open'
  function connectionStatus() {
    const client = new WebSocket(`ws://127.0.0.1:${server.address().port}/socket/log-socket`)
    clients.push(client)
    return new Promise(resolve => {
      client.on('open', () => resolve('open'))
      client.on('error', (error) => resolve(Number(error.message.match(/^Unexpected server response: (\d+)$/)?.[1])))
    })
  }

  const openClients = (count) => Promise.all(Array.from({ length: count }, openClient))

  // Resolves with the close code, or 'open' if the connection is still open after the timeout
  function closeCode(client, timeoutMs = 1000) {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve('open'), timeoutMs)
      client.once('close', (code) => {
        clearTimeout(timer)
        resolve(code)
      })
    })
  }

  async function nextMessage(client) {
    const [data] = await once(client, 'message', { signal: AbortSignal.timeout(1000) })
    return JSON.parse(data)
  }

  // The server can notice a closed connection after the client does
  async function sessionsStopped() {
    const count = (type) => entries.filter(e => e.type === type).length
    const deadline = Date.now() + 1500
    while (count('session-stop') < count('session-start')) {
      if (Date.now() > deadline) throw new Error('A session did not end after its connection closed')
      await new Promise(resolve => setImmediate(resolve))
    }
  }

  // The header of an unfinished, masked text message that announces its size but has no content
  function messageHeader(size) {
    const header = Buffer.alloc(14)
    header[0] = 0x81
    header[1] = 0xff
    header.writeBigUInt64BE(BigInt(size), 2)
    return header
  }

  // A valid message that is nested too deeply to be copied
  function nestedMessage(token) {
    const depth = 16000
    return `{"type":"authorize","data":{"token":"${token}"},"x":${'['.repeat(depth)}{"0":1}${']'.repeat(depth)}}`
  }

  beforeEach(async () => {
    clients = []
    entries = []
    uncaught = []
    // Collect uncaught errors here, because Mocha would report them against whichever test is running
    mochaListeners = process.listeners('uncaughtException')
    process.removeAllListeners('uncaughtException')
    process.on('uncaughtException', onUncaught)
    stdoutWrite = process.stdout.write
    process.stdout.write = () => true
    logger.loggerEvents.on('log', onLog)
    server = http.createServer()
    await logSocket.setupLogSocket(server, logSocketSpecPath)
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
  })

  afterEach(async () => {
    const closed = clients.filter(c => c.readyState !== WebSocket.CLOSED).map(c => once(c, 'close'))
    clients.forEach(c => c.terminate())
    await Promise.all(closed)
    await sessionsStopped()
    await new Promise(resolve => server.close(resolve))
    logger.loggerEvents.off('log', onLog)
    process.stdout.write = stdoutWrite
    process.off('uncaughtException', onUncaught)
    mochaListeners.forEach(listener => process.on('uncaughtException', listener))
  })

  it('reads a message of 64 KiB', async () => {
    const client = await openClient()
    client.send('a'.repeat(maxMessageBytes))
    expect(await nextMessage(client)).to.deep.equal({ type: 'error', data: 'Invalid JSON message' })
    expect(client.readyState).to.equal(WebSocket.OPEN)
  })

  it('closes the connection when a message is announced as over 64 KiB, before its content arrives', async () => {
    const client = await openClient()
    client._socket.write(messageHeader(maxMessageBytes + 1))
    expect(await closeCode(client)).to.equal(1009)
  })

  it('closes the connection when the fragments of a message add up to over 64 KiB', async () => {
    const client = await openClient()
    client.send('a'.repeat(maxMessageBytes), { fin: false })
    client.send('a', { fin: false })
    expect(await closeCode(client)).to.equal(1009)
  })

  it('logs a warning for the session when a message is over the limit', async () => {
    const client = await openClient()
    client._socket.write(messageHeader(maxMessageBytes + 1))
    await closeCode(client)
    const { sessionId } = entries.find(e => e.type === 'session-start').data
    const warnings = entries.filter(e => e.type === 'socket-error')
    expect(warnings).to.have.lengthOf(1)
    expect(warnings[0]).to.include({ level: 2, component: 'logSocket' })
    expect(warnings[0].data).to.deep.equal({ sessionId, message: 'Max payload size exceeded' })
  })

  it('handles the error of a malformed frame and ends the session', async () => {
    const client = await openClient()
    client._socket.write(Buffer.from([0xf1, 0x80, 0, 0, 0, 0]))
    expect(await closeCode(client)).to.equal(1002)
    await sessionsStopped()
    expect(uncaught).to.deep.equal([])
  })

  it('keeps the connections of other clients', async () => {
    const other = await openClient()
    const client = await openClient()
    client._socket.write(messageHeader(maxMessageBytes + 1))
    expect(await closeCode(client)).to.equal(1009)
    other.send('not JSON')
    expect(await nextMessage(other)).to.deep.equal({ type: 'error', data: 'Invalid JSON message' })
  })

  describe('before a token is accepted', () => {
    it('answers an invalid message with a short error, however many faults it has', async () => {
      const client = await openClient()
      const component = Array(32000).fill(1)
      client.send(JSON.stringify({ type: 'command', data: { command: 'stream-start', filter: { component } } }))
      const reply = await nextMessage(client)
      expect(reply.type).to.equal('error')
      expect(reply.data).to.match(/^Message validation failed: /)
      expect(reply.data.length).to.be.below(1000)
    })

    it('does not repeat a long message type in its error', async () => {
      const client = await openClient()
      client.send(JSON.stringify({ type: 'a'.repeat(60000) }))
      const reply = await nextMessage(client)
      expect(reply.type).to.equal('error')
      expect(reply.data.length).to.be.below(1000)
    })

    it('answers a limited number of messages, then drops the connection', async () => {
      const client = await openClient()
      const closed = closeCode(client)
      for (let i = 0; i < 1000; i++) client.send('1')
      expect(await closed).to.equal(1006)
      await sessionsStopped()
      const replies = entries.filter(e => e.type === 'message-send' && e.data.type === 'error')
      expect(replies).to.have.lengthOf(maxUnauthorizedMessages)
      expect(entries.filter(e => e.type === 'message-limit')).to.have.lengthOf(1)
    })

    it('counts commands, which get no answer', async () => {
      const client = await openClient()
      const closed = closeCode(client)
      const command = JSON.stringify({ type: 'command', data: { command: 'stream-stop' } })
      for (let i = 0; i <= maxUnauthorizedMessages; i++) client.send(command)
      expect(await closed).to.equal(1006)
    })

    it('drops the connection when a client sends many pongs, and logs none of them', async () => {
      const client = await openClient()
      const closed = closeCode(client)
      for (let i = 0; i < 1000; i++) client.pong()
      expect(await closed).to.equal(1006)
      await sessionsStopped()
      expect(entries.filter(e => e.type === 'pong-received')).to.deep.equal([])
      expect(entries.filter(e => e.type === 'message-limit')).to.have.lengthOf(1)
    })

    it('drops the connection when a client sends many pings', async () => {
      const client = await openClient()
      const closed = closeCode(client)
      // One at a time, because the ws library drops a client with many pings to answer
      for (let i = 0; i < maxUnauthorizedMessages; i++) {
        client.ping()
        await once(client, 'pong')
      }
      client.ping()
      expect(await closed).to.equal(1006)
      expect(entries.filter(e => e.type === 'message-limit')).to.have.lengthOf(1)
    })

    it('ends the session when the client leaves after sending a deeply nested message', async () => {
      const client = await openClient()
      client.send(nestedMessage('a'))
      expect((await nextMessage(client)).data.state).to.equal('unauthorized')
      client.terminate()
      await sessionsStopped()
      expect(uncaught).to.deep.equal([])
    })

    it('does not log the content of a large token', async () => {
      const client = await openClient()
      const claims = Buffer.from(JSON.stringify({ claim: 'a'.repeat(40000) })).toString('base64url')
      client.send(JSON.stringify({ type: 'authorize', data: { token: `e30.${claims}.c2ln` } }))
      await nextMessage(client)
      expect(entries.filter(e => e.type === 'message-receive')).to.have.lengthOf(1)
      expect(entries.filter(e => JSON.stringify(e).length > 1000)).to.deep.equal([])
    })

    for (const [name, kid] of [['a long text', 'a'.repeat(40000)], ['not a text', { a: 'a'.repeat(40000) }]]) {
      it(`refuses a token when its key ID is ${name}, without logging it or looking it up`, async () => {
        const getSigningKey = auth.getSigningKey
        let lookups = 0
        auth.getSigningKey = async ({ header }) => {
          lookups++
          throw new Error(`Signing key unknown for kid: ${JSON.stringify(header.kid)}`)
        }
        try {
          const client = await openClient()
          const encode = (part) => Buffer.from(JSON.stringify(part)).toString('base64url')
          const token = `${encode({ alg: 'RS256', typ: 'JWT', kid })}.${encode({ sub: 'a' })}.c2ln`
          client.send(JSON.stringify({ type: 'authorize', data: { token } }))
          const reply = await nextMessage(client)
          expect(reply.data.state).to.equal('unauthorized')
          expect(JSON.stringify(reply).length).to.be.below(1000)
          expect(entries.filter(e => JSON.stringify(e).length > 1000)).to.deep.equal([])
          expect(lookups).to.equal(0)
        }
        finally {
          auth.getSigningKey = getSigningKey
        }
      })
    }

    it('closes the connection when a message has too many fragments', async () => {
      const client = await openClient()
      for (let i = 0; i < 100; i++) client.send('a', { fin: false })
      expect(await closeCode(client)).to.equal(1008)
    })

    it('closes the connection when a message arrives in too many pieces', async () => {
      const client = await openClient()
      const closed = closeCode(client, 5000)
      client._socket.setNoDelay(true)
      client._socket.write(messageHeader(maxMessageBytes))
      for (let i = 0; i < 5000 && client.readyState === WebSocket.OPEN; i++) {
        await new Promise(resolve => client._socket.write('a', resolve))
        await new Promise(resolve => setImmediate(resolve))
      }
      expect(await closed).to.equal(1008)
    })

    it('refuses a connection when too many others have no token, until one of them closes', async () => {
      const [first] = await openClients(maxUnauthorizedConnections)
      expect(await connectionStatus()).to.equal(503)
      expect(entries.filter(e => e.type === 'connection-refused')).to.have.lengthOf(1)
      first.terminate()
      while (!entries.some(e => e.type === 'session-stop')) await new Promise(resolve => setImmediate(resolve))
      expect(await connectionStatus()).to.equal('open')
    })
  })

  describe('after a token is accepted', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
    const original = {}
    const getToken = (expiresIn = '1h') => jwt.sign(
      { preferred_username: 'log-admin', realm_access: { roles: ['admin'] } },
      privateKey, { algorithm: 'RS256', expiresIn, keyid: 'unit-test' }
    )
    async function authorize(client, token = getToken()) {
      client.send(JSON.stringify({ type: 'authorize', data: { token } }))
      return (await nextMessage(client)).data.state
    }

    before(() => {
      original.getSigningKey = auth.getSigningKey
      original.getUserObject = UserService.getUserObject
      auth.getSigningKey = async () => publicKey
      UserService.getUserObject = async (username) => ({ userId: '1', username, status: 'available' })
    })

    after(() => {
      auth.getSigningKey = original.getSigningKey
      UserService.getUserObject = original.getUserObject
    })

    it('does not limit the number of messages', async () => {
      const client = await openClient()
      expect(await authorize(client)).to.equal('authorized')
      for (let i = 0; i < 3 * maxUnauthorizedMessages; i++) expect(await authorize(client)).to.equal('authorized')
      expect(client.readyState).to.equal(WebSocket.OPEN)
    })

    it('drops the connection and ends the session when a message cannot be handled', async () => {
      const client = await openClient()
      expect(await authorize(client)).to.equal('authorized')
      client.send(nestedMessage(getToken()))
      expect(await closeCode(client)).to.equal(1006)
      await sessionsStopped()
      expect(uncaught).to.deep.equal([])
      expect(entries.filter(e => e.type === 'socket-error')).to.have.lengthOf(1)
    })

    it('does not log pongs that do not answer a ping', async () => {
      const client = await openClient()
      expect(await authorize(client)).to.equal('authorized')
      for (let i = 0; i < 1000; i++) client.pong()
      expect(await authorize(client)).to.equal('authorized')
      expect(entries.filter(e => e.type === 'pong-received')).to.deep.equal([])
    })

    it('drops a refused client that does not close its side of the connection', async () => {
      const getUserObject = UserService.getUserObject
      UserService.getUserObject = async (username) => ({ userId: '1', username, status: 'unavailable' })
      try {
        const client = await openClient()
        const connections = () => new Promise(resolve => server.getConnections((error, count) => resolve(count)))
        client.send(JSON.stringify({ type: 'authorize', data: { token: getToken() } }))
        client._socket.pause()
        await sessionsStopped()
        expect(await connections()).to.equal(1)
        await new Promise(resolve => setTimeout(resolve, 2500))
        expect(await connections()).to.equal(0)
        client._socket.resume()
      }
      finally {
        UserService.getUserObject = getUserObject
      }
    }).timeout(6000)

    it('counts a client that has left until the check of its token has finished', async () => {
      const getSigningKey = auth.getSigningKey
      let finishLookup
      auth.getSigningKey = () => new Promise(resolve => { finishLookup = () => resolve(publicKey) })
      try {
        const [client, ...others] = await openClients(maxUnauthorizedConnections)
        client.send(JSON.stringify({ type: 'authorize', data: { token: getToken() } }))
        while (!finishLookup) await new Promise(resolve => setImmediate(resolve))
        client.terminate()
        while (!entries.some(e => e.type === 'session-stop')) await new Promise(resolve => setImmediate(resolve))
        expect(await connectionStatus()).to.equal(503)
        finishLookup()
        await new Promise(resolve => setTimeout(resolve, 20))
        expect(await connectionStatus()).to.equal('open')
        expect(others).to.have.lengthOf(maxUnauthorizedConnections - 1)
      }
      finally {
        auth.getSigningKey = getSigningKey
      }
    })

    it('does not count the connection as one without a token', async () => {
      const [first, second] = await openClients(maxUnauthorizedConnections)
      expect(await authorize(first)).to.equal('authorized')
      expect(await connectionStatus()).to.equal('open')
      expect(await connectionStatus()).to.equal(503)
      expect(await authorize(second)).to.equal('authorized')
      expect(await connectionStatus()).to.equal('open')
    })

    it('starts the count again, so that a client can renew its token many times', async () => {
      const client = await openClient()
      for (let i = 0; i < 2 * maxUnauthorizedMessages; i++) {
        expect(await authorize(client, getToken(-10))).to.equal('unauthorized')
        expect(await authorize(client)).to.equal('authorized')
      }
      expect(client.readyState).to.equal(WebSocket.OPEN)
    })

    it('limits the messages again if a later token is refused', async () => {
      const client = await openClient()
      expect(await authorize(client)).to.equal('authorized')
      expect(await authorize(client, getToken(-10))).to.equal('unauthorized')
      const closed = closeCode(client)
      for (let i = 0; i <= maxUnauthorizedMessages; i++) client.send('1')
      expect(await closed).to.equal(1006)
    })
  })
})

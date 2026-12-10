import { expect } from 'chai'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import EventEmitter from 'node:events'

const require = createRequire(import.meta.url)
const configPath = require.resolve('../../../api/source/utils/config.js')
const logger = require('../../../api/source/utils/logger.js')
const logSocket = require('../../../api/source/utils/logSocket.js')
// The ws module instance that logSocket.js uses
const ws = require(require.resolve('ws', { paths: [fileURLToPath(new URL('../../../api/source/', import.meta.url))] }))
const logSocketSpecPath = fileURLToPath(new URL('../../../api/source/specification/log-socket.yaml', import.meta.url))

const secretVars = ['STIGMAN_DB_PASSWORD', 'STIGMAN_API_TLS_KEY_PASSPHRASE']
const managedVars = [...secretVars, 'STIGMAN_API_TLS_KEY_FILE', 'STIGMAN_API_TLS_CERT_FILE', 'STIGMAN_API_PORT']

// Runs fn with the managed variables set only as given in env, then restores them
function withEnv(env, fn) {
  const saved = {}
  for (const key of managedVars) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
  Object.assign(process.env, env)
  try {
    return fn()
  }
  finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) { delete process.env[key] }
      else { process.env[key] = value }
    }
  }
}

function loadConfig(env) {
  return withEnv(env, () => {
    const cached = require.cache[configPath]
    delete require.cache[configPath]
    try {
      return require(configPath)
    }
    finally {
      if (cached) { require.cache[configPath] = cached }
      else { delete require.cache[configPath] }
    }
  })
}

// Runs fn with STDOUT silenced and returns the log entries written while it ran
async function captureLog(fn) {
  const entries = []
  const onLog = (logObj) => entries.push(JSON.parse(JSON.stringify(logObj)))
  const stdoutWrite = process.stdout.write
  process.stdout.write = () => true
  logger.loggerEvents.on('log', onLog)
  try {
    await fn()
    await new Promise(resolve => setImmediate(resolve))
  }
  finally {
    logger.loggerEvents.off('log', onLog)
    process.stdout.write = stdoutWrite
  }
  return entries
}

// Starts a Log Stream session on a socket object that is not connected to anything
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
  socket.send = (message) => socket.sent.push(message)
  socket.ping = () => {}
  socket.close = () => {}
  socket._socket = { remoteAddress: '127.0.0.1', remotePort: 0 }
  wss.emit('connection', socket)
  return socket
}

describe('config serialization masks secrets', () => {
  it('reports a set TLS key passphrase as true', () => {
    const config = loadConfig({ STIGMAN_API_TLS_KEY_PASSPHRASE: 'tls-passphrase-value' })
    const serialized = JSON.stringify(config)
    expect(serialized).to.not.include('tls-passphrase-value')
    expect(JSON.parse(serialized).http.tls.key_passphrase).to.equal(true)
  })

  it('reports an unset TLS key passphrase as false', () => {
    const config = loadConfig({})
    expect(JSON.parse(JSON.stringify(config)).http.tls.key_passphrase).to.equal(false)
  })

  it('keeps the other TLS properties', () => {
    const config = loadConfig({
      STIGMAN_API_TLS_KEY_PASSPHRASE: 'tls-passphrase-value',
      STIGMAN_API_TLS_KEY_FILE: '/tls/key.pem',
      STIGMAN_API_TLS_CERT_FILE: '/tls/cert.pem'
    })
    expect(JSON.parse(JSON.stringify(config)).http.tls).to.deep.equal({
      key_file: '/tls/key.pem',
      cert_file: '/tls/cert.pem',
      key_passphrase: true
    })
  })

  it('leaves the TLS key passphrase readable from the config object', () => {
    const config = loadConfig({ STIGMAN_API_TLS_KEY_PASSPHRASE: 'tls-passphrase-value' })
    expect(config.http.tls.key_passphrase).to.equal('tls-passphrase-value')
  })

  it('reports a set database password as true', () => {
    const config = loadConfig({ STIGMAN_DB_PASSWORD: 'db-password-value' })
    const serialized = JSON.stringify(config)
    expect(serialized).to.not.include('db-password-value')
    expect(JSON.parse(serialized).database.password).to.equal(true)
    expect(config.database.password).to.equal('db-password-value')
  })

  it('reports an unset database password as false', () => {
    const config = loadConfig({})
    expect(JSON.parse(JSON.stringify(config)).database.password).to.equal(false)
  })
})

describe('logger.serializeEnvironment masks secrets', () => {
  it('lists the secret variables as masked', () => {
    expect(logger.maskedEnvVars).to.have.members(secretVars)
  })

  it('masks every secret variable that is set', () => {
    const env = withEnv({
      STIGMAN_DB_PASSWORD: 'db-password-value',
      STIGMAN_API_TLS_KEY_PASSPHRASE: 'tls-passphrase-value'
    }, () => logger.serializeEnvironment())
    expect(env.STIGMAN_DB_PASSWORD).to.equal('*')
    expect(env.STIGMAN_API_TLS_KEY_PASSPHRASE).to.equal('*')
    expect(JSON.stringify(env)).to.not.include('db-password-value')
    expect(JSON.stringify(env)).to.not.include('tls-passphrase-value')
  })

  it('omits secret variables that are not set', () => {
    const env = withEnv({}, () => logger.serializeEnvironment())
    expect(env).to.not.have.any.keys(...secretVars)
  })

  it('passes other STIGMAN_ variables through', () => {
    const env = withEnv({ STIGMAN_API_PORT: '54321' }, () => logger.serializeEnvironment())
    expect(env.STIGMAN_API_PORT).to.equal('54321')
  })
})

describe('logger.sanitizeHeaders masks credential headers', () => {
  const serialize = (headers) => JSON.parse(JSON.stringify({ ...headers, toJSON: logger.sanitizeHeaders }))

  it('reports cookie and proxy-authorization as true when sent', () => {
    const headers = serialize({
      host: 'localhost',
      cookie: 'session=cookie-value',
      'proxy-authorization': 'Basic proxy-credential-value'
    })
    expect(headers.cookie).to.equal(true)
    expect(headers['proxy-authorization']).to.equal(true)
    expect(JSON.stringify(headers)).to.not.include('cookie-value')
    expect(JSON.stringify(headers)).to.not.include('proxy-credential-value')
  })

  it('adds no cookie or proxy-authorization entry when those headers were not sent', () => {
    const headers = serialize({ host: 'localhost' })
    expect(headers).to.deep.equal({ host: 'localhost', authorization: false })
  })

  it('reports authorization as true or false', () => {
    const sent = serialize({ authorization: 'Bearer bearer-token-value' })
    expect(sent.authorization).to.equal(true)
    expect(JSON.stringify(sent)).to.not.include('bearer-token-value')
    expect(serialize({}).authorization).to.equal(false)
  })

  it('passes other headers through', () => {
    const headers = serialize({ host: 'localhost', 'user-agent': 'unit-test', cookie: 'session=cookie-value' })
    expect(headers.host).to.equal('localhost')
    expect(headers['user-agent']).to.equal('unit-test')
  })

  it('leaves the headers object unchanged', () => {
    const headers = { cookie: 'session=cookie-value', 'proxy-authorization': 'Basic proxy-credential-value' }
    JSON.stringify({ ...headers, toJSON: logger.sanitizeHeaders })
    expect(headers).to.deep.equal({ cookie: 'session=cookie-value', 'proxy-authorization': 'Basic proxy-credential-value' })
  })
})

describe('Log Stream authorize message logging masks the token', () => {
  let socket

  before(async () => {
    await captureLog(async () => { socket = await openLogSession() })
  })

  after(async () => {
    // Ends the session, which clears its timers
    await captureLog(() => socket.emit('close'))
  })

  async function authorize(token) {
    socket.sent.length = 0
    const entries = await captureLog(() => socket.emit('message', JSON.stringify({ type: 'authorize', data: { token } })))
    return { entries, received: entries.find(e => e.component === 'logSocket' && e.type === 'message-receive') }
  }

  it('logs a token that does not decode as true', async () => {
    const { entries, received } = await authorize('opaque-token-value')
    expect(received.data.data.token).to.equal(true)
    expect(JSON.stringify(entries)).to.not.include('opaque-token-value')
    expect(socket.sent.join('\n')).to.not.include('opaque-token-value')
  })

  it('logs the claims of a token that decodes', async () => {
    // The header is not JSON, so authorization fails before a signing key is looked up
    const claims = { sub: 'unit-test', preferred_username: 'unit-test-user' }
    const token = `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.token-signature-value`
    const { entries, received } = await authorize(token)
    expect(received.data.data.token).to.deep.equal(claims)
    expect(JSON.stringify(entries)).to.not.include('token-signature-value')
    expect(socket.sent.join('\n')).to.not.include('token-signature-value')
  })
})

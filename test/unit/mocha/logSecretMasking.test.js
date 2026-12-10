import { expect } from 'chai'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import EventEmitter from 'node:events'
import path from 'node:path'
import fs from 'node:fs'
import os from 'node:os'

const require = createRequire(import.meta.url)
const apiSourceDir = fileURLToPath(new URL('../../../api/source/', import.meta.url))
const configPath = require.resolve('../../../api/source/utils/config.js')
const logger = require('../../../api/source/utils/logger.js')
const logSocket = require('../../../api/source/utils/logSocket.js')
// The ws module instance that logSocket.js uses
const ws = require(require.resolve('ws', { paths: [apiSourceDir] }))
const logSocketSpecPath = fileURLToPath(new URL('../../../api/source/specification/log-socket.yaml', import.meta.url))

const secretVars = ['STIGMAN_DB_PASSWORD', 'STIGMAN_API_TLS_KEY_PASSPHRASE']
const managedVars = [
  ...secretVars,
  'STIGMAN_API_TLS_KEY_FILE',
  'STIGMAN_API_TLS_CERT_FILE',
  'STIGMAN_API_PORT',
  'STIGMAN_DB_TLS_CA_FILE',
  'STIGMAN_DB_TLS_CERT_FILE',
  'STIGMAN_DB_TLS_KEY_FILE',
  'STIGMAN_LOG_LEVEL',
  'STIGMAN_LOG_MODE'
]

// Sets the managed variables only as given in env. Returns a function that restores them.
function setEnv(env) {
  const saved = {}
  for (const key of managedVars) {
    saved[key] = process.env[key]
    delete process.env[key]
  }
  Object.assign(process.env, env)
  return () => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) { delete process.env[key] }
      else { process.env[key] = value }
    }
  }
}

// Runs fn with the managed variables set only as given in env, then restores them
function withEnv(env, fn) {
  const restoreEnv = setEnv(env)
  try {
    return fn()
  }
  finally {
    restoreEnv()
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

// Runs fn with STDOUT silenced and returns the log entries that the given logger wrote while it ran
async function captureLog(fn, log = logger) {
  const entries = []
  const onLog = (logObj) => entries.push(JSON.parse(JSON.stringify(logObj)))
  const stdoutWrite = process.stdout.write
  process.stdout.write = () => true
  log.loggerEvents.on('log', onLog)
  try {
    await fn()
    await new Promise(resolve => setImmediate(resolve))
  }
  finally {
    log.loggerEvents.off('log', onLog)
    process.stdout.write = stdoutWrite
  }
  return entries
}

const isApiModule = (id) => id.startsWith(apiSourceDir) && !id.slice(apiSourceDir.length).startsWith('node_modules')
// The console methods that logger.js replaces when it loads
const consoleMethods = ['log', 'error', 'warn', 'trace', 'debug']

// Runs fn with the API modules loaded fresh, so they read the managed variables as given in env. The variables
// stay set until fn settles. Then restores the module cache, the environment and the console methods.
// fn receives a function that requires a module by its path under api/source.
async function withFreshApi(env, fn) {
  const restoreEnv = setEnv(env)
  const savedConsole = Object.fromEntries(consoleMethods.map(method => [method, console[method]]))
  const savedModules = {}
  for (const id of Object.keys(require.cache).filter(isApiModule)) {
    savedModules[id] = require.cache[id]
    delete require.cache[id]
  }
  // The fresh logger writes its entries with the console.log it finds when it loads
  console.log = () => {}
  try {
    return await fn((modulePath) => require(path.join(apiSourceDir, modulePath)))
  }
  finally {
    for (const id of Object.keys(require.cache).filter(isApiModule)) {
      delete require.cache[id]
    }
    Object.assign(require.cache, savedModules)
    Object.assign(console, savedConsole)
    restoreEnv()
  }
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

  describe('accessToken when the log mode is not combined', () => {
    const config = require(configPath)
    const bearer = (payload) => `Bearer eyJhbGciOiJSUzI1NiJ9.${payload}.token-signature-value`
    let savedMode

    before(() => {
      savedMode = config.log.mode
      config.log.mode = 'classic'
    })

    after(() => {
      config.log.mode = savedMode
    })

    it('adds the decoded claims of a Bearer token', () => {
      const claims = { sub: 'unit-test', preferred_username: 'unit-test-user' }
      const headers = serialize({ authorization: bearer(Buffer.from(JSON.stringify(claims)).toString('base64url')) })
      expect(headers.authorization).to.equal(true)
      expect(headers.accessToken).to.deep.equal(claims)
      expect(JSON.stringify(headers)).to.not.include('token-signature-value')
    })

    it('decodes claims that contain non-ASCII characters', () => {
      const claims = { sub: 'unit-test', name: 'MUÑOZ José' }
      const headers = serialize({ authorization: bearer(Buffer.from(JSON.stringify(claims)).toString('base64url')) })
      expect(headers.accessToken).to.deep.equal(claims)
    })

    it('adds no accessToken when the payload is not JSON', () => {
      const headers = serialize({ host: 'localhost', authorization: 'Bearer a.b.c' })
      expect(headers).to.deep.equal({ host: 'localhost', authorization: true })
    })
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

describe('mysql poolConfig log entry masks secrets', () => {
  let tmpDir, keyFile

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stigman-unit-'))
    keyFile = path.join(tmpDir, 'db-client-key.pem')
    fs.writeFileSync(keyFile, 'db-tls-key-value')
  })

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  // Runs initializeDatabase() at log level 4. The mysql2 createPool() is replaced by one that records
  // its argument and throws, so no connection is made.
  async function initializeDatabase(env) {
    const mysql = require(require.resolve('mysql2/promise', { paths: [apiSourceDir] }))
    const createPool = mysql.createPool
    let received
    mysql.createPool = (poolConfig) => {
      received = poolConfig
      throw new Error('createPool is replaced in this test')
    }
    try {
      return await withFreshApi({ ...env, STIGMAN_LOG_LEVEL: '4' }, async (api) => {
        const dbUtils = api('service/utils.js')
        let error
        const entries = await captureLog(() => dbUtils.initializeDatabase().catch(e => { error = e }), api('utils/logger.js'))
        expect(error?.message).to.equal('createPool is replaced in this test')
        return { received, entry: entries.find(e => e.component === 'mysql' && e.type === 'poolConfig') }
      })
    }
    finally {
      mysql.createPool = createPool
    }
  }

  it('reports a set password and TLS client key as true', async () => {
    const { entry } = await initializeDatabase({ STIGMAN_DB_PASSWORD: 'db-password-value', STIGMAN_DB_TLS_KEY_FILE: keyFile })
    expect(entry.data.password).to.equal(true)
    expect(entry.data.ssl).to.deep.equal({ key: true })
    expect(JSON.stringify(entry)).to.not.include('db-password-value')
  })

  it('reports an unset password as false and adds no ssl entry', async () => {
    const { entry } = await initializeDatabase({})
    expect(entry.data.password).to.equal(false)
    expect(entry.data).to.not.have.property('ssl')
  })

  it('passes the real password and TLS client key to mysql2', async () => {
    const { received } = await initializeDatabase({ STIGMAN_DB_PASSWORD: 'db-password-value', STIGMAN_DB_TLS_KEY_FILE: keyFile })
    expect(received.password).to.equal('db-password-value')
    expect(received.ssl.key.toString()).to.equal('db-tls-key-value')
  })
})

describe('upgrade-request log entry masks credential headers', () => {
  const claims = { sub: 'unit-test', preferred_username: 'unit-test-user' }
  const sentHeaders = () => ({
    host: 'localhost',
    upgrade: 'websocket',
    authorization: `Bearer eyJhbGciOiJSUzI1NiJ9.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.token-signature-value`,
    cookie: 'session=cookie-value',
    'proxy-authorization': 'Basic proxy-credential-value'
  })

  // Runs startServer() with http.createServer() replaced by one that returns an object that never listens,
  // then hands the request to the 'upgrade' listener that startServer() added. Returns the upgrade-request entry.
  async function upgradeRequest(env, request) {
    const http = require('node:http')
    const createServer = http.createServer
    let server
    http.createServer = () => {
      server = new EventEmitter()
      server.listen = () => {}
      return server
    }
    try {
      return await withFreshApi({ ...env, STIGMAN_LOG_LEVEL: '3' }, async (api) => {
        const startServer = api('bootstrap/server.js')
        const entries = await captureLog(async () => {
          await startServer({}, process.hrtime.bigint())
          // The Log Stream WebSocket server adds a second 'upgrade' listener, which needs a real socket
          server.listeners('upgrade')[0](request)
        }, api('utils/logger.js'))
        return entries.find(e => e.component === 'server' && e.type === 'upgrade-request')
      })
    }
    finally {
      http.createServer = createServer
    }
  }

  it('reports authorization, cookie and proxy-authorization as true', async () => {
    const entry = await upgradeRequest({}, { url: '/socket/log-socket', headers: sentHeaders(), socket: { remoteAddress: '127.0.0.1' } })
    expect(entry.data).to.deep.equal({
      url: '/socket/log-socket',
      headers: { host: 'localhost', upgrade: 'websocket', authorization: true, cookie: true, 'proxy-authorization': true },
      remoteAddress: '127.0.0.1'
    })
  })

  it('adds the decoded claims when the log mode is not combined', async () => {
    const entry = await upgradeRequest({ STIGMAN_LOG_MODE: 'classic' }, { url: '/socket/log-socket', headers: sentHeaders(), socket: { remoteAddress: '127.0.0.1' } })
    expect(entry.data.headers.authorization).to.equal(true)
    expect(entry.data.headers.accessToken).to.deep.equal(claims)
    expect(JSON.stringify(entry)).to.not.include('token-signature-value')
  })

  it('leaves the request headers unchanged', async () => {
    const headers = sentHeaders()
    await upgradeRequest({}, { url: '/socket/log-socket', headers, socket: { remoteAddress: '127.0.0.1' } })
    expect(headers).to.deep.equal(sentHeaders())
  })
})

describe('App Info masks secret environment variables', () => {
  it('reports secret variables as *** and passes other variables through', async () => {
    const appInfo = await withFreshApi({
      STIGMAN_DB_PASSWORD: 'db-password-value',
      STIGMAN_API_TLS_KEY_PASSPHRASE: 'tls-passphrase-value',
      STIGMAN_API_PORT: '54321'
    }, (api) => {
      // Stands in for the database. Only the MySQL version query needs a row.
      api('service/utils.js').pool = {
        query: async (sql) => [/SELECT VERSION\(\)/.test(sql) ? [{ version: '8.4.0' }] : []]
      }
      return api('service/OperationService.js').getAppInfo()
    })
    const { environment } = appInfo.nodejs
    expect(environment.STIGMAN_DB_PASSWORD).to.equal('***')
    expect(environment.STIGMAN_API_TLS_KEY_PASSPHRASE).to.equal('***')
    expect(environment.STIGMAN_API_PORT).to.equal('54321')
    expect(JSON.stringify(appInfo)).to.not.include('db-password-value')
    expect(JSON.stringify(appInfo)).to.not.include('tls-passphrase-value')
  })
})

'use strict'
const startTime = process.hrtime.bigint()
const express = require('express')
const logger = require('./utils/logger')
const state = require('./utils/state')
const signals = require('./bootstrap/signals')
const config = require('./utils/config')
const { serializeError } = require('./utils/serializeError')
const configureMiddleware  = require('./bootstrap/middlewares.js')
const bootstrapUtils = require('./bootstrap/bootstrapUtils.js')
const client = require('./bootstrap/client.js')
const docs = require('./bootstrap/docs.js')
const startServer = require('./bootstrap/server')

signals.setupSignalHandlers()
bootstrapUtils.logAppConfig(config)
bootstrapUtils.logAppConfigWarnings()

//Catch unhandled errors. 
process.on('uncaughtException', (err, origin) => {
  logger.writeError('app','uncaught', serializeError(err))
})
process.on('unhandledRejection', (reason, promise) => {
  logger.writeError('app','unhandled', {reason, promise})
})

const app = express()
configureMiddleware(app, config)
run()

async function run() {
  try {
    client.serveClient(app)
    docs.serveDocs(app)
    docs.serveApiDocs(app)
    await startServer(app, startTime)
  }
  catch (err) {
    logger.writeError('app', 'startup', {message: 'Application failed to start', error: serializeError(err)})
    state.setState('fail')
  }
}


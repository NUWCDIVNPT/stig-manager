
const path = require('node:path')
const multer  = require('multer')
const express = require('express')
const cors = require('cors')
const { middleware: openApiMiddleware } = require('express-openapi-validator')
const config = require('../utils/config')
const { modulePathResolver, buildResponseValidationConfig } = require('./bootstrapUtils')
const auth = require('../utils/auth')
const checkApiPath = require('./checkApiPath')
const checkQueryNames = require('./checkQueryNames')
const { requestMediaType } = require('./requestMediaType')
const configureErrorHandlers = require('./errorHandlers')
const { requestLogger } = require('../utils/logger')
const state = require('../utils/state')
const logger = require('../utils/logger')

function configureMiddleware(app) {

    // Must run before any app.use() call: Express's lazyrouter binds the query
    // parser at the moment the first middleware is registered and ignores
    // later changes.
    app.set('query parser', 'simple')

    const middlewareConfigFunctions = [
      configureCors,
      configureLogging,
      configureServiceCheck,
      configureApiPathCheck, // must precede everything else mounted at /api
      configureAuth,
      configureQueryNameCheck, // must precede configureOpenApi
      configureBodyParsers, // must follow configureAuth
      configureRequestMediaType, // must follow configureBodyParsers and precede configureOpenApi
      configureOpenApi,
      configureErrorHandlers,
  ]

  logger.writeInfo('middleware', 'bootstrap', { message: 'configuring middleware' })

  for (const middlewareConfigFunction of middlewareConfigFunctions) {
      middlewareConfigFunction(app)
  }

  logger.writeInfo('middleware', 'bootstrap', { message: 'middleware configured' })
}

function configureCors(app) {
  app.use(cors())
}

function configureLogging(app) {
  app.use(requestLogger)
}

function configureServiceCheck(app) {
  app.use((req, res, next) => {
    try {
      if (
        state.currentState !== 'available' && req.url.startsWith('/api') && !req.url.startsWith('/api/op/state')) {
        res.status(503).json(state.apiState)
      }
      else {
        next()
      }
    }
    catch (e) {
      next(e)
    }
  })
}

function configureApiPathCheck(app) {
  app.use('/api', checkApiPath)
}

function configureAuth(app) {
  app.use('/api', auth.validateToken)
  app.use('/api', auth.setupUser)
}

function configureQueryNameCheck(app) {
  app.use('/api', checkQueryNames)
}

// Request bodies are held in memory, so they are read only for requests that may send one.
// A request whose body is not read here continues to the OpenAPI middleware, which refuses it.
function configureBodyParsers(app) {
  const bodyParsers = express.Router()

  // Without a validated token, skip every parser. Operations that need no token accept no body.
  bodyParsers.use((req, res, next) => next(req.access_token ? undefined : 'router'))

  bodyParsers.use(express.urlencoded({ extended: true }))
  bodyParsers.use(express.json({
    strict: false, // allow root to be any JSON value, per https://datatracker.ietf.org/doc/html/rfc7159#section-2
    limit: parseInt(config.http.maxJsonBody)
  }))

  // importBenchmark is the only operation that accepts multipart/form-data, and it requires
  // elevate=true, which setupUser has already refused to users who are not admins.
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: parseInt(config.http.maxUpload),
      files: 1,
      fields: 0 // fileSize does not apply to text fields
    }
  })
  bodyParsers.post('/stigs',
    (req, res, next) => next(req.query.elevate === 'true' ? undefined : 'router'),
    upload.single('importFile')
  )

  app.use('/api', bodyParsers)
}

function configureRequestMediaType(app) {
  app.use('/api', requestMediaType)
}

function configureOpenApi(app) {
 
  const apiSpecPath = path.join(__dirname, '../specification/stig-manager.yaml')
  app.use( "/api", openApiMiddleware ({
      apiSpec: apiSpecPath,
      validateRequests: {
          coerceTypes: false,
          allowUnknownQueryParameters: false,
      },
      validateResponses: buildResponseValidationConfig(config.settings.responseValidation === "logOnly"),
      validateApiSpec: true,
      $refParser: {
          mode: 'dereference',
      },
      operationHandlers: {
          basePath: path.join(__dirname, '../controllers'),
          resolver: modulePathResolver,
      },
      validateSecurity: {
          handlers:{
          oauth: auth.validateOauthSecurity 
          }
      },
      fileUploader: false
  }))
}

module.exports = configureMiddleware



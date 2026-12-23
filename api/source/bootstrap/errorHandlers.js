const { randomUUID } = require('node:crypto')
const multer = require('multer')
const logger = require('../utils/logger')
const smErrors = require('../utils/error')
const { isUnexpectedError, unexpectedErrorBody, serializeErrorForLog } = require('../utils/unexpectedError')
const path = require('path')

function configureErrorHandlers(app) {
  // express-openapi-validator does not expose top-level HttpError in their index.js. 
  // We can get it from framework.types.js
  // CAUTION: We break here if express-openapi-validator changes this 
  const eovPath = path.dirname(require.resolve('express-openapi-validator'))
  const eovErrors = require(path.join(eovPath, 'framework', 'types.js'))
  app.use((err, req, res, next) => {
    // multer runs before the request logger and auth, so its errors (wrong
    // field name, file too large) arrive here unauthenticated and without a
    // requestId. They describe the caller's request, so report them as 400.
    if (err instanceof multer.MulterError) {
      err = new smErrors.ClientError(err.field ? `${err.message}: ${err.field}` : err.message)
    }
    req.requestId ??= randomUUID()

    const unexpected = isUnexpectedError(err)
    if (unexpected || (!(err instanceof smErrors.SmError) && !(err instanceof eovErrors.HttpError))) {
      logger.writeError('rest', 'error', {
        request: logger.serializeRequest(req),
        error: serializeErrorForLog(err)
      })
    }

    if (unexpected) {
      // The message, code, detail and stack of an unexpected error stay in the
      // log entry above; the caller gets the requestId that identifies it.
      res.errorBody = unexpectedErrorBody(req.requestId)
      res.errorCode = err?.code
    }
    else {
      res.errorBody = { error: err.message, code: err.code, detail: err.detail }
    }
    if (!res.headersSent) {
      res.status(unexpected ? 500 : err.status).header(err?.headers).json(res.errorBody)
    }
    else {
      res.write(JSON.stringify(res.errorBody) + '\n')
      res.end()
    }
  })
}

module.exports = configureErrorHandlers

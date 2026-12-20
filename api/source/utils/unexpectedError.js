const logger = require('./logger')
const { serializeError } = require('./serializeError')
const { SmError } = require('./error')

// Text returned to callers in place of the message of an unexpected error.
// The full error, including its stack, is written to the log, and the response
// carries the requestId of that log entry so an administrator can find it.
const UNEXPECTED_ERROR_MESSAGE = 'An unexpected error occurred.'

// An error is unexpected when nothing assigned it a deliberate status, or when
// it was assigned 500. Errors with any other status (SmError subclasses,
// express-openapi-validator 4xx, body-parser 4xx, the 503 lock-contention
// error) carry messages written for the caller and are returned as-is.
function isUnexpectedError(err) {
  return !err?.status || err.status === 500
}

function unexpectedErrorBody(requestId) {
  return { error: UNEXPECTED_ERROR_MESSAGE, requestId }
}

// SmError defines toJSON() as { error: message }, which serializeError honors,
// so an SmError would be logged without its stack or detail. Log it in full.
function serializeErrorForLog(err) {
  if (err instanceof SmError) {
    return {
      name: err.name,
      message: err.message,
      status: err.status,
      detail: serializeError(err.detail),
      stack: err.stack
    }
  }
  return serializeError(err)
}

// For errors caught outside the error-handling middleware, such as in a
// streamed response whose headers have already been sent. Logs the full error
// and returns the body to send in its place.
function logUnexpectedError({ requestId, context, error }) {
  logger.writeError('rest', 'error', {
    requestId,
    context,
    error: serializeErrorForLog(error)
  })
  return unexpectedErrorBody(requestId)
}

module.exports = {
  UNEXPECTED_ERROR_MESSAGE,
  isUnexpectedError,
  unexpectedErrorBody,
  serializeErrorForLog,
  logUnexpectedError
}

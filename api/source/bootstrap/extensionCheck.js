const onFinished = require('on-finished')
const SmError = require('../utils/error')
const config = require('../utils/config')
const eventBus = require('../utils/eventBus')

function extensionCheck(req, res, next) {
  // Without req.openapi, the OpenAPI middleware did not match the request to an operation, so
  // it did not check the token, scopes, parameters or body. checkApiPath should already have
  // refused such a request.
  if (!req.openapi) {
    next(new SmError.NotFoundError())
    return
  }
  // The OpenAPI middleware can change req.query while it validates the request. This runs
  // after it, so the elevate checked here is the one the operation handlers act on. It is
  // refused unless the request arrived with elevate=true, which setupUser records, and the
  // user has the admin privilege.
  if (req.query.elevate && !(req.elevateRequested && req.userObject?.privileges?.admin)) {
    next(new SmError.InvalidElevationError())
    return
  }
  if (req.openapi.schema['x-elevation-required'] && !req.query.elevate) {
    next(new SmError.ElevationError())
    return
  }
  // Register an event hook only for operations the spec annotates with
  // x-event. No operation is annotated today, so this registers nothing; the
  // cost for every request is one property read.
  if (config.events.enabled && req.openapi.schema['x-event']) {
    onFinished(res, () => eventBus.finishHandler(req, res))
  }
  this(req, res, next)
}

module.exports = extensionCheck

const SmError = require('../utils/error')

// Refuses a request under the /api mount unless Express and the OpenAPI middleware read the
// same path from it.
//
// Express ignores case when it matches the mount, and routes by the path it parses from the
// URL. The OpenAPI middleware compares the unparsed URL to paths that start with '/api', and
// does not check a request it cannot match. The two disagree for another spelling of the
// mount, such as /API, and for a URL that is changed by parsing: a full URL, or a path with
// a '#' or a backslash. The operation would then run without any check of the request.
//
// This must run at the /api mount, before any other middleware there. The OpenAPI middleware
// also builds its routes for the mount path of the first request it receives.
function checkApiPath(req, res, next) {
  const unparsedPath = req.originalUrl.split('?')[0]
  if (req.baseUrl !== '/api' || req.baseUrl + req.path !== unparsedPath) {
    next(new SmError.NotFoundError())
    return
  }
  next()
}

module.exports = checkApiPath

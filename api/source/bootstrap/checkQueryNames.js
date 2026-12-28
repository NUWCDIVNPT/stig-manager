const SmError = require('../utils/error')

// Refuses a request with a query parameter whose name contains '['.
//
// The OpenAPI middleware parses each of these names a second time and copies everything it has
// parsed so far, before it checks whether the operation has such a parameter. That blocks the
// API for a time that grows with the square of the number of names, also without a token. The
// second parse can also yield parameters that the request did not appear to have.
//
// No operation has a parameter with a bracket in its name or with the deepObject style. This
// reads the same parsed names as the OpenAPI middleware, so encoded brackets are included.
function checkQueryNames(req, res, next) {
  if (Object.keys(req.query).some(name => name.includes('['))) {
    next(new SmError.ClientError('Query parameter names may not contain "[".'))
    return
  }
  next()
}

module.exports = checkQueryNames

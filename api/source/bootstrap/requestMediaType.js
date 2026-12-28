// The media types that operations accept as a request body, per the API definition
const requestMediaTypes = new Set([
  'application/json',
  'application/jsonl',
  'application/gzip',
  'application/x-gzip',
  'multipart/form-data'
])

// Any other media type is passed on as this one, which no operation accepts
const OTHER_MEDIA_TYPE = 'application/octet-stream'

// Limits the Content-Type values that the OpenAPI middleware can receive.
//
// That middleware builds validators for each new value of the header and keeps them, also for
// a request without a body or a token. Building them blocks the API, so the values must not be
// up to the client. Pass on only the media types the API uses, without parameters.
//
// This must run after the body parsers, which need the charset and boundary parameters.
function requestMediaType(req, res, next) {
  const received = req.headers['content-type']
  if (received) {
    const mediaType = received.split(';')[0].trim().toLowerCase()
    req.headers['content-type'] = requestMediaTypes.has(mediaType) ? mediaType : OTHER_MEDIA_TYPE
    req.receivedContentType = received // for the log
  }
  next()
}

module.exports = { requestMediaType, requestMediaTypes, OTHER_MEDIA_TYPE }

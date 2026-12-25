const config = require('./config')
const logger = require('./logger')
const jwt = require('jsonwebtoken')
const retry = require('async-retry')
const UserService = require(`../service/UserService`)
const SmError = require('./error')
const state = require('./state')
const JWKSCache = require('./jwksCache')
const { Agent, fetch } = require('undici');
const fs = require('node:fs');
const path = require('node:path')

let jwksCache
let initAttempt = 0


// Helper function to safely traverse object properties using dot notation.
// Returns the value only if it is an array, otherwise an empty array. Callers test the
// result with includes(), which on a string would match any part of it.
function getClaimByPath(obj, path = config.oauth.claims.privilegesRaw) {
  if (!obj || !path) return [];
  try {
    // Split the path by dots and traverse the object
    const keys = path.split('.');
    let value = obj;
    for (const key of keys) {
      if (value == null) return [];
      value = value[key];
    }
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

// Helper function to decode and validate the JWT structure
function decodeToken(tokenJWT) {
    const tokenObj = jwt.decode(tokenJWT, { complete: true })
    if (!tokenObj) {
        throw new SmError.AuthorizeError("Token is not valid JWT")
    }
    return tokenObj
}

// Helper function to check for insecure kids
function checkInsecureKid(tokenObj) {
    if (!config.oauth.allowInsecureTokens && config.oauth.insecureKids.includes(tokenObj.header.kid)) {
        throw new SmError.InsecureTokenError(`Insecure kid found: ${tokenObj.header.kid}`)
    }
}

// Helper function to retrieve the signing key
async function getSigningKey(tokenObj) {
    const kid = tokenObj.header.kid
    let signingKey = jwksCache.getKey(kid)

    if (signingKey === null && !jwksCache.isUnknownKid(kid)) {
        await jwksCache.refreshCache(false) // Will not retry on failure
        signingKey = jwksCache.getKey(kid)
        if (signingKey === null) {
            jwksCache.addUnknownKid(kid)
            logger.writeWarn('auth', 'unknownKid', { kid })
        }
    }

    if (signingKey === null) {
        throw new SmError.SigningKeyNotFoundError(`Signing key unknown for kid: ${kid}`)
    }

    return signingKey
}

// Helper function to verify the token
function verifyToken(tokenJWT, signingKey) {
    const options = config.oauth.audienceValue ? {audience: config.oauth.audienceValue} : undefined
    try {
        jwt.verify(tokenJWT, signingKey, options)
    } catch (e) {
        throw new SmError.AuthorizeError(e.message)
    }
}

// express middleware to validate token
const validateToken = async function (req, res, next) {
    try {
        const tokenJWT = getBearerToken(req)
        if (tokenJWT) {
            const tokenObj = decodeToken(tokenJWT)
            checkInsecureKid(tokenObj)
            const signingKey = await getSigningKey(tokenObj)
            verifyToken(tokenJWT, signingKey)

            req.access_token = tokenObj.payload
            req.bearer = tokenJWT
        }
        next()
    } catch (e) {
        next(e)
    }
}

// Get username from configured claims in token, or fall back through precedence list.
// Used for both API requests and the log socket, so a token identifies the same user to each.
function getUsername(tokenPayload) {
    const usernamePrecedence = [config.oauth.claims.username, "preferred_username", config.oauth.claims.servicename, "azp", "client_id", "clientId"]
    const username = tokenPayload[usernamePrecedence.find(element => !!tokenPayload[element])]
    if (username === undefined) {
        throw new SmError.AuthorizeError("No token claim mappable to username found")
    }
    // The username must be a string. Without this check a number, boolean or array would
    // reach the database lookup of the callers, which matches those types to more than one
    // stored username (the number 1234 to '1234abc').
    if (typeof username !== 'string') {
        throw new SmError.AuthorizeError("Token claim mapped to username is not a string")
    }
    return username
}

// express middleware to setup user object, expects to be called after validateToken()
const setupUser = async function (req, res, next) {
    try {
        // Whether the request arrived with elevate=true. The OpenAPI middleware can change
        // req.query later, and extensionCheck refuses an elevate that did not arrive this way.
        req.elevateRequested = req.query.elevate === 'true'
        if (req.access_token) {
            // Get decoded JWT payload from request
            const tokenPayload = req.access_token
    
            const username = getUsername(tokenPayload)

            // A new user has no row yet, and so no grants
            const userObject = await UserService.getUserObject(username) ?? {username, grants: {}}

            if (userObject.status === 'unavailable') {
                throw new SmError.UserUnavailableError()
            }
            
            const refreshFields = {}
            let now = new Date().toUTCString()
            now = new Date(now).getTime()
            now = now / 1000 | 0 //https://stackoverflow.com/questions/7487977/using-bitwise-or-0-to-floor-a-number
    
            if (!userObject?.lastAccess || now - userObject?.lastAccess >= config.settings.lastAccessResolution) {
                refreshFields.lastAccess = now
            }
            if (!userObject?.lastClaims || tokenPayload[config.oauth.claims.assertion] !== userObject?.lastClaims?.[config.oauth.claims.assertion]) {
                refreshFields.lastClaims = JSON.stringify(tokenPayload)
            }
            if (refreshFields.lastAccess || refreshFields.lastClaims) {
                const userId = await UserService.setUserData(userObject, refreshFields)
                if (userId != userObject.userId) {
                    userObject.userId = userId.toString()
                }
            }

            // Get privileges
            userObject.privileges = {
                create_collection: getClaimByPath(tokenPayload).includes('create_collection'),
                admin: getClaimByPath(tokenPayload).includes('admin')
            }

            // Refused here, before a request body is read. The upload gate for POST /stigs in
            // middlewares.js relies on this.
            if (req.elevateRequested && !userObject.privileges.admin) {
                throw new SmError.InvalidElevationError() 
            }

            req.userObject = userObject
        }
        next()
    }
    catch (e) {
        next(e)
    }
}

// Collect granted scopes from one or more token claims. A claim may hold a
// space-separated string or an array of strings. Claims that are absent or hold
// an unusable value contribute nothing, so a token missing every configured
// claim yields an empty list rather than throwing.
// Claim names are read as flat properties on purpose: the scope claim is
// documented as non-nested, and the client mirrors this lookup.
// Mirrored by getGrantedScopes in client/src/js/workers/oidc-worker.js;
// keep the two in sync.
function getGrantedScopes(tokenPayload, claimNames) {
    const scopes = new Set()
    for (const claimName of claimNames) {
        const value = tokenPayload[claimName]
        if (typeof value === 'string') {
            for (const scope of value.split(' ')) {
                if (scope.length) scopes.add(scope)
            }
        }
        else if (Array.isArray(value)) {
            for (const scope of value) {
                if (typeof scope === 'string' && scope.length) scopes.add(scope)
            }
        }
    }
    return [...scopes]
}

// express-openapi-validator security handler
const validateOauthSecurity = function (req, requiredScopes) {
    if (!req.access_token) {
        throw new SmError.NoTokenError() 
    }
    // Get decoded JWT payload from request
    const tokenPayload = req.access_token

    // Check scopes
    const grantedScopes = getGrantedScopes(tokenPayload, config.oauth.claims.scopeList)
    const commonScopes = grantedScopes.filter(gs =>
        requiredScopes.some(rs => {
            if (gs === rs) return true
            const gsTokens = gs.split(':').filter(i => i.length)
            const rsTokens = rs.split(':').filter(i => i.length)
            return gsTokens.length > 0 && gsTokens.every((t, i) => rsTokens[i] === t)
        })
    )
    if (commonScopes.length == 0) {
        throw new SmError.OutOfScopeError()
    }

    return true
}

// utility to extract bearer token from request
const getBearerToken = req => {
    if (!req.headers.authorization) return
    const headerParts = req.headers.authorization.split(' ')
    if (headerParts[0].toLowerCase() === 'bearer') return headerParts[1]
}

// Check if JWKS contains any insecure key IDs
const containsInsecureKids = (kids) => {
    return kids.some(kid => config.oauth.insecureKids.includes(kid))
}

// setup the JWKS key handling client
const setupJwks = async function (jwksUri, caCerts) {
    jwksCache = new JWKSCache({
        jwksUri,
        caCerts,
        cacheMaxAge: config.oauth.cacheMaxAge * 60 * 1000, // convert minutes to milliseconds
    })
    jwksCache.on('cacheUpdate', (cache) => {
        logger.writeDebug('auth', 'jwksCacheEvent', { event: 'cacheUpdate', kids: jwksCache.getKidTypes() })
    })
    jwksCache.on('cacheStale', (cache) => {
        logger.writeDebug('auth', 'jwksCacheEvent', { event: 'cacheStale', message: cache })
        state.setOidcStatus(false)
        jwksCache.once('cacheUpdate', (cache) => {
            state.setOidcStatus(true)
        })
    })

    // refresh cache of signing keys
    const cacheResult = await jwksCache.refreshCache(false) // will not retry on failure
    if (!cacheResult) throw new Error('refresh jwks cache failed')
    const kids = jwksCache.getKids()
    if (!config.oauth.allowInsecureTokens && containsInsecureKids(kids)) {
        throw new Error('insecure_kid - JWKS contains insecure key IDs and STIGMAN_DEV_ALLOW_INSECURE_TOKENS is false')
    }

    logger.writeDebug('auth', 'discovery', { jwksUri, kids: jwksCache.getKidTypes() })
}

const getCaCerts = () => {
    if (config.oauth.caCerts) {
        try {
            return fs.readFileSync(config.oauth.caCerts);
        } catch (e) {
            logger.writeError('auth', 'getCaCerts', { message: `Failed to read CA certificates from path: ${config.oauth.caCerts}`, error: e.message })
            throw new Error(`Failed to read CA certificates from path: ${config.oauth.caCerts}`)
        }
    }
}

async function initializeAuth() {
    const retries = config.settings.dependencyRetries
    const metadataUri = `${config.oauth.authority}/.well-known/openid-configuration`
    let jwksUri
    let dispatcher
    let caCerts = null
    if (config.oauth.caCerts) {
        caCerts = getCaCerts()
        dispatcher = new Agent({ connect: { ca: caCerts } })
        logger.writeInfo('auth', 'initializeAuth', { message: 'Using custom CA certificates to validate OIDC provider connections' })
    }
    
    async function getJwks(bail) {
        logger.writeDebug('auth', 'discovery', { metadataUri, attempt: ++initAttempt })
        const response = await fetch(metadataUri, { method: 'GET', dispatcher })
        const openidConfig = await response.json()
        logger.writeDebug('auth', 'discovery', { metadataUri, metadata: openidConfig})
        
        if (!openidConfig.jwks_uri) {
            const message = "No jwks_uri property found in oidcConfig"
            logger.writeError('auth', 'discovery', { success: false, metadataUri, message })
            bail(new Error(message)) // Bail if jwks_uri is not found
            return // return after bail
        }
        jwksUri = openidConfig.jwks_uri
        
        try {
            await setupJwks(jwksUri, caCerts)
        } catch (error) {
            // If the error is from insecure kids detection, bail immediately
            if (error.message.startsWith('insecure_kid -')) {
                logger.writeError('auth', 'discovery', { success: false, metadataUri, message: error.message })
                bail(error) // This will immediately stop retrying
                return // Make sure to return after bail
            }
            throw error // Other errors will be retried
        }
    }
    
    await retry(getJwks, {
        retries,
        factor: 1,
        minTimeout: 5 * 1000,
        maxTimeout: 5 * 1000,
        onRetry: (error) => {
            state.setOidcStatus(false)
            logger.writeError('auth', 'discovery', { success: false, metadataUri, message: error.message })
        }
    })
    
    logger.writeInfo('auth', 'discovery', { success: true, metadataUri, jwksUri })
    state.setOidcStatus(true)
}

module.exports = {
    validateToken, 
    setupUser, 
    validateOauthSecurity, 
    initializeAuth, 
    getClaimByPath,
    getUsername,
    getGrantedScopes,
    checkInsecureKid,
    decodeToken,
    getSigningKey,
    verifyToken
}
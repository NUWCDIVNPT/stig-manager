const ourPackage = require("../package.json")

// Array of known insecure kid values
const insecureKids = ['FJ86GcF3jTbNLOco4NvZkUCIUmfYCqoqtOQeMfbhNlE']

const config = {
    version: `${process.env.COMMIT_DESCRIBE ? process.env.COMMIT_DESCRIBE.replace(/-g[0-9a-f]+$/, "").replace(/-/g, "+") : ourPackage.version}`,
    commit: {
        branch: process.env.COMMIT_BRANCH || 'na',
        sha: process.env.COMMIT_SHA || 'na',
        tag: process.env.COMMIT_TAG || 'na',
        describe: process.env.COMMIT_DESCRIBE || 'na'
    },
    settings: {
        setClassification: process.env.STIGMAN_CLASSIFICATION ?? "NONE",
        lastAccessResolution: 60,
        // Supported STIGMAN_DEV_RESPONSE_VALIDATION values: 
        // "logOnly" (logs failing response, but still sends them) 
        // "none"(no validation performed)
        responseValidation: process.env.STIGMAN_DEV_RESPONSE_VALIDATION || "none",
        dependencyRetries: process.env.STIGMAN_DEPENDENCY_RETRIES || 24
    },
    client: {
        clientId: process.env.STIGMAN_CLIENT_ID || "stig-manager",
        // A URL path, so it always begins and ends with a slash
        historyBase: (() => {
            const val = process.env.STIGMAN_CLIENT_HISTORY_BASE
            if (!val) return ""
            const path = val.replace(/^\/+|\/+$/g, "")
            return path ? `/${path}/` : "/"
        })(),
        consoleMode: process.env.STIGMAN_CLIENT_CONSOLE_MODE || "production",
        displayAppManagers: process.env.STIGMAN_CLIENT_DISPLAY_APPMANAGERS || "true",
        idleTimeoutUser: (() => {
            const val = parseInt(process.env.STIGMAN_CLIENT_USER_TIMEOUT)
            if (isNaN(val) || val < 0) return 0
            return val
        })(),
        idleTimeoutAdmin: (() => {
            const val = parseInt(process.env.STIGMAN_CLIENT_ADMIN_TIMEOUT)
            if (isNaN(val) || val < 0) return 0
            return val
        })(),
        authority: process.env.STIGMAN_CLIENT_OIDC_PROVIDER || process.env.STIGMAN_OIDC_PROVIDER || "http://localhost:8080/realms/stigman",
        apiBase: process.env.STIGMAN_CLIENT_API_BASE || "api",
        disabled: process.env.STIGMAN_CLIENT_DISABLED === "true",
        directory: process.env.STIGMAN_CLIENT_DIRECTORY || '../../client/dist',
        next_directory: process.env.STIGMAN_CLIENT_NEXT_DIRECTORY || '../../clientV2/dist',
        extraScopes: process.env.STIGMAN_CLIENT_EXTRA_SCOPES,
        scopePrefix: process.env.STIGMAN_CLIENT_SCOPE_PREFIX,
        // Always "query". The web clients read the authorization response only from
        // the query string, so STIGMAN_CLIENT_RESPONSE_MODE is ignored.
        responseMode: "query",
        reauthAction: process.env.STIGMAN_CLIENT_REAUTH_ACTION || "popup",
        strictPkce: process.env.STIGMAN_CLIENT_STRICT_PKCE !== 'false',
        stateEvents: process.env.STIGMAN_CLIENT_STATE_EVENTS !== 'false',
        welcome: {
            image: process.env.STIGMAN_CLIENT_WELCOME_IMAGE || "",
            message: process.env.STIGMAN_CLIENT_WELCOME_MESSAGE || "",
            title: process.env.STIGMAN_CLIENT_WELCOME_TITLE || "",
            link: process.env.STIGMAN_CLIENT_WELCOME_LINK || ""
        }
    },
    docs: {
        disabled: process.env.STIGMAN_DOCS_DISABLED  === "true",
        docsDirectory: process.env.STIGMAN_DOCS_DIRECTORY || '../../docs/_build/html',
    },    
    http: {
        address: process.env.STIGMAN_API_ADDRESS || "0.0.0.0",
        port: process.env.STIGMAN_API_PORT || 54000,
        maxJsonBody: process.env.STIGMAN_API_MAX_JSON_BODY || "31457280",
        maxUpload: process.env.STIGMAN_API_MAX_UPLOAD || "1073741824",
        tls: {
            key_file: process.env.STIGMAN_API_TLS_KEY_FILE,
            key_passphrase: process.env.STIGMAN_API_TLS_KEY_PASSPHRASE,
            cert_file: process.env.STIGMAN_API_TLS_CERT_FILE,
            toJSON: function () {
                let {key_passphrase, ...props} = this
                props.key_passphrase = !!key_passphrase
                return props
            }
        }
    },
    database: {
        host: process.env.STIGMAN_DB_HOST || "localhost",
        port: process.env.STIGMAN_DB_PORT || 3306,
        schema: process.env.STIGMAN_DB_SCHEMA || "stigman",
        username: process.env.STIGMAN_DB_USER || "stigman",
        password: process.env.STIGMAN_DB_PASSWORD,
        maxConnections: process.env.STIGMAN_DB_MAX_CONNECTIONS || 25,
        tls: {
            ca_file: process.env.STIGMAN_DB_TLS_CA_FILE,
            cert_file: process.env.STIGMAN_DB_TLS_CERT_FILE,
            key_file: process.env.STIGMAN_DB_TLS_KEY_FILE
        },
        revert: process.env.STIGMAN_DB_REVERT === "true",
        toJSON: function () {
            let {password, ...props} = this
            props.password = !!password
            return props          
        }
    },
    swaggerUi: {
        enabled: process.env.STIGMAN_SWAGGER_ENABLED === "true", 
        authority: process.env.STIGMAN_SWAGGER_OIDC_PROVIDER || process.env.STIGMAN_SWAGGER_AUTHORITY || process.env.STIGMAN_OIDC_PROVIDER || "http://localhost:8080/auth/realms/stigman", 
        server: process.env.STIGMAN_SWAGGER_SERVER || "http://localhost:54000/api",
        oauth2RedirectUrl: process.env.STIGMAN_SWAGGER_REDIRECT || "http://localhost:54000/api-docs/oauth2-redirect.html"
    },
    oauth: {
        authority: process.env.STIGMAN_OIDC_PROVIDER || process.env.STIGMAN_API_AUTHORITY || "http://localhost:8080/realms/stigman",
        audienceValue: process.env.STIGMAN_JWT_AUD_VALUE,
        allowInsecureTokens: process.env.STIGMAN_DEV_ALLOW_INSECURE_TOKENS === "true",
        caCerts: process.env.STIGMAN_OIDC_CA_CERTS,
        insecureKids,
        cacheMaxAge: Math.min(Math.max(process.env.STIGMAN_JWKS_CACHE_MAX_AGE, 1) || 10, 35791),
        claims: {
            scope: process.env.STIGMAN_JWT_SCOPE_CLAIM || "scope",
            scopeList: parseClaimList(process.env.STIGMAN_JWT_SCOPE_CLAIM || "scope"),
            username: process.env.STIGMAN_JWT_USERNAME_CLAIM || "preferred_username",
            servicename: process.env.STIGMAN_JWT_SERVICENAME_CLAIM,
            name: process.env.STIGMAN_JWT_NAME_CLAIM || process.env.STIGMAN_JWT_USERNAME_CLAIM || "name",
            privileges: formatMySqlJsonPath(process.env.STIGMAN_JWT_PRIVILEGES_CLAIM || "realm_access.roles"),
            privilegesChain: formatJsChain(process.env.STIGMAN_JWT_PRIVILEGES_CLAIM || "realm_access.roles"),
            privilegesRaw: process.env.STIGMAN_JWT_PRIVILEGES_CLAIM || "realm_access.roles",
            email: process.env.STIGMAN_JWT_EMAIL_CLAIM || "email",
            assertion: process.env.STIGMAN_JWT_ASSERTION_CLAIM || "jti"
        }
    },
    log: {
        level: parseInt(process.env.STIGMAN_LOG_LEVEL) || 3,
        mode: process.env.STIGMAN_LOG_MODE || 'combined',
        optStats: process.env.STIGMAN_DEV_LOG_OPT_STATS === "true"
    },
    events: {
        enabled: process.env.STIGMAN_EVENTS_ENABLED !== "false",
        maxBody: (() => {
            const val = parseInt(process.env.STIGMAN_EVENTS_MAX_BODY)
            if (isNaN(val) || val < 0) return 65536
            return val
        })()
    },
    experimental: {
        appData: process.env.STIGMAN_EXPERIMENTAL_APPDATA === "true",
        logStream: process.env.STIGMAN_EXPERIMENTAL_LOGSTREAM !== "false"
    }
}

function formatJsChain(path) {
    const components = path?.split('.')
    if (components?.length === 1) return path
    for (let x=0; x < components.length; x++) {
      components[x] = `['${components[x]}']`
    }
    return components.join('?.')
}

function formatMySqlJsonPath(path) {
    return path?.split('.').map(p => `"${p}"`).join('.')
}

// Split a comma-separated list of claim names, trimming whitespace and dropping empty segments
function parseClaimList(value) {
    return value.split(',').map(s => s.trim()).filter(s => s.length)
}

module.exports = config
module.exports.parseClaimList = parseClaimList
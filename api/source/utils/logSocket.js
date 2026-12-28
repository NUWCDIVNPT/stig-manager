const { randomUUID } = require('node:crypto')
const logger = require('./logger')
const WebSocket = require('ws')
const component = 'logSocket'
const auth = require('./auth')
const SmError = require('./error')
const asyncApiValidator = require('./asyncApiValidator')
const UserService = require('../service/UserService')

const socketPath = '/socket/log-socket'

// Close code sent when the user of a valid token is refused. The clients do not
// reconnect, or present the token again, after a code of 4000 or above.
const userRefusedCloseCode = 4001

// The largest message accepted from a client. A message is held in memory until
// all of it arrives, which is before the client has presented a token.
// The largest message a client needs to send is the one with its token.
const maxMessageBytes = 64 * 1024

// The most pieces one message can arrive in, as WebSocket fragments and as chunks
// read from the network. Each piece uses memory in addition to its content.
const maxMessageFragments = 64
const maxMessageChunks = 1024

// The most messages, pings and pongs accepted from a client while it has no valid
// token. A client needs one message. Each is parsed, and can be logged and answered.
const maxUnauthorizedMessages = 5

// The most connections that can be open at once without a valid token. A client
// normally presents its token as soon as it connects.
const maxUnauthorizedConnections = 100

// The most characters of a validation error that are sent to the client and logged.
// The error can repeat text from the message.
const maxValidationErrorLength = 500

// The largest message whose content is logged while the client has no valid token.
// Log output waits in memory if it is produced faster than it can be written.
const maxUnauthorizedLogBytes = 8 * 1024

// The longest key ID accepted in a token. It is logged before the token is verified.
const maxKidLength = 500

// How long to wait for a client to close its side of a connection, before dropping it
const closeTimeoutMs = 2000

// The sessions whose tokens are being checked. A check can outlast the connection.
const authorizingSessions = new Set()

class LogSession {
  constructor(ws, validator) {
    this.ws = ws;
    this.validator = validator;
    this.authorized = false;
    this.stopped = false;
    this.username = null;
    this.closeArgs = [];
    this.tokenExp = null;
    this.logForwarding = false;
    this.sessionId = randomUUID();
    this.filter = null;
    this.pingIntervalId = null
    this.unauthorizedTimerId = null
    this.unauthorizedTimeoutMs = 5000
    this.unauthorizedMessages = 0
    this.pendingTokenChecks = 0
    this.pingIntervalMs = 30000
    this.pongExpected = false
  }

  start = () => {
    logger.writeInfo(component, 'session-start', { sessionId: this.sessionId, message: 'Session started' });
    this.ws.on('message', this.onSocketMessage);
    this.ws.on('error', this.onSocketError);
    this.ws.on('close', this.stop);
    this.ws.on('ping', this.onSocketPing);
    this.ws.on('pong', this.onSocketPong);
    this.startHeartbeat();
    this.sendUnauthorized();
  }

  stop = () => {
    this.stopped = true;
    this.sendClose('Session ending');
    this.disableLogForwarding();
    this.stopHeartbeat();

    // The other listeners stay, because what a client sends counts until the connection has closed
    this.ws.off('close', this.stop);

    if (this.tokenTimer) clearTimeout(this.tokenTimer);
    if (this.unauthorizedTimerId) {
      clearTimeout(this.unauthorizedTimerId);
      this.unauthorizedTimerId = null;
    }

    this.ws.close(...this.closeArgs);
    logger.writeInfo(component, 'session-stop', { sessionId: this.sessionId, message: 'Session stopped' });
  }

  enableLogForwarding = () => {
    if (!this.logForwarding) {
      logger.loggerEvents.on('log', this.loggerEventHandler);
      this.logForwarding = true;
    }
  }

  disableLogForwarding = () => {
    if (this.logForwarding) {
      logger.loggerEvents.off('log', this.loggerEventHandler);
      this.logForwarding = false;
    }
  }

  includeLogRecord = (logObj) => {
    if (!this.filter) return true;
    return Object.entries(this.filter).every(([key, value]) => {
      return logObj[key] && value.includes(logObj[key]);
    });
  }

  loggerEventHandler = (logObj) => {
    if (this.authorized && this.includeLogRecord(logObj)) {
      this.sendLog(logObj);
    }
  }
  startHeartbeat = () => {
    this.stopHeartbeat();
    this.pingIntervalId = setInterval(this.onHeartbeat, this.pingIntervalMs);
  }

  stopHeartbeat = () => {
    if (this.pingIntervalId) {
      clearInterval(this.pingIntervalId);
      this.pingIntervalId = null;
    }
  }

  onHeartbeat = () => {
    this.sendPing();
    this.recheckUser();
  }

  sendPing = () => {
    try {
      this.ws.ping();
      this.pongExpected = true;
      logger.writeInfo(component, 'ping-sent', { sessionId: this.sessionId });
    } catch {
      // Ignore ping errors
    }
  }

  // The ws library answers a ping
  onSocketPing = () => {
    this.allowUnauthorizedMessage();
  }

  onSocketPong = () => {
    if (!this.allowUnauthorizedMessage()) return;
    // A client can send any number of pongs. Log only the answer to a ping.
    if (!this.pongExpected) return;
    this.pongExpected = false;
    // Pong received, connection is alive
    logger.writeInfo(component, 'pong-received', { sessionId: this.sessionId });
  }

  // Handles a message that is too large or malformed. The ws library closes the connection.
  onSocketError = (error) => {
    logger.writeWarn(component, 'socket-error', { sessionId: this.sessionId, message: error.message });
  }

  // Counts what a client sends while it has no valid token. Returns false, and drops
  // the connection without waiting for the client, if there has been too much.
  allowUnauthorizedMessage = () => {
    if (this.authorized) return true;
    this.unauthorizedMessages++;
    if (this.unauthorizedMessages <= maxUnauthorizedMessages) return true;
    // Messages that were already received can still arrive after the connection is dropped
    if (this.unauthorizedMessages === maxUnauthorizedMessages + 1) {
      logger.writeWarn(component, 'message-limit', { sessionId: this.sessionId, message: 'Too many messages without a valid token' });
      this.ws.terminate();
    }
    return false;
  }

  // An error must not reach the ws library, which would never report the connection as closed
  onSocketMessage = (message) => {
    if (!this.allowUnauthorizedMessage() || this.stopped) return;
    try {
      this.handleMessage(message);
    } catch (e) {
      logger.writeWarn(component, 'socket-error', { sessionId: this.sessionId, message: e.message });
      this.ws.terminate();
    }
  }

  handleMessage = (message) => {
    let msgObj;
    try {
      msgObj = JSON.parse(message);
    } catch {
      this.sendError('Invalid JSON message');
      return;
    }
    try {
      this.validator.validate(msgObj.type, msgObj, 'logStream', 'receive');
    }
    catch (e) {
      this.sendError('Message validation failed: ' + e.message.slice(0, maxValidationErrorLength));
      return;
    }
      if (!this.authorized && message.length > maxUnauthorizedLogBytes) {
        logger.writeInfo(component, 'message-receive', { sessionId: this.sessionId, type: msgObj.type, bytes: message.length });
      } else if (msgObj.type === 'authorize' && (typeof msgObj.data?.token === 'string')) {
        const loggedMessage = this.deepClone(msgObj);
        // Log the claims of the token. A token that does not decode is logged only as present.
        loggedMessage.data.token = this.decodeToken(msgObj.data.token) || true;
        logger.writeInfo(component, 'message-receive', { sessionId: this.sessionId, ...loggedMessage });
      } else {
        logger.writeInfo(component, 'message-receive', { sessionId: this.sessionId, ...msgObj });
      }
    switch (msgObj.type) {
      case 'authorize':
        this.checkToken(msgObj.data);
        break;
      case 'command':
        if (this.authorized) {
          this.onCommand(msgObj.data);
        }
        break;
      default:
        this.sendError('Unexpected message type');
    }
  }

  deepClone = (msg) => {
    return JSON.parse(JSON.stringify(msg));
  }


  onCommand = (commandData) => {
    switch (commandData.command) {
      case 'stream-start':
        this.filter = commandData.filter;
        this.enableLogForwarding();
        break;
      case 'stream-stop':
        this.disableLogForwarding();
        break;
      default:
        this.sendError('Unknown command');
    }
    this.sendInfo({ success: true, command: commandData });
  }

  // Rejects if the user is unavailable, or if the lookup fails. A user with no
  // record yet is allowed, because one is created only by their first API request.
  checkUserStatus = async (username) => {
    const user = await UserService.getUserObject(username);
    if (user?.status === 'unavailable') {
      throw new SmError.UserUnavailableError();
    }
  }

  // Ends an authorized session if its user has become unavailable.
  // If the lookup fails the session continues and the next heartbeat tries again, so
  // an admin can watch the log during a database outage. The status cannot be changed
  // without the database, and the session still ends when its token expires or a new
  // token is presented, because onAuthorize requires a successful lookup.
  recheckUser = async () => {
    if (!this.authorized) return;
    const username = this.username;
    try {
      await this.checkUserStatus(username);
    } catch (e) {
      // The session may have ended or changed user during the lookup
      if (!this.authorized || this.stopped || this.username !== username) return;
      if (e instanceof SmError.UserUnavailableError) {
        this.refuseUser(e.message);
      } else {
        logger.writeWarn(component, 'user-check-failed', { sessionId: this.sessionId, username, message: e.message });
      }
    }
  }

  // Ends the session of a user whose token is valid but who is not allowed the log stream
  refuseUser = (logMessage, reason = logMessage) => {
    this.authorized = false;
    this.disableLogForwarding();
    logger.writeWarn(component, 'authorize-failed', { sessionId: this.sessionId, message: logMessage });
    this.sendUnauthorized('Authorization failed: ' + reason);
    this.closeArgs = [userRefusedCloseCode, reason];
    this.stop();
  }

  // Resolves true if the user of a valid token is allowed. Otherwise ends the session.
  authorizeUser = async (tokenPayload) => {
    let username;
    try {
      username = auth.getUsername(tokenPayload);
      await this.checkUserStatus(username);
    } catch (e) {
      if (this.stopped) return false;
      if (e instanceof SmError.SmError) {
        this.refuseUser(e.detail ?? e.message);
      } else {
        // The lookup failed. The error is logged but not sent, it can describe the database.
        this.refuseUser(e.message, 'User status could not be checked.');
      }
      return false;
    }
    if (this.stopped) return false; // the connection closed during the lookup
    this.username = username;
    return true;
  }

  // Keeps the session counted while onAuthorize() waits, because its token stays in memory
  checkToken = async (authData) => {
    this.pendingTokenChecks++;
    authorizingSessions.add(this);
    try {
      await this.onAuthorize(authData);
    } finally {
      this.pendingTokenChecks--;
      if (this.pendingTokenChecks === 0) authorizingSessions.delete(this);
    }
  }

  onAuthorize = async (authData) => {
    // Validate token (format and expiration)
    try {
      // Accept JWTs: decode and check exp
      const decoded = auth.decodeToken(authData.token);
      
      // Mock a bad token for testing
      // decoded.header.kid = 'xxx-bad-kid-xxx';

      this.checkKid(decoded.header.kid);
      auth.checkInsecureKid(decoded);
      const signingKey = await auth.getSigningKey(decoded);
      auth.verifyToken(authData.token, signingKey);
      const privileges = auth.getClaimByPath(decoded.payload);
      if (!privileges.includes('admin')) {
        throw new SmError.PrivilegeError();
      }

      if (!await this.authorizeUser(decoded.payload)) return;

      // successful authorization
      clearTimeout(this.unauthorizedTimerId);
      this.unauthorizedTimerId = null;

      this.tokenExp = decoded.payload.exp;
      this.startTokenTimer();

      this.authorized = true;
      this.unauthorizedMessages = 0;
      this.sendAuthorized();
    } catch (e) {
      this.authorized = false;
      this.disableLogForwarding();
      logger.writeWarn(component, 'authorize-failed', { sessionId: this.sessionId, message: e.message });
      if (this.stopped) return; // the connection closed during the check
      this.sendUnauthorized('Authorization failed: ' + e.detail || e.message);
      return;
    }
  }

  checkKid = (kid) => {
    if (kid === undefined || (typeof kid === 'string' && kid.length <= maxKidLength)) return;
    throw new SmError.AuthorizeError('Token key ID is too long or is not a string');
  }

  startTokenTimer = () => {
    if (this.tokenTimer) clearTimeout(this.tokenTimer);
    if (!this.tokenExp) return;
    const now = Math.floor(Date.now() / 1000);
    const ms = Math.max(0, (this.tokenExp - now) * 1000);
    this.tokenTimer = setTimeout(() => {
      this.authorized = false;
      this.disableLogForwarding();
      this.sendUnauthorized('jwt expired');
    }, ms);
  }

  decodeToken = (token) => {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) throw new Error('Invalid JWT format');
      const decoded = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
      return decoded;
    } 
    catch {
      return null;
    }
  }
  
  sendUnauthorized = (reason) => {
    this.send({ type: 'authorize', data: { state: 'unauthorized', reason } });
    if (!this.unauthorizedTimerId) {
      this.unauthorizedTimerId = setTimeout(() => {
        this.stop();
      }, this.unauthorizedTimeoutMs); // Set a maximum time to be unauthorized
    }
  }

  sendAuthorized = () => {
    this.send({ type: 'authorize', data: { state: 'authorized' } });
  }

  sendClose = (message = 'Closing connection') => {
    this.send({ type: 'close', data: message});
  }

  sendInfo = (info) => {
    this.send({ type: 'info', data: info });
  }

  sendError = (error) => {
    this.send({ type: 'error', data: error });
  }

  sendLog = (logObj) => {
    this.send({ type: 'log', data: logObj });
  }

  send = (msg) => {
    try {
      this.validator.validate(msg.type, msg, 'logStream', 'send');
    } catch (e) {
      logger.writeError(component, 'message-validation-failed', { sessionId: this.sessionId, message: msg, error: e.message });
    }
    this.ws.send(JSON.stringify(msg));
    if (msg.type !== 'log') {
      const loggerFn = msg.type === 'error' ? logger.writeError : logger.writeInfo;
      loggerFn(component, 'message-send', { sessionId: this.sessionId, ...msg });
    }
  }

}

async function setupLogSocket (server, schemaPath) {
  const validator = asyncApiValidator.fromSource(schemaPath)
  const wss = new WebSocket.Server({
    server,
    path: socketPath,
    maxPayload: maxMessageBytes,
    maxFragments: maxMessageFragments,
    maxBufferedChunks: maxMessageChunks,
    closeTimeout: closeTimeoutMs,
    verifyClient: (info, done) => {
      if (countUnauthorized(wss.clients) < maxUnauthorizedConnections) return done(true)
      logger.writeWarn(component, 'connection-refused', { message: 'Too many connections without a valid token' })
      done(false, 503)
    }
  })
  wss.on('connection', (ws) => onConnection(ws, validator))
}


// A connection counts until it has closed and its tokens have been checked, even if its session has stopped
function countUnauthorized (clients) {
  let count = 0
  for (const ws of clients) {
    if (!ws.logSession?.authorized) count++
  }
  for (const { ws } of authorizingSessions) {
    if (!clients.has(ws)) count++
  }
  return count
}

function onConnection (ws, validator) {
  const clientAddr = `${ws._socket.remoteAddress}:${ws._socket.remotePort}`;
  const logSession = new LogSession(ws, validator);
  ws.logSession = logSession;
  logger.writeInfo(component, 'connection', {source: clientAddr, sessionId: logSession.sessionId, message: 'New log socket connection'});
  logSession.start();
}


module.exports = { setupLogSocket }
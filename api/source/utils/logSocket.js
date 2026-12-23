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
    this.unauthorizedTimeoutMs = 10000
    this.pingIntervalMs = 30000
  }

  start = () => {
    logger.writeInfo(component, 'session-start', { sessionId: this.sessionId, message: 'Session started' });
    this.ws.on('message', this.onSocketMessage);
    this.ws.on('close', this.stop);
    this.ws.on('pong', this.onSocketPong);
    this.startHeartbeat();
    this.sendUnauthorized();
  }

  stop = () => {
    this.stopped = true;
    this.sendClose('Session ending');
    this.disableLogForwarding();
    this.stopHeartbeat();

    this.ws.off('message', this.onSocketMessage);
    this.ws.off('close', this.stop);
    this.ws.off('pong', this.onSocketPong);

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
      logger.writeInfo(component, 'ping-sent', { sessionId: this.sessionId });
    } catch {
      // Ignore ping errors
    }
  }

  onSocketPong = () => {
    // Pong received, connection is alive
    logger.writeInfo(component, 'pong-received', { sessionId: this.sessionId });
  }

  onSocketMessage = (message) => {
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
      this.sendError('Message validation failed: ' + e.message);
      return;
    }
      if (msgObj.type === 'authorize' && (typeof msgObj.data?.token === 'string')) {
        const loggedMessage = this.deepClone(msgObj);
        // Log the claims of the token. A token that does not decode is logged only as present.
        loggedMessage.data.token = this.decodeToken(msgObj.data.token) || true;
        logger.writeInfo(component, 'message-receive', { sessionId: this.sessionId, ...loggedMessage });
      } else {
        logger.writeInfo(component, 'message-receive', { sessionId: this.sessionId, ...msgObj });
      }
    switch (msgObj.type) {
      case 'authorize':
        this.onAuthorize(msgObj.data);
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

  onAuthorize = async (authData) => {
    // Validate token (format and expiration)
    try {
      // Accept JWTs: decode and check exp
      const decoded = auth.decodeToken(authData.token);
      
      // Mock a bad token for testing
      // decoded.header.kid = 'xxx-bad-kid-xxx';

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
      this.sendAuthorized();
    } catch (e) {
      this.authorized = false;
      this.disableLogForwarding();
      logger.writeWarn(component, 'authorize-failed', { sessionId: this.sessionId, message: e.message });
      this.sendUnauthorized('Authorization failed: ' + e.detail || e.message);
      return;
    }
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
  const wss = new WebSocket.Server({ server, path: socketPath })
  wss.on('connection', (ws) => onConnection(ws, validator))
}


function onConnection (ws, validator) {
  const clientAddr = `${ws._socket.remoteAddress}:${ws._socket.remotePort}`;
  const logSession = new LogSession(ws, validator);
  logger.writeInfo(component, 'connection', {source: clientAddr, sessionId: logSession.sessionId, message: 'New log socket connection'});
  logSession.start();
}


module.exports = { setupLogSocket }
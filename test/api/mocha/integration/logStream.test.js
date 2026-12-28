
import MockOidc from '../../../utils/mockOidc.js'
import WebSocket from 'ws';
import { expect } from 'chai'
import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'

const oidc = new MockOidc({ keyCount: 0, includeInsecureKid: true })

describe('LogStream authorization', async function () {
  this.timeout(5000)

  it('should ask for a token on socket connection', async function () {
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');
    socket.ws.close();
  });

  it('should close connection after timeout if no token is provided', async function () {
    this.timeout(40000);
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 15000)); // wait for timeout (10s + buffer)
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[0]).to.have.property('type', 'authorize');
    expect(socket.messages[1]).to.have.property('type', 'close');
    expect(socket.ws.readyState).to.equal(WebSocket.CLOSED);
  });

  it('should accept a valid token', async function () {
    const socket = await openSocket();
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');

    const token = oidc.getToken({ sub: 'test-user', privileges: ['admin'] })
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }));
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'authorize');
    expect(socket.messages[1].data).to.have.property('state', 'authorized');
    socket.ws.close();
  });

  it('should reject an expired token', async function () {
    this.timeout(60000);
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');

    const token = oidc.getToken({ sub: 'test-user', privileges: ['admin'], expiresIn: -10 })
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }));
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'authorize');
    expect(socket.messages[1].data).to.have.property('state', 'unauthorized');
    expect(socket.messages[1].data).to.have.property('reason').that.includes('jwt expired');
    socket.ws.close();
  });

  it('should reject a token without admin role', async function () {
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');

    const token = oidc.getToken({ sub: 'test-user', privileges: [] })
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }));
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'authorize');
    expect(socket.messages[1].data).to.have.property('state', 'unauthorized');
    expect(socket.messages[1].data).to.have.property('reason').that.includes('Authorization failed');
    socket.ws.close();
  });

  it('should reject a malformed token', async function () {
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');

    const token = 'malformed.token.value'
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }));
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'authorize');
    expect(socket.messages[1].data).to.have.property('state', 'unauthorized');
    expect(socket.messages[1].data).to.have.property('reason').that.includes('Authorization failed');
    socket.ws.close();
  });
  
  it('should reject an empty token', async function () {
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token: '' } }));
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'authorize');
    expect(socket.messages[1].data).to.have.property('state', 'unauthorized');
    expect(socket.messages[1].data).to.have.property('reason').that.includes('Authorization failed');
    socket.ws.close();
  });

  it('should reject an invalid message without token', async function () {
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { } }));
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'error');
    expect(socket.messages[1].data).to.match(/^Message validation failed/);
    socket.ws.close();
  });

  it('should close the connection if a message without a token is over 64 KiB', async function () {
    const socket = await openSocket()
    const closed = new Promise(resolve => socket.ws.on('close', resolve))
    socket.ws.send('a'.repeat(64 * 1024 + 1));
    const code = await Promise.race([closed, utils.wait(2000)])
    expect(code).to.equal(1009);
  });

  it('should error when token expires', async function () {
    this.timeout(10000);
    const socket = await openSocket()
    await new Promise(r => setTimeout(r, 500)); // wait for socket to be ready
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');

    // exp has one-second resolution (exp = floor(now) + expiresIn), so expiresIn: 2 guarantees at least 1s of validity
    const token = oidc.getToken({ sub: 'test-user', privileges: ['admin'], expiresIn: 2 })
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }));
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'authorize');
    expect(socket.messages[1].data).to.have.property('state', 'authorized');

    // wait for token to expire
    for (let i = 0; i < 30 && socket.messages.length < 3; i++) {
      await new Promise(r => setTimeout(r, 100));
    }
    expect(socket.messages).to.have.lengthOf(3);
    expect(socket.messages[2]).to.have.property('type', 'authorize');
    expect(socket.messages[2].data).to.have.property('state', 'unauthorized');
    expect(socket.messages[2].data).to.have.property('reason', 'jwt expired');
    socket.ws.close();
  });
  
  it('should stream log messages until token expires', async function () {
    this.timeout(10000);
    const socket = await openSocket();
    await new Promise(r => setTimeout(r, 500));
    expect(socket.messages).to.have.lengthOf(1);
    expect(socket.messages[0]).to.have.property('type', 'authorize');

    // Short-lived token (2s)
    const token = oidc.getToken({ sub: 'test-user', privileges: ['admin'], expiresIn: 5 });
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }));
    await new Promise(r => setTimeout(r, 300));
    expect(socket.messages).to.have.lengthOf(2);
    expect(socket.messages[1]).to.have.property('type', 'authorize');
    expect(socket.messages[1].data).to.have.property('state', 'authorized');

    // Start log stream
    socket.ws.send(JSON.stringify({ type: 'command', data: { command: 'stream-start' } }));
    await new Promise(r => setTimeout(r, 200));

    // Wait for log message to be received
    let logReceived = false;
    for (let i = 0; i < 10; i++) {
      if (socket.messages.some(m => m.type === 'log')) {
        logReceived = true;
        break;
      }
      await new Promise(r => setTimeout(r, 100));
    }
    expect(logReceived, 'Log message should be received').to.be.true;

    // Wait for token to expire and unauthorized message
    let unauthorizedReceived = false;
    for (let i = 0; i < 20; i++) {
      if (socket.messages.some(m => m.type === 'authorize' && m.data && m.data.state === 'unauthorized')) {
        unauthorizedReceived = true;
        break;
      }
      await new Promise(r => setTimeout(r, 200));
    }
    expect(unauthorizedReceived, 'Should receive unauthorized after token expires').to.be.true;

    // After unauthorized, further logs should not be received
    // const logCountBefore = socket.messages.filter(m => m.type === 'log').length;
    // await utils.executeRequest(`${config.baseUrl}/op/configuration`, 'GET', token);
    // await new Promise(r => setTimeout(r, 500));
    // const logCountAfter = socket.messages.filter(m => m.type === 'log').length;
    // expect(logCountAfter).to.equal(logCountBefore);

    socket.ws.close();
  });
});

describe('LogStream user status', function () {
  this.timeout(50000)
  const username = 'logstream-admin'
  const getToken = (options = {}) => oidc.getToken({ username, privileges: ['admin'], ...options })
  let userId

  async function setStatus(status) {
    const res = await utils.executeRequest(`${config.baseUrl}/users/${userId}?elevate=true`, 'PATCH', config.adminToken, { status })
    expect(res.status).to.equal(200)
    expect(res.body.status).to.equal(status)
  }

  // Resolves with the first message that matches, or undefined after the timeout
  async function waitForMessage(socket, predicate, timeoutMs = 2000) {
    const end = Date.now() + timeoutMs
    while (Date.now() < end) {
      const message = socket.messages.find(predicate)
      if (message) return message
      await utils.wait(50)
    }
  }
  const isRefusal = m => m.type === 'authorize' && m.data.state === 'unauthorized' && !!m.data.reason
  const isAuthorized = m => m.type === 'authorize' && m.data.state === 'authorized'

  async function openStream(token) {
    const socket = await openSocket()
    socket.ws.on('close', (code) => { socket.closeCode = code })
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }))
    expect(await waitForMessage(socket, isAuthorized), 'authorized message').to.exist
    socket.ws.send(JSON.stringify({ type: 'command', data: { command: 'stream-start' } }))
    expect(await waitForMessage(socket, m => m.type === 'info'), 'command response').to.exist
    return socket
  }

  // Makes an elevated request and resolves true if the socket is sent its log record
  async function receivesElevatedRequest(socket) {
    socket.messages.length = 0
    await utils.executeRequest(`${config.baseUrl}/users?elevate=true`, 'GET', config.adminToken)
    const record = await waitForMessage(socket, m => m.type === 'log' && JSON.stringify(m).includes('/api/users?elevate=true'), 1000)
    return !!record
  }

  async function expectRefused(token, reason) {
    const socket = await openSocket()
    socket.ws.on('close', (code) => { socket.closeCode = code })
    socket.ws.send(JSON.stringify({ type: 'authorize', data: { token } }))
    const refusal = await waitForMessage(socket, isRefusal)
    await utils.wait(200)
    expect(socket.messages.some(isAuthorized), 'authorized message').to.be.false
    expect(refusal?.data.reason).to.equal(reason)
    expect(socket.closeCode).to.equal(4001)
  }

  before(async function () {
    await utils.loadAppData()
    const user = await utils.createUser({ username, collectionGrants: [] })
    userId = user.userId
  })

  beforeEach(async function () {
    await setStatus('available')
  })

  after(async function () {
    await utils.loadAppData()
  })

  it('should refuse a user who is unavailable', async function () {
    await setStatus('unavailable')
    await expectRefused(getToken(), 'Authorization failed: User status is "unavailable".')
  })

  it('should refuse a token without a username', async function () {
    await expectRefused(getToken({ username: '', name: 'none' }), 'Authorization failed: No token claim mappable to username found')
  })

  it('should stop an open stream only for a user who becomes unavailable', async function () {
    const socket = await openStream(getToken())
    const otherSocket = await openStream(getToken({ username: 'admin' }))
    expect(await receivesElevatedRequest(socket), 'record while available').to.be.true

    socket.messages.length = 0
    await setStatus('unavailable')
    const refusal = await waitForMessage(socket, isRefusal, 35000)
    expect(refusal?.data.reason).to.equal('Authorization failed: User status is "unavailable".')
    await utils.wait(200)
    expect(socket.closeCode).to.equal(4001)

    expect(await receivesElevatedRequest(socket), 'record while unavailable').to.be.false
    expect(await receivesElevatedRequest(otherSocket), 'record of the other admin').to.be.true
    otherSocket.ws.close()
  })

  it('should accept a user who is available again', async function () {
    await setStatus('unavailable')
    await setStatus('available')
    const socket = await openStream(getToken())
    expect(await receivesElevatedRequest(socket)).to.be.true
    socket.ws.close()
  })
})


async function openSocket() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${new URL(config.baseUrl).host}/socket/log-socket`)
    const resolution = {
      ws,
      messages: [],
    }
    ws.on('message', function incoming(data) {
      const msg = JSON.parse(data)
      resolution.messages.push(msg)
    });
    ws.on('error', function error(err) {
      reject(err instanceof Error ? err : new Error(err))
    });
    ws.on('open', function open() {
      resolve(resolution)
    });
  })
}


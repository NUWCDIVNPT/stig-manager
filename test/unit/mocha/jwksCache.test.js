import { expect } from 'chai'
import crypto from 'node:crypto'
import http from 'node:http'
import { once } from 'node:events'
import JWKSCache from '../../../api/source/utils/jwksCache.js'

const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'known', use: 'sig' }] }
const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

describe('JWKSCache', function () {
  const caches = []

  // Creates a cache whose JWKS requests call respond() instead of using the network
  function createCache(options, respond = async () => jwks) {
    const cache = new JWKSCache({ jwksUri: 'http://localhost/jwks', ...options })
    cache.requestCount = 0
    cache.request = () => {
      cache.requestCount++
      return respond()
    }
    caches.push(cache)
    return cache
  }

  afterEach(function () {
    for (const cache of caches.splice(0)) {
      clearTimeout(cache.refreshTimeoutId)
      clearTimeout(cache.staleTimeoutId)
    }
  })

  describe('unknown kids', function () {
    it('remembers an unknown kid, apart from the signing keys', async function () {
      const cache = createCache()
      cache.addUnknownKid('unknown1')
      await cache.refreshCache(false)
      expect(cache.isUnknownKid('unknown1')).to.equal(true)
      expect(cache.isUnknownKid('unknown2')).to.equal(false)
      expect(cache.getKey('unknown1')).to.equal(null)
      expect(cache.getKids()).to.deep.equal(['known'])
    })

    it('limits their number by dropping the oldest', function () {
      const cache = createCache({ maxUnknownKids: 3 })
      for (const kid of ['a', 'b', 'c', 'a', 'd']) cache.addUnknownKid(kid)
      expect([...cache.unknownKids.keys()]).to.deep.equal(['c', 'a', 'd'])
    })

    it('forgets them after cacheMaxAge', async function () {
      const cache = createCache({ cacheMaxAge: 100 })
      cache.addUnknownKid('unknown1')
      await wait(120)
      expect(cache.isUnknownKid('unknown1')).to.equal(false)
      await cache.refreshCache(false)
      expect(cache.unknownKids.size).to.equal(0)
    })
  })

  describe('refreshes at the same time', function () {
    const refresh = (cache, count) => Promise.all(Array.from({ length: count }, () => cache.refreshCache(false)))

    it('share one request and its result, and leave no listeners', async function () {
      let available = true
      const cache = createCache({}, async () => {
        if (!available) throw new Error('unavailable')
        return jwks
      })
      expect(new Set(await refresh(cache, 100))).to.deep.equal(new Set([true]))
      expect(cache.requestCount).to.equal(1)
      expect(cache.eventNames()).to.deep.equal([])

      available = false
      expect(new Set(await refresh(cache, 100))).to.deep.equal(new Set([false]))
      expect(cache.requestCount).to.equal(2)
      expect(cache.eventNames()).to.deep.equal([])

      available = true
      expect(await cache.refreshCache(false)).to.equal(true)
      expect(cache.requestCount).to.equal(3)
    })
  })

  describe('an answer that is cut off', function () {
    it('fails the refresh, and the next refresh works', async function () {
      let complete = false
      const server = http.createServer((req, res) => {
        const body = JSON.stringify(jwks)
        res.writeHead(200, { 'Content-Length': body.length })
        if (complete) return res.end(body)
        res.write(body.slice(0, 20), () => setTimeout(() => res.destroy(), 20))
      })
      server.listen(0, '127.0.0.1')
      await once(server, 'listening')
      try {
        const cache = new JWKSCache({ jwksUri: `http://127.0.0.1:${server.address().port}/jwks` })
        caches.push(cache)
        const result = await Promise.race([cache.refreshCache(false), wait(1000).then(() => 'no result')])
        expect(result).to.equal(false)
        complete = true
        expect(await cache.refreshCache(false)).to.equal(true)
        expect(cache.getKids()).to.deep.equal(['known'])
      }
      finally {
        server.closeAllConnections()
        server.close()
      }
    })
  })

  describe('scheduled refresh', function () {
    it('still runs after an on-demand refresh fails', async function () {
      let available = true
      const cache = createCache({ cacheMaxAge: 400 }, async () => {
        if (!available) throw new Error('unavailable')
        return jwks
      })
      let staleCount = 0
      cache.on('cacheStale', () => staleCount++)

      expect(await cache.refreshCache(false)).to.equal(true)
      available = false
      expect(await cache.refreshCache(false)).to.equal(false)
      available = true
      expect(cache.requestCount).to.equal(2)

      await wait(500)
      expect(cache.requestCount).to.be.greaterThan(2)
      expect(staleCount).to.equal(0)
      expect(cache.getKey('known')).to.not.equal(null)
    })

    it('is scheduled once when refreshes run at the same time', async function () {
      const cache = createCache({ cacheMaxAge: 400 })
      await Promise.all([cache.refreshCache(false), cache.refreshCache(false), cache.refreshCache(false)])
      expect(cache.requestCount).to.equal(1)
      await wait(300)
      expect(cache.requestCount).to.equal(2)
    })
  })
})

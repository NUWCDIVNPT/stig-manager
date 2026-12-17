import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchStartupUser } from './startupUser.js'

function respondWith(body, init) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(body, init)))
}

const load = () => fetchStartupUser('/api', 'my-token')

describe('fetchStartupUser', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the user with Collection grants sorted by name', async () => {
    const grant = name => ({ collection: { name } })
    respondWith(JSON.stringify({ username: 'admin', collectionGrants: [grant('b'), grant('a')] }))

    const user = await load()

    expect(user.collectionGrants.map(g => g.collection.name)).toEqual(['a', 'b'])
    expect(fetch).toHaveBeenCalledWith('/api/user?projection=webPreferences', {
      headers: { Authorization: 'Bearer my-token' },
    })
  })

  it('reports the API\'s reason', async () => {
    respondWith(JSON.stringify({ error: 'User status is "unavailable".' }), { status: 403 })
    await expect(load()).rejects.toThrow(/^Could not load your user profile \(403\): User status is "unavailable"\.$/)
  })

  it('adds the API\'s detail when it is text', async () => {
    respondWith(JSON.stringify({ error: 'Request not authorized.', detail: 'Token is not valid JWT' }), { status: 401 })
    await expect(load()).rejects.toThrow('(401): Request not authorized. Token is not valid JWT')
  })

  it('reports only the status when the response is not from the API', async () => {
    respondWith('<html>Bad Gateway</html>', { status: 502 })
    await expect(load()).rejects.toThrow(/^Could not load your user profile \(502\)$/)
  })
})

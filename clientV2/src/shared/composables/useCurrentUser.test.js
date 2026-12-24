import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useGlobalAppStore } from '../stores/globalAppStore.js'
import { useCurrentUser } from './useCurrentUser.js'
import { useGlobalError } from './useGlobalError.js'

const mockFetchCurrentUser = vi.fn()
vi.mock('../api/userApi.js', () => ({
  fetchCurrentUser: (...args) => mockFetchCurrentUser(...args),
}))

const store = useGlobalAppStore()
const { error, clearError } = useGlobalError()
const oldUser = { userId: '1', collectionGrants: [] }

beforeEach(() => {
  mockFetchCurrentUser.mockReset()
  clearError()
  store.setUser(oldUser)
})

afterEach(() => {
  store.setUser(null)
})

describe('useCurrentUser', () => {
  it('loadUser throws a failed fetch and keeps the old user', async () => {
    mockFetchCurrentUser.mockRejectedValue(new Error('HTTP 500'))

    await expect(useCurrentUser().loadUser()).rejects.toThrow('HTTP 500')

    expect(store.user).toEqual(oldUser)
    expect(error.value).toBeNull()
  })

  it('refreshUser reports a failed fetch without throwing', async () => {
    mockFetchCurrentUser.mockRejectedValue(new Error('HTTP 500'))

    await expect(useCurrentUser().refreshUser()).resolves.toBeUndefined()

    expect(error.value?.message).toBe('HTTP 500')
    expect(store.user).toEqual(oldUser)
  })

  it('refreshUser stores the fetched user', async () => {
    const fresh = { userId: '1', collectionGrants: [{ collection: { collectionId: '7' }, roleId: 1 }] }
    mockFetchCurrentUser.mockResolvedValue(fresh)

    await useCurrentUser().refreshUser()

    expect(store.user).toEqual(fresh)
    expect(error.value).toBeNull()
  })
})

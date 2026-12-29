import { computed } from 'vue'
import { fetchCurrentUser } from '../api/userApi.js'
import { useGlobalAppStore } from '../stores/globalAppStore.js'
import { useGlobalError } from './useGlobalError.js'

export function useCurrentUser() {
  const appStore = useGlobalAppStore()
  const { triggerError } = useGlobalError()

  const user = computed(() => appStore.user)

  const isAdmin = computed(() => !!user.value?.privileges?.admin)

  const canCreateCollection = computed(() => !!user.value?.privileges?.create_collection)

  function getCollectionGrant(collectionId) {
    if (!user.value?.collectionGrants || !collectionId) {
      return null
    }
    const id = String(collectionId)
    return user.value.collectionGrants.find(
      // eslint-disable-next-line antfu/consistent-list-newline
      g => String(g.collection.collectionId) === id) ?? null
  }

  function hasCollectionAccess(collectionId) {
    return getCollectionGrant(collectionId) !== null
  }

  function getCollectionRoleId(collectionId) {
    const grant = getCollectionGrant(collectionId)
    return grant?.roleId ?? null
  }

  // Refetch the current user so grant-derived state (nav rail, breadcrumb, access checks) stays fresh
  async function loadUser() {
    appStore.setUser(await fetchCurrentUser())
  }

  // After a save that changed grants or Collection names: report a failure, don't throw, since the save worked
  async function refreshUser() {
    try {
      await loadUser()
    }
    catch (err) {
      triggerError(err)
    }
  }

  return {
    user,
    isAdmin,
    canCreateCollection,
    getCollectionGrant,
    hasCollectionAccess,
    getCollectionRoleId,
    loadUser,
    refreshUser,
  }
}

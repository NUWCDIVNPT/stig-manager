// The API's reason for a failed request. A proxy's error page has none.
async function errorReason(response) {
  const body = await response.json().catch(() => null)
  return [body?.error, body?.detail].filter(part => typeof part === 'string').join(' ')
}

/**
 * Loads the signed-in user before the app starts, with Collection grants sorted by name.
 * Its error message is shown on the loading screen.
 */
export async function fetchStartupUser(apiBase, token) {
  const response = await fetch(`${apiBase}/user?projection=webPreferences`, {
    headers: {
      Authorization: `Bearer ${token}`,
    },
  })
  if (!response.ok) {
    const reason = await errorReason(response)
    throw new Error(`Could not load your user profile (${response.status})${reason && `: ${reason}`}`)
  }
  const user = await response.json()
  user.collectionGrants.sort((a, b) => {
    const nameA = a.collection.name
    const nameB = b.collection.name
    if (nameA < nameB) {
      return -1
    }
    if (nameA > nameB) {
      return 1
    }
    return 0
  })

  return user
}

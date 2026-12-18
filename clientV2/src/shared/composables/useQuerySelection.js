import { ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'

// Writes in the same update (e.g. a tab clearing two keys) must build on each other, not on the not-yet-updated route.
// Only for that update: a later write starts from the URL again, so another navigation's query isn't overwritten.
const pendingQuery = new WeakMap()

function writeQueryKey(router, route, key, value) {
  const pending = pendingQuery.get(router)
  const base = pending && pending.path === route.path ? pending.query : route.query
  if ((base[key] ?? null) === value) {
    return
  }
  const query = { ...base }
  if (value === null) {
    delete query[key]
  }
  else {
    query[key] = value
  }
  const entry = { path: route.path, query }
  pendingQuery.set(router, entry)
  queueMicrotask(() => {
    if (pendingQuery.get(router) === entry) {
      pendingQuery.delete(router)
    }
  })
  router.replace({ query, hash: route.hash })
}

// A selection kept in one URL query key (replace, no history entry), so Back, reload and links restore it.
// Writes only while its own route (or one of `routes`, for a view reused across them) is current, since hidden tabs stay mounted.
// linkable: a link from another tab may set the key (e.g. a grid row's graph icon opening the Timeline), so on
// return to a hidden tab a value in the URL wins over the one shown. Only for keys that don't change while hidden.
export function useQuerySelection(key, { routes, linkable = false } = {}) {
  const route = useRoute()
  const router = useRouter()
  const ownRoutes = routes ?? [route.name]
  const isOwn = name => ownRoutes.includes(name)
  const readUrl = () => (typeof route.query[key] === 'string' && route.query[key]) || null
  const toQueryValue = value => (value == null ? null : String(value))

  const selected = ref(readUrl())

  watch(selected, (value) => {
    if (isOwn(route.name)) {
      writeQueryKey(router, route, key, toQueryValue(value))
    }
  })

  // Returning to a hidden tab (unless a linkable key arrives with a value), or a link to the same page that leaves
  // the key out (the collection breadcrumb, a Recent view): the URL catches up with what is shown.
  // Any other URL change while on this route (Back/Forward, links, another collection): the selection follows the URL.
  watch(() => [route.name, route.path, readUrl()], ([name, path, urlValue], [prevName, prevPath]) => {
    if (!isOwn(name)) {
      return
    }
    const returning = !isOwn(prevName) && !(linkable && urlValue !== null)
    if (returning || (urlValue === null && path === prevPath)) {
      writeQueryKey(router, route, key, toQueryValue(selected.value))
    }
    else if (urlValue !== toQueryValue(selected.value)) {
      selected.value = urlValue
    }
  })

  return selected
}

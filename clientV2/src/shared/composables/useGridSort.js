import { computed, reactive, shallowRef, toValue } from 'vue'

// Sort of grids given a stateKey, so it comes back when the grid remounts. In memory for the session.
const remembered = reactive(new Map()) // stateKey → { field, order }

// Test reset
export function forgetGridSorts() {
  remembered.clear()
}

/**
 * One DataTable's sort, bound with v-model:sort-field and v-model:sort-order. The default applies
 * until the user sorts.
 *
 * @param {import('vue').MaybeRefOrGetter<string|null>} stateKey remembers the sort under this key (the grid's
 *   useGridSearch key); null remembers nothing
 * @param {object} [defaults]
 * @param {import('vue').MaybeRefOrGetter<string|Function|null>} [defaults.field]
 * @param {import('vue').MaybeRefOrGetter<number>} [defaults.order]
 */
export function useGridSort(stateKey, { field = null, order = 1 } = {}) {
  const local = shallowRef(null)
  const current = () => {
    const key = toValue(stateKey)
    return (key ? remembered.get(key) : local.value) ?? { field: toValue(field), order: toValue(order) }
  }
  function save(change) {
    const next = { ...current(), ...change }
    const key = toValue(stateKey)
    if (key) {
      remembered.set(key, next)
    }
    else {
      local.value = next
    }
  }

  const sortField = computed({
    get: () => current().field,
    set: value => save({ field: value }),
  })
  const sortOrder = computed({
    get: () => current().order,
    set: value => save({ order: value }),
  })

  return { sortField, sortOrder }
}

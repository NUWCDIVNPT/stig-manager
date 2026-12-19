import { computed } from 'vue'

// Tracks a Timeline view's ad-hoc ("+ Add a chart") metric selections.
//
//   metrics     — the catalog this view can draw from (see lib/metricCatalog.js)
//   excludeKeys — metric keys already shown as fixed charts, kept out of the
//                 pulldown so the user cannot add an exact duplicate
//
//   addedKeys   — ref holding the added metric keys (the one from
//                 useViewChoices, so the selection outlives the view)
//
// Returns the added metrics (in add order), the metrics still available to add,
// and add/remove actions.
export function useCustomCharts(metrics, excludeKeys, addedKeys) {
  const excluded = new Set(excludeKeys)

  const addedMetrics = computed(() =>
    addedKeys.value.map(k => metrics.find(m => m.key === k)).filter(Boolean),
  )

  const addableMetrics = computed(() =>
    metrics.filter(m => !excluded.has(m.key) && !addedKeys.value.includes(m.key)),
  )

  function add(key) {
    if (key && !addedKeys.value.includes(key)) {
      addedKeys.value = [...addedKeys.value, key]
    }
  }
  function remove(key) {
    addedKeys.value = addedKeys.value.filter(k => k !== key)
  }

  return { addedMetrics, addableMetrics, add, remove }
}

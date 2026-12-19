import { computed } from 'vue'

// Per-chart build results keyed by chart key, one computed per chart. Each
// chart's lines depend only on its own inputs (its metric, its mode) plus the
// shared rows, so a mode toggle on one chart, or adding another, rebuilds that
// chart alone: every other chart keeps the same dataset reference and its
// canvas is not re-created. A single computed over every chart would hand each
// card a fresh array on any change and re-init every chart.
//
//   chartsRef — computed [{ key, ... }] of the charts to build
//   build     — chart => the value to cache for it (datasets, legend, ...)
//
// A chart descriptor is static for its key, so the first one seen is kept.
export function useChartsByKey(chartsRef, build) {
  const cache = new Map()
  function entry(chart) {
    let c = cache.get(chart.key)
    if (!c) {
      c = computed(() => build(chart))
      cache.set(chart.key, c)
    }
    return c
  }
  return computed(() => new Map(chartsRef.value.map(c => [c.key, entry(c).value])))
}

import { computed, ref, watch } from 'vue'
import { fieldMatches } from '../../../shared/lib/searchUtils.js'

// Selection state behind the per-STIG chart side panel: which
// group lines are hidden, the panel's search/sort/select-all, and the initial
// selection (graph-icon focus, or default top-N).
//
//   groups            — computed [{ key, label, rows }] for the active range
//   focusKey          — () => key to isolate on entry (graph-icon link), or null
//   hiddenKeys        — ref holding the hidden keys as an array, null until a
//                       selection exists (the one from useViewChoices, so the
//                       selection outlives the view). Keys absent from the
//                       active range are kept, inert, so the choice is
//                       remembered if they reappear (e.g. a wider range).
//   sortValue         — g => number ranking groups (panel order + default top-N)
//   maxDefaultVisible — open with at most this many groups selected
//   onUserChange      — called when the user changes the selection in the
//                       panel. The parent drops the focus then: the view is
//                       no longer that one group, and a focus left in place
//                       would isolate it again on the next remount.
export function useGroupSelection({ groups, focusKey, hiddenKeys = ref(null), sortValue, maxDefaultVisible, onUserChange }) {
  // The panel checkboxes drive the hidden keys; hidden groups drop out of
  // every chart at once.
  const hiddenSet = computed(() => new Set(hiddenKeys.value ?? []))
  const visibleGroups = computed(() => groups.value.filter(g => !hiddenSet.value.has(g.key)))

  function isHidden(key) {
    return hiddenSet.value.has(key)
  }
  function toggle(key) {
    const next = new Set(hiddenSet.value)
    if (next.has(key)) {
      next.delete(key)
    }
    else { next.add(key) }
    hiddenKeys.value = [...next]
    onUserChange?.()
  }

  // Initial selection, applied once the data arrives. A graph-icon focus
  // isolates that group; otherwise show all when the set is small, else the
  // top-N by sortValue so a group-heavy Collection opens readable instead of
  // as a wall of lines. Applied once (per focus value, and only while no
  // selection exists) so a later range change — which rebuilds `groups` —
  // does not clobber the user's manual selection.
  let appliedFocus = null
  watch([focusKey, groups], ([fk, gs]) => {
    if (!fk) {
      // Dropped: the same group can be focused again later.
      appliedFocus = null
    }
    if (!gs.length) {
      return
    }
    if (fk && gs.some(g => g.key === fk) && appliedFocus !== fk) {
      hiddenKeys.value = gs.filter(g => g.key !== fk).map(g => g.key)
      appliedFocus = fk
      return
    }
    if (hiddenKeys.value != null) {
      return
    }
    if (gs.length > maxDefaultVisible) {
      const keep = new Set(
        [...gs].sort((a, b) => sortValue(b) - sortValue(a)).slice(0, maxDefaultVisible).map(g => g.key),
      )
      hiddenKeys.value = gs.filter(g => !keep.has(g.key)).map(g => g.key)
    }
    else {
      hiddenKeys.value = []
    }
  }, { immediate: true })

  // --- Panel search, sort, select-all ---
  const search = ref('')
  const panelRows = computed(() => {
    const term = search.value.trim().toLowerCase()
    const rows = term
      ? groups.value.filter(g => fieldMatches(g.label, term))
      : groups.value.slice()
    // Largest first so the most consequential groups sit at the top.
    return rows.sort((a, b) => sortValue(b) - sortValue(a) || (a.label || '').localeCompare(b.label || ''))
  })

  const filteredVisibleCount = computed(() => panelRows.value.filter(g => !isHidden(g.key)).length)
  const allFilteredVisible = computed(() => panelRows.value.length > 0 && filteredVisibleCount.value === panelRows.value.length)
  const someFilteredVisible = computed(() => filteredVisibleCount.value > 0 && !allFilteredVisible.value)
  function toggleAllFiltered() {
    const next = new Set(hiddenSet.value)
    const hideAll = allFilteredVisible.value
    for (const g of panelRows.value) {
      if (hideAll) {
        next.add(g.key)
      }
      else { next.delete(g.key) }
    }
    hiddenKeys.value = [...next]
    onUserChange?.()
  }

  const defaultCapped = computed(() => groups.value.length > maxDefaultVisible)

  return {
    visibleGroups,
    isHidden,
    toggle,
    search,
    panelRows,
    allFilteredVisible,
    someFilteredVisible,
    toggleAllFiltered,
    defaultCapped,
  }
}

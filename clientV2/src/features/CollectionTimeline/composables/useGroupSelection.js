import { computed, ref, watch } from 'vue'
import { fieldMatches } from '../../../shared/lib/searchUtils.js'

// Selection state behind the per-STIG chart side panel: which group lines are
// plotted, and the panel's search/sort/select-all.
//
// A group is plotted when the user checked it, not plotted when the user
// unchecked it, and otherwise follows the default: every assigned group when
// they fit under maxDefaultVisible, else the largest maxDefaultVisible of them
// by sortValue, so a group-heavy Collection opens readable instead of as a
// wall of lines. Only the user's own choices are held. The default is worked
// out from the groups on hand, so it follows a change of range or Label filter.
//
//   groups            — computed [{ key, label, rows, removed }] for the active
//                       range. A `removed` group has history in the range but is
//                       no longer assigned: it is never part of the default or
//                       of select-all, and is plotted only when the user checks it.
//   focusKey          — () => key to isolate (graph-icon link), or null. While
//                       it names a group on hand, only that group is plotted.
//   shownKeys         — ref holding the keys the user checked, as an array
//   hiddenKeys        — ref holding the keys the user unchecked, as an array
//                       (both from useViewChoices, so the choices outlive the
//                       view). Keys absent from the active range are kept,
//                       inert, so a choice is remembered if its group reappears
//                       (e.g. a wider range).
//   sortValue         — g => number ranking groups (panel order + default top-N)
//   maxDefaultVisible — the default plots at most this many groups
//   onUserChange      — called when the user changes the selection in the
//                       panel. The parent drops the focus then: the view is
//                       no longer that one group, and a focus left in place
//                       would isolate it again on the next remount.
export function useGroupSelection({ groups, focusKey, shownKeys = ref([]), hiddenKeys = ref([]), sortValue, maxDefaultVisible, onUserChange }) {
  const shownSet = computed(() => new Set(shownKeys.value))
  const hiddenSet = computed(() => new Set(hiddenKeys.value))

  const assignedGroups = computed(() => groups.value.filter(g => !g.removed))
  const defaultCapped = computed(() => assignedGroups.value.length > maxDefaultVisible)
  const defaultSet = computed(() => {
    const gs = assignedGroups.value
    const plotted = defaultCapped.value
      ? [...gs].sort((a, b) => sortValue(b) - sortValue(a)).slice(0, maxDefaultVisible)
      : gs
    return new Set(plotted.map(g => g.key))
  })

  // The focus in effect. A focus the user has since changed the selection
  // under is spent: it stays spent until the parent drops it, after which the
  // same group can be focused again.
  const spentFocus = ref(null)
  watch(focusKey, (fk) => {
    if (!fk) {
      spentFocus.value = null
    }
  })
  const focused = computed(() => {
    const fk = focusKey()
    return fk && fk !== spentFocus.value && groups.value.some(g => g.key === fk) ? fk : null
  })

  function isVisible(key) {
    if (focused.value) {
      return key === focused.value
    }
    if (hiddenSet.value.has(key)) {
      return false
    }
    return shownSet.value.has(key) || defaultSet.value.has(key)
  }
  const isHidden = key => !isVisible(key)
  const visibleGroups = computed(() => groups.value.filter(g => isVisible(g.key)))

  // The first change under a focus turns the isolation into the user's own
  // choices, so the view stays as it looks once the focus is dropped.
  function keepFocusAsChoices() {
    const fk = focused.value
    if (!fk) {
      return
    }
    shownKeys.value = [fk]
    hiddenKeys.value = groups.value.filter(g => g.key !== fk).map(g => g.key)
    spentFocus.value = fk
  }

  function setVisible(keys, visible) {
    const shown = new Set(shownSet.value)
    const hidden = new Set(hiddenSet.value)
    for (const key of keys) {
      (visible ? shown : hidden).add(key)
      ;(visible ? hidden : shown).delete(key)
    }
    shownKeys.value = [...shown]
    hiddenKeys.value = [...hidden]
  }

  function toggle(key) {
    const visible = !isVisible(key)
    keepFocusAsChoices()
    setVisible([key], visible)
    onUserChange?.()
  }

  // --- Panel search, sort, select-all ---
  const search = ref('')
  function matching(gs) {
    const term = search.value.trim().toLowerCase()
    return term ? gs.filter(g => fieldMatches(g.label, term)) : gs.slice()
  }
  const byLabel = (a, b) => (a.label || '').localeCompare(b.label || '')
  // Assigned groups, largest first so the most consequential sit at the top.
  const panelRows = computed(() =>
    matching(assignedGroups.value).sort((a, b) => sortValue(b) - sortValue(a) || byLabel(a, b)),
  )
  const removedRows = computed(() => matching(groups.value.filter(g => g.removed)).sort(byLabel))

  const filteredVisibleCount = computed(() => panelRows.value.filter(g => isVisible(g.key)).length)
  const allFilteredVisible = computed(() => panelRows.value.length > 0 && filteredVisibleCount.value === panelRows.value.length)
  const someFilteredVisible = computed(() => filteredVisibleCount.value > 0 && !allFilteredVisible.value)
  function toggleAllFiltered() {
    const visible = !allFilteredVisible.value
    const keys = panelRows.value.map(g => g.key)
    keepFocusAsChoices()
    setVisible(keys, visible)
    onUserChange?.()
  }

  return {
    visibleGroups,
    isHidden,
    toggle,
    search,
    panelRows,
    removedRows,
    allFilteredVisible,
    someFilteredVisible,
    toggleAllFiltered,
    defaultCapped,
  }
}

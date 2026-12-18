import { describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import { useGroupSelection } from '../composables/useGroupSelection.js'

// Groups keyed a..e with descending "size" so the default top-N is predictable.
function makeGroups(keys = ['a', 'b', 'c', 'd', 'e']) {
  return keys.map((key, i) => ({ key, label: `STIG ${key.toUpperCase()}`, size: keys.length - i, rows: [] }))
}

function setup({ groups = makeGroups(), focus = null, shown = [], hidden = [], max = 3 } = {}) {
  const groupsRef = ref(groups)
  const focusRef = ref(focus)
  const shownRef = ref(shown)
  const hiddenRef = ref(hidden)
  const onUserChange = vi.fn()
  const sel = useGroupSelection({
    groups: computed(() => groupsRef.value),
    focusKey: () => focusRef.value,
    shownKeys: shownRef,
    hiddenKeys: hiddenRef,
    sortValue: g => g.size,
    maxDefaultVisible: max,
    onUserChange,
  })
  return { sel, groupsRef, focusRef, shownRef, hiddenRef, onUserChange }
}

const visibleKeys = sel => sel.visibleGroups.value.map(g => g.key)

describe('useGroupSelection', () => {
  it('shows every group when the set fits under maxDefaultVisible', () => {
    const { sel } = setup({ groups: makeGroups(['a', 'b']), max: 3 })
    expect(visibleKeys(sel)).toEqual(['a', 'b'])
    expect(sel.defaultCapped.value).toBe(false)
  })

  it('opens with only the top-N by sortValue when the set is larger than the cap', () => {
    const { sel } = setup({ max: 3 })
    expect(visibleKeys(sel)).toEqual(['a', 'b', 'c'])
    expect(sel.isHidden('d')).toBe(true)
    expect(sel.defaultCapped.value).toBe(true)
  })

  it('isolates the focus group on entry and ignores an unknown focus key', () => {
    const { sel } = setup({ focus: 'd' })
    expect(visibleKeys(sel)).toEqual(['d'])

    const unknown = setup({ focus: 'zzz' })
    // Falls through to the default cap rather than hiding everything.
    expect(visibleKeys(unknown.sel)).toEqual(['a', 'b', 'c'])
  })

  it('holds only the choices the user made, and starts from choices already held', () => {
    const { sel, shownRef, hiddenRef } = setup({ max: 3 })
    // The default selection is not a choice.
    expect(shownRef.value).toEqual([])
    expect(hiddenRef.value).toEqual([])

    sel.toggle('a')
    sel.toggle('d')
    expect(hiddenRef.value).toEqual(['a'])
    expect(shownRef.value).toEqual(['d'])

    // A remount (e.g. after a reload) starts from the held choices, including
    // keys that are not present in the current range (kept inert).
    const restored = setup({ shown: ['d'], hidden: ['a', 'gone'], max: 3 })
    expect(visibleKeys(restored.sel)).toEqual(['b', 'c', 'd'])
    expect(restored.sel.isHidden('gone')).toBe(true)
  })

  it('works the default out again when the groups change and the user has made no choice', async () => {
    // A Label filter that leaves two of the smaller groups: both are plotted.
    const narrowed = setup({ max: 3 })
    narrowed.groupsRef.value = makeGroups().slice(3)
    await nextTick()
    expect(visibleKeys(narrowed.sel)).toEqual(['d', 'e'])

    // The filter is cleared: the larger set is capped again.
    const widened = setup({ groups: makeGroups(['a', 'b']), max: 3 })
    widened.groupsRef.value = makeGroups()
    await nextTick()
    expect(visibleKeys(widened.sel)).toEqual(['a', 'b', 'c'])
  })

  it('keeps the choices the user made when the groups change', async () => {
    const { sel, groupsRef } = setup({ max: 3 })
    sel.toggle('b') // unchecked
    sel.toggle('e') // checked
    groupsRef.value = makeGroups().slice(1)
    await nextTick()
    // Default is now b, c, d: b stays unchecked, e stays checked.
    expect(visibleKeys(sel)).toEqual(['c', 'd', 'e'])
  })

  it('leaves a removed group unchecked, outside the default and select-all, until the user checks it', async () => {
    const groups = [...makeGroups(['a', 'b', 'c', 'd']), { key: 'old', label: 'STIG OLD', size: 99, rows: [], removed: true }]
    const { sel } = setup({ groups, max: 3 })
    // The largest group by size, but not part of the default.
    expect(visibleKeys(sel)).toEqual(['a', 'b', 'c'])
    expect(sel.panelRows.value.map(g => g.key)).toEqual(['a', 'b', 'c', 'd'])
    expect(sel.removedRows.value.map(g => g.key)).toEqual(['old'])

    sel.toggleAllFiltered()
    expect(visibleKeys(sel)).toEqual(['a', 'b', 'c', 'd'])
    expect(sel.allFilteredVisible.value).toBe(true)

    sel.toggle('old')
    expect(visibleKeys(sel)).toEqual(['a', 'b', 'c', 'd', 'old'])

    sel.search.value = 'old'
    await nextTick()
    expect(sel.panelRows.value).toEqual([])
    expect(sel.removedRows.value.map(g => g.key)).toEqual(['old'])
  })

  it('does not clobber a manual selection when the groups are rebuilt for a new range', async () => {
    const { sel, groupsRef } = setup({ groups: makeGroups(['a', 'b']), max: 3 })
    sel.toggle('a')
    groupsRef.value = makeGroups(['a', 'b', 'c'])
    await nextTick()
    expect(visibleKeys(sel)).toEqual(['b', 'c'])
  })

  it('reports a panel change by the user, but not the initial focus or default selection', async () => {
    const { sel, onUserChange } = setup({ focus: 'd' })
    await nextTick()
    expect(onUserChange).not.toHaveBeenCalled()

    sel.toggle('a')
    expect(onUserChange).toHaveBeenCalledTimes(1)
    sel.toggleAllFiltered()
    expect(onUserChange).toHaveBeenCalledTimes(2)
  })

  it('restores the selection on a remount once the focus was dropped', () => {
    // First mount: focus on d, then the user adds a; the parent drops the focus.
    const first = setup({ focus: 'd' })
    first.sel.toggle('a')
    const remounted = setup({ focus: null, shown: first.shownRef.value, hidden: first.hiddenRef.value })
    expect(visibleKeys(remounted.sel)).toEqual(['a', 'd'])
  })

  it('isolates the same group again when it is focused anew after the focus was dropped', async () => {
    const { sel, focusRef } = setup({ focus: 'd' })
    sel.toggle('a')
    focusRef.value = null
    await nextTick()
    expect(visibleKeys(sel)).toEqual(['a', 'd'])

    focusRef.value = 'd'
    await nextTick()
    expect(visibleKeys(sel)).toEqual(['d'])
  })

  it('filters panelRows by search and sorts them largest first', async () => {
    const { sel } = setup()
    expect(sel.panelRows.value.map(g => g.key)).toEqual(['a', 'b', 'c', 'd', 'e'])
    sel.search.value = 'stig d'
    await nextTick()
    expect(sel.panelRows.value.map(g => g.key)).toEqual(['d'])
  })

  it('toggleAllFiltered flips only the searched rows and tracks all/some visibility', async () => {
    const { sel } = setup({ max: 3 }) // d, e hidden by default
    expect(sel.allFilteredVisible.value).toBe(false)
    expect(sel.someFilteredVisible.value).toBe(true)

    sel.search.value = 'stig e'
    await nextTick()
    expect(sel.allFilteredVisible.value).toBe(false)
    expect(sel.someFilteredVisible.value).toBe(false)

    sel.toggleAllFiltered() // nothing in the filtered set is visible -> show them
    expect(sel.isHidden('e')).toBe(false)
    expect(sel.isHidden('d')).toBe(true) // untouched: outside the search
    expect(sel.allFilteredVisible.value).toBe(true)

    sel.toggleAllFiltered() // everything in the filtered set is visible -> hide them
    expect(sel.isHidden('e')).toBe(true)

    sel.search.value = ''
    await nextTick()
    sel.toggleAllFiltered() // mixed -> show all
    expect(visibleKeys(sel)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(sel.allFilteredVisible.value).toBe(true)
    expect(sel.someFilteredVisible.value).toBe(false)
  })
})

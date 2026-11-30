import { describe, expect, it } from 'vitest'
import { computed, nextTick, ref, shallowRef } from 'vue'
import { searchFilter } from '../lib/gridSearch.js'
import { forgetGridSearch, useGridSearch } from './useGridSearch.js'

const columns = [
  { field: 'name', header: 'Name', searchText: r => r.name },
  { field: 'os', header: 'OS', searchText: r => r.os },
]
const rows = ref([
  { name: 'web-01', os: 'linux' },
  { name: 'web-02', os: 'windows' },
  { name: 'db-01', os: 'linux' },
])
const names = list => list.map(r => r.name)

describe('useGridSearch', () => {
  it('aNDs the quick search term with the filter rules', () => {
    const s = useGridSearch(rows, columns)
    s.term.value = 'web'
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'web-02'])

    s.filters.value = [searchFilter('os', 'text', { value: 'linux' })]
    expect(names(s.filteredRows.value)).toEqual(['web-01'])
    expect(s.isFiltered.value).toBe(true)
  })

  it('ignores incomplete rules', () => {
    const s = useGridSearch(rows, columns)
    s.filters.value = [searchFilter('os', 'text')]
    expect(s.isFiltered.value).toBe(false)
    expect(names(s.filteredRows.value)).toHaveLength(3)
  })

  it('highlights the term first, then plain include rules for the column', () => {
    const s = useGridSearch(rows, columns)
    s.filters.value = [searchFilter('os', 'text', { value: 'lin' })]
    expect(s.highlightTerm('os')).toBe('lin')
    expect(s.highlightTerm('name')).toBe('')

    s.filters.value = [searchFilter('os', 'text', { value: 'lin', mode: 'notContains' })]
    expect(s.highlightTerm('os')).toBe('')

    s.term.value = 'web'
    expect(s.highlightTerm('os')).toBe('web')
  })

  it('searches a list column by its value names by default', () => {
    const s = useGridSearch([{ name: 'a', labels: [{ name: 'prod' }] }, { name: 'b', labels: [] }], [
      { field: 'labels', header: 'Labels', filterValues: r => r.labels },
    ])
    s.term.value = 'prod'
    expect(names(s.filteredRows.value)).toEqual(['a'])
  })

  it('clears the term and rules', () => {
    const s = useGridSearch(rows, columns)
    s.term.value = 'web'
    s.filters.value = [searchFilter('os', 'text', { value: 'linux' })]
    s.clear()
    expect(names(s.filteredRows.value)).toHaveLength(3)
  })

  it('reads row[field] by default and keeps quickSearch: false columns out of the search box', () => {
    const s = useGridSearch(rows, [
      { field: 'name', header: 'Name' },
      { field: 'os', header: 'OS', filterValues: r => r.os, quickSearch: false },
    ])
    s.term.value = 'linux'
    expect(names(s.filteredRows.value)).toEqual([])
    s.term.value = 'web'
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'web-02'])

    s.term.value = ''
    s.filters.value = [searchFilter('os', 'values', { value: ['linux'] })]
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'db-01'])
  })

  it('drops hidden columns from the search box', () => {
    const visibleFields = ref(new Set(['name']))
    const s = useGridSearch(rows, columns, { visibleFields })
    s.term.value = 'linux'
    expect(names(s.filteredRows.value)).toEqual([])
    visibleFields.value = new Set(['name', 'os'])
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'db-01'])
  })

  it('returns the Filter button columns and list values', () => {
    const s = useGridSearch(rows, [
      { field: 'name', header: 'Name' },
      { field: 'os', header: 'OS', filterValues: r => r.os },
    ])
    expect(s.filterColumns.value.map(c => [c.field, c.header, c.kind])).toEqual([
      ['name', 'Name', 'text'],
      ['os', 'OS', 'values'],
    ])
    expect(s.valueOptions.value.os.map(o => o.value)).toEqual(['linux', 'windows'])
  })

  it('accepts a getter for rows and treats missing rows as empty', () => {
    expect(names(useGridSearch(() => rows.value, columns).filteredRows.value)).toHaveLength(3)
    const s = useGridSearch(() => null, columns)
    expect(s.filteredRows.value).toEqual([])
    s.term.value = 'web'
    expect(s.filteredRows.value).toEqual([])
  })

  it('ignores a whitespace-only term', () => {
    const s = useGridSearch(rows, columns)
    s.term.value = '   '
    expect(s.isFiltered.value).toBe(false)
    expect(s.filteredRows.value).toHaveLength(3)
    expect(s.highlightTerm('name')).toBe('')
  })

  it('highlights any-column rules everywhere, the last rule wins, and list rules never highlight', () => {
    const s = useGridSearch(rows, [...columns, { field: 'tier', header: 'Tier', filterValues: r => r.os }])
    s.filters.value = [searchFilter('all', 'text', { value: ' lin ' })]
    expect(s.highlightTerm('name')).toBe('lin')

    s.filters.value = [searchFilter('os', 'text', { value: 'lin' }), searchFilter('os', 'text', { value: 'linux' })]
    expect(s.highlightTerm('os')).toBe('linux')

    s.filters.value = [searchFilter('tier', 'values', { value: ['linux'] })]
    expect(s.highlightTerm('tier')).toBe('')
  })

  it('uses a searchText override', () => {
    const s = useGridSearch(rows, [{ field: 'os', header: 'OS', searchText: r => `${r.os} box` }])
    s.term.value = 'box'
    expect(s.filteredRows.value).toHaveLength(3)
  })

  it('keeps a shownWith column in the search box while its display column shows', () => {
    const data = [{ name: 'a', labels: [{ name: 'prod' }] }, { name: 'b', labels: [] }]
    const visibleFields = ref(new Set(['name']))
    const s = useGridSearch(data, [
      { field: 'name', header: 'Name' },
      { field: 'labels', header: 'Labels', filterValues: r => r.labels, shownWith: 'name' },
    ], { visibleFields })
    s.term.value = 'prod'
    expect(names(s.filteredRows.value)).toEqual(['a'])
    visibleFields.value = new Set()
    expect(names(s.filteredRows.value)).toEqual([])
  })

  it('updates list values when rows change', () => {
    const data = ref([{ name: 'a', os: 'linux' }])
    const s = useGridSearch(data, [{ field: 'os', header: 'OS', filterValues: r => r.os }])
    expect(s.valueOptions.value.os.map(o => o.value)).toEqual(['linux'])
    data.value = [...data.value, { name: 'b', os: 'aix' }]
    expect(s.valueOptions.value.os.map(o => o.value)).toEqual(['aix', 'linux'])
  })

  it('counts each list value against the search term and the rules on other columns', () => {
    const s = useGridSearch(rows, [
      { field: 'name', header: 'Name' },
      { field: 'os', header: 'OS', filterValues: r => r.os },
    ])
    const counts = () => s.valueOptions.value.os.map(o => [o.value, o.count])
    expect(counts()).toEqual([['linux', 2], ['windows', 1]])

    // Its own rule leaves the counts alone, so the other values show what picking them adds
    s.filters.value = [searchFilter('os', 'values', { value: ['linux'] })]
    expect(counts()).toEqual([['linux', 2], ['windows', 1]])

    s.filters.value = [searchFilter('name', 'text', { value: 'db' })]
    expect(counts()).toEqual([['linux', 1], ['windows', 0]])

    s.filters.value = []
    s.term.value = 'web'
    expect(counts()).toEqual([['linux', 1], ['windows', 1]])
  })

  it('works out a list column\'s counts once until the term or rules change', () => {
    let reads = 0
    const s = useGridSearch(rows, [
      { field: 'name', header: 'Name' },
      { field: 'os', header: 'OS', filterValues: (r) => {
        reads++
        return r.os
      } },
    ])
    s.term.value = 'web'
    const first = s.valueOptions.value.os
    const readsAfterFirst = reads
    expect(s.valueOptions.value.os).toBe(first)
    expect(reads).toBe(readsAfterFirst)

    s.term.value = 'db'
    expect(s.valueOptions.value.os).not.toBe(first)
    expect(s.valueOptions.value.os.map(o => [o.value, o.count])).toEqual([['linux', 1], ['windows', 0]])
  })

  it('reports the rows shown only by a match in a hidden column', () => {
    const visible = ref(new Set(['name']))
    const s = useGridSearch(rows, columns, { visibleFields: visible, searchHidden: true })
    expect(s.hiddenSearch.value.hiddenMatches).toBeNull()

    s.term.value = 'linux'
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'db-01'])
    expect(s.hiddenSearch.value.hiddenMatches).toEqual({ count: 2, columns: ['OS'] })

    // Rows that also match on screen are not counted
    s.term.value = 'w'
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'web-02'])
    expect(s.hiddenSearch.value.hiddenMatches).toBeNull()

    // Switched off, hidden columns stop matching
    s.term.value = 'linux'
    s.hiddenSearch.value['onUpdate:searchHidden'](false)
    expect(s.filteredRows.value).toHaveLength(0)
    expect(s.hiddenSearch.value.hiddenMatches).toBeNull()

    s.hiddenSearch.value['onUpdate:searchHidden'](true)
    visible.value = new Set(['name', 'os'])
    expect(s.hiddenSearch.value.hiddenMatches).toBeNull()
  })

  it('searches hidden columns for an "Any column" rule whatever the toggle says', () => {
    const s = useGridSearch(rows, columns, { visibleFields: new Set(['name']) })
    s.filters.value = [searchFilter(undefined, 'text', { value: 'linux' })]
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'db-01'])

    s.hiddenSearch.value['onUpdate:searchHidden'](true)
    expect(names(s.filteredRows.value)).toEqual(['web-01', 'db-01'])
    expect(s.hiddenSearch.value.hiddenMatches).toBeNull()

    // The term stays narrowed to the columns shown while the rule is not
    s.hiddenSearch.value['onUpdate:searchHidden'](false)
    s.term.value = 'windows'
    expect(s.filteredRows.value).toHaveLength(0)
    s.term.value = 'db'
    expect(names(s.filteredRows.value)).toEqual(['db-01'])
  })

  it('offers the hidden-columns toggle only while a searchable column is hidden', () => {
    const visible = ref(new Set(['name', 'os']))
    const s = useGridSearch(rows, columns, { visibleFields: visible })
    expect(s.hiddenSearch.value.canSearchHidden).toBe(false)

    visible.value = new Set(['name'])
    expect(s.hiddenSearch.value.canSearchHidden).toBe(true)
    expect(s.hiddenSearch.value.searchHidden).toBe(false)

    s.hiddenSearch.value['onUpdate:searchHidden'](true)
    s.term.value = 'linux'
    expect(s.hiddenSearch.value.searchHidden).toBe(true)
    expect(s.hiddenSearch.value.hiddenMatches).toEqual({ count: 2, columns: ['OS'] })

    expect(useGridSearch(rows, columns).hiddenSearch.value.canSearchHidden).toBe(false)
  })

  it('treats an offGrid column as hidden without a visibility set', () => {
    const s = useGridSearch(rows, [columns[0], { ...columns[1], offGrid: true }], { searchHidden: true })
    expect(s.filterColumns.value.map(c => c.hidden)).toEqual([false, true])
    expect(s.hiddenSearch.value.canSearchHidden).toBe(true)

    s.term.value = 'linux'
    expect(s.hiddenSearch.value.hiddenMatches).toEqual({ count: 2, columns: ['OS'] })
  })

  it('reports no hidden matches when hidden columns are not searched', () => {
    const s = useGridSearch(rows, columns, { visibleFields: new Set(['name']) })
    s.term.value = 'linux'
    expect(s.filteredRows.value).toHaveLength(0)
    expect(s.hiddenSearch.value.hiddenMatches).toBeNull()
  })

  it('drops rules whose column goes away', async () => {
    const cols = ref(columns)
    const s = useGridSearch(rows, cols)
    s.filters.value = [searchFilter('os', 'text', { value: 'linux' }), searchFilter('all', 'text', { value: 'web' })]
    cols.value = columns.slice(0, 1)
    await nextTick()
    expect(s.filters.value.map(f => f.key)).toEqual(['all'])
  })

  describe('stateKey', () => {
    const linux = () => searchFilter('os', 'text', { value: 'linux' })

    it('starts a grid from what the last grid with its key left', () => {
      const first = useGridSearch(rows, columns, { stateKey: 'a' })
      first.term.value = 'web'
      first.filters.value = [linux()]
      const second = useGridSearch(rows, columns, { stateKey: 'a' })
      expect(second.term.value).toBe('web')
      expect(names(second.filteredRows.value)).toEqual(['web-01'])
    })

    it('keeps grids with different keys apart', () => {
      useGridSearch(rows, columns, { stateKey: 'a' }).term.value = 'web'
      expect(useGridSearch(rows, columns, { stateKey: 'b' }).term.value).toBe('')
    })

    it.each([
      ['without a key', undefined],
      ['under a key that is null', () => null],
    ])('remembers nothing %s', (_, stateKey) => {
      useGridSearch(rows, columns, { stateKey }).term.value = 'web'
      expect(useGridSearch(rows, columns, { stateKey }).term.value).toBe('')
    })

    it('switches to the other key\'s state at once when the key changes, and keeps each key\'s own', () => {
      const collectionId = ref(1)
      const s = useGridSearch(rows, columns, { stateKey: () => `stigs:${collectionId.value}` })
      s.term.value = 'web'
      collectionId.value = 2
      expect(s.term.value).toBe('')
      s.filters.value = [linux()]
      collectionId.value = 1
      expect(s.term.value).toBe('web')
      expect(s.filters.value).toEqual([])
      expect(useGridSearch(rows, columns, { stateKey: 'stigs:2' }).filters.value).toEqual([linux()])
    })

    it('forgets one key and keeps the others', () => {
      useGridSearch(rows, columns, { stateKey: 'a' }).term.value = 'web'
      useGridSearch(rows, columns, { stateKey: 'b' }).term.value = 'db'
      forgetGridSearch('a')
      expect(useGridSearch(rows, columns, { stateKey: 'a' }).term.value).toBe('')
      expect(useGridSearch(rows, columns, { stateKey: 'b' }).term.value).toBe('db')
    })

    it('remembers the hidden-columns switch, with or without a search', () => {
      const setHidden = (s, value) => s.hiddenSearch.value['onUpdate:searchHidden'](value)
      setHidden(useGridSearch(rows, columns, { stateKey: 'off', searchHidden: true }), false)
      setHidden(useGridSearch(rows, columns, { stateKey: 'on' }), true)
      expect(useGridSearch(rows, columns, { stateKey: 'off', searchHidden: true }).hiddenSearch.value.searchHidden).toBe(false)
      expect(useGridSearch(rows, columns, { stateKey: 'on' }).hiddenSearch.value.searchHidden).toBe(true)
      expect(useGridSearch(rows, columns, { stateKey: 'other', searchHidden: true }).hiddenSearch.value.searchHidden).toBe(true)
    })

    it('starts empty after the last grid cleared', () => {
      const s = useGridSearch(rows, columns, { stateKey: 'a' })
      s.term.value = 'web'
      s.filters.value = [linux()]
      s.clear()
      const next = useGridSearch(rows, columns, { stateKey: 'a' })
      expect(next.term.value).toBe('')
      expect(next.filters.value).toEqual([])
    })

    it('drops restored rules on a column the grid no longer has', () => {
      useGridSearch(rows, columns, { stateKey: 'a' }).filters.value = [linux(), searchFilter('all', 'text', { value: 'web' })]
      const s = useGridSearch(rows, columns.slice(0, 1), { stateKey: 'a' })
      expect(s.filters.value.map(f => f.key)).toEqual(['all'])
    })

    it('forgets a rule dropped because its column went away', async () => {
      const cols = ref(columns)
      const s = useGridSearch(rows, cols, { stateKey: 'a' })
      s.filters.value = [linux()]
      cols.value = columns.slice(0, 1)
      await nextTick()
      expect(useGridSearch(rows, columns, { stateKey: 'a' }).filters.value).toEqual([])
    })
  })

  describe('selection', () => {
    const keyed = () => ref([
      { id: 1, name: 'web-01', os: 'linux' },
      { id: 2, name: 'web-02', os: 'windows' },
      { id: 3, name: 'db-01', os: 'linux' },
    ])
    // Grid over keyed() with the given rows selected (all by default)
    const setup = (pick = d => [...d], { dataKey = 'id', ...options } = {}) => {
      const data = keyed()
      const selection = ref(pick(data.value))
      return { data, selection, s: useGridSearch(data, columns, { selection, dataKey, ...options }) }
    }

    it.each([
      ['the search term', (s) => { s.term.value = 'web-01' }, ['web-01']],
      ['a filter rule', (s) => { s.filters.value = [searchFilter('os', 'text', { value: 'linux' })] }, ['web-01', 'db-01']],
    ])('drops selected rows %s hides', async (_, hide, kept) => {
      const { selection, s } = setup()
      hide(s)
      await nextTick()
      expect(names(selection.value)).toEqual(kept)
    })

    it('matches rows by dataKey, not object identity', async () => {
      const { selection, s } = setup(d => d.map(r => ({ ...r })))
      s.term.value = 'web'
      await nextTick()
      expect(names(selection.value)).toEqual(['web-01', 'web-02'])
    })

    it('does not rewrite the selection when every selected row is still visible', async () => {
      const data = keyed()
      const original = [data.value[0]]
      const selection = shallowRef(original)
      const s = useGridSearch(data, columns, { selection, dataKey: 'id' })
      s.term.value = 'web'
      await nextTick()
      expect(selection.value).toBe(original)
    })

    it.each([
      ['reassignment', (d) => { d.value = d.value.slice(1) }, false],
      ['an in-place splice', (d) => { d.value.splice(0, 1) }, false],
      ['an in-place splice while a rule is active', (d) => { d.value.splice(0, 1) }, true],
    ])('drops selected rows removed from the data by %s', async (_, remove, ruleActive) => {
      const { data, selection, s } = setup()
      if (ruleActive) {
        s.term.value = '-0'
      }
      remove(data)
      await nextTick()
      expect(names(selection.value)).toEqual(['web-02', 'db-01'])
    })

    it.each([
      ['immutably', (d) => { d.value = d.value.with(0, { ...d.value[0], os: 'bsd' }) }],
      ['in place', (d) => { d.value[0] = { ...d.value[0], os: 'bsd' } }],
    ])('keeps a selected row replaced %s, swapping in the new object', async (_, replace) => {
      const { data, selection } = setup(d => [d[0]])
      replace(data)
      await nextTick()
      expect(selection.value).toHaveLength(1)
      expect(selection.value[0]).toBe(data.value[0])
      expect(selection.value[0].os).toBe('bsd')
    })

    it('matches by a key function when dataKey is one', async () => {
      const data = ref([
        { assetId: 1, labelId: null, access: 'r' },
        { assetId: null, labelId: 7, access: 'rw' },
      ])
      const keyOf = r => `${r.assetId ?? ''}:${r.labelId ?? ''}`
      const selection = ref([data.value[1]])
      useGridSearch(data, [{ field: 'access', header: 'Access' }], { selection, dataKey: keyOf })
      data.value = data.value.with(1, { ...data.value[1], access: 'none' })
      await nextTick()
      expect(selection.value).toHaveLength(1)
      expect(selection.value[0].access).toBe('none')
    })

    it('compares object identity when dataKey is omitted', async () => {
      const { data, selection } = setup(d => [d[0], d[1]], { dataKey: null })
      data.value = [data.value[0], { ...data.value[1] }, data.value[2]]
      await nextTick()
      expect(names(selection.value)).toEqual(['web-01'])
    })

    it('writes through a computed selection model', async () => {
      const data = keyed()
      let emitted = null
      const selectedProp = ref([...data.value])
      const selection = computed({
        get: () => selectedProp.value,
        set: (v) => { emitted = v },
      })
      const s = useGridSearch(data, columns, { selection, dataKey: 'id' })
      s.term.value = 'db'
      await nextTick()
      expect(names(emitted)).toEqual(['db-01'])
    })

    it('leaves the selection alone when the search clears', async () => {
      const { selection, s } = setup(d => [d[0]])
      s.term.value = 'web'
      await nextTick()
      s.term.value = ''
      await nextTick()
      expect(names(selection.value)).toEqual(['web-01'])
    })
  })
})

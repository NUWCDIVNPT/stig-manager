import { describe, expect, it } from 'vitest'
import { ref } from 'vue'
import { forgetGridSorts, useGridSort } from './useGridSort.js'

describe('useGridSort', () => {
  it('uses the default until the user sorts', () => {
    const s = useGridSort('grid:1', { field: 'name', order: -1 })
    expect(s.sortField.value).toBe('name')
    expect(s.sortOrder.value).toBe(-1)

    s.sortField.value = 'os'
    expect(s.sortField.value).toBe('os')
    expect(s.sortOrder.value).toBe(-1)
  })

  it('follows a changing default until the user sorts', () => {
    const field = ref('groupId')
    const s = useGridSort('grid:1', { field })
    field.value = 'ruleId'
    expect(s.sortField.value).toBe('ruleId')

    s.sortOrder.value = -1
    field.value = 'groupId'
    expect(s.sortField.value).toBe('ruleId')
  })

  it('restores the sort for a second instance with the same key', () => {
    const first = useGridSort('grid:1', { field: 'name' })
    first.sortField.value = 'os'
    first.sortOrder.value = -1

    const second = useGridSort('grid:1', { field: 'name' })
    expect(second.sortField.value).toBe('os')
    expect(second.sortOrder.value).toBe(-1)
  })

  it('keeps keys apart, and remembers nothing without a key', () => {
    useGridSort('grid:1').sortField.value = 'os'
    expect(useGridSort('grid:2', { field: 'name' }).sortField.value).toBe('name')

    useGridSort(null).sortField.value = 'os'
    expect(useGridSort(null, { field: 'name' }).sortField.value).toBe('name')
  })

  it('switches to the other key\'s sort when the key changes', () => {
    const key = ref('grid:1')
    const s = useGridSort(key, { field: 'name' })
    s.sortField.value = 'os'

    key.value = 'grid:2'
    expect(s.sortField.value).toBe('name')
    s.sortOrder.value = -1

    key.value = 'grid:1'
    expect(s.sortField.value).toBe('os')
    expect(s.sortOrder.value).toBe(1)
  })

  it('restores a function sort field as the same function', () => {
    const bySeverity = row => row.severity
    useGridSort('grid:1').sortField.value = bySeverity
    expect(useGridSort('grid:1').sortField.value).toBe(bySeverity)
  })

  it('forgetGridSorts drops every remembered sort', () => {
    useGridSort('grid:1').sortField.value = 'os'
    forgetGridSorts()
    expect(useGridSort('grid:1', { field: 'name' }).sortField.value).toBe('name')
  })
})

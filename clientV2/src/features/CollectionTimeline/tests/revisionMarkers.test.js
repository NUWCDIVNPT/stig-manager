import { describe, expect, it } from 'vitest'
import { markRevisionChanges } from '../lib/revisionMarkers.js'

describe('markRevisionChanges', () => {
  it('flags the point where the revision changes with the from/to pair', () => {
    const points = [
      { x: 1, y: 10, rev: 'V2R1' },
      { x: 2, y: 11, rev: 'V2R1' },
      { x: 3, y: 30, rev: 'V2R2' },
      { x: 4, y: 31, rev: 'V2R2' },
    ]
    markRevisionChanges(points)
    expect(points[0].revChange).toBeUndefined()
    expect(points[1].revChange).toBeUndefined()
    expect(points[2].revChange).toEqual({ from: 'V2R1', to: 'V2R2' })
    expect(points[3].revChange).toBeUndefined()
  })

  it('flags each transition when the revision changes more than once', () => {
    const points = [
      { rev: 'V1R1' },
      { rev: 'V1R2' },
      { rev: 'V2R1' },
    ]
    markRevisionChanges(points)
    expect(points[1].revChange).toEqual({ from: 'V1R1', to: 'V1R2' })
    expect(points[2].revChange).toEqual({ from: 'V1R2', to: 'V2R1' })
  })

  it('marks nothing when the revision never changes', () => {
    const points = [{ rev: 'V2R1' }, { rev: 'V2R1' }, { rev: 'V2R1' }]
    markRevisionChanges(points)
    expect(points.some(p => p.revChange)).toBe(false)
  })

  it('is a no-op for series without rev (Label and Collection rows)', () => {
    const points = [{ x: 1, y: 5 }, { x: 2, y: 6 }]
    markRevisionChanges(points)
    expect(points.some(p => p.revChange)).toBe(false)
  })

  it('compares across a rev-less gap point (e.g. the live current-state point)', () => {
    const points = [{ rev: 'V2R1' }, {}, { rev: 'V2R2' }]
    markRevisionChanges(points)
    expect(points[2].revChange).toEqual({ from: 'V2R1', to: 'V2R2' })
  })

  it('returns the same array for inline use in dataset builders', () => {
    const points = [{ rev: 'a' }]
    expect(markRevisionChanges(points)).toBe(points)
  })
})

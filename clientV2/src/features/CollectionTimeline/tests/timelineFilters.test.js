import { describe, expect, it } from 'vitest'
import { clampCustomRange, DAY_MS, DEFAULT_FILTERS, DIMENSION_OPTIONS, MAX_RANGE_DAYS, normalizeDimension, RANGE_DAYS, resolveRange } from '../lib/timelineFilters.js'

describe('resolveRange', () => {
  const now = new Date('2026-06-15T12:00:00Z')

  // Local midnight N days before `now`
  const startOfDayBack = (days) => {
    const d = new Date(now.getTime() - days * DAY_MS)
    d.setHours(0, 0, 0, 0)
    return d
  }

  it('anchors a preset to the start of the day N days back and omits `to`', () => {
    const { from, to } = resolveRange({ range: '7d' }, now)
    expect(to).toBe(null)
    expect(new Date(from).getTime()).toBe(startOfDayBack(RANGE_DAYS['7d']).getTime())
  })

  it('sends the same preset window at any time of day', () => {
    const morning = new Date(2026, 5, 15, 0, 0, 1)
    const night = new Date(2026, 5, 15, 23, 59, 59)
    expect(resolveRange({ range: '30d' }, morning)).toEqual(resolveRange({ range: '30d' }, night))
  })

  it('opens on 60 days', () => {
    const { from } = resolveRange(DEFAULT_FILTERS, now)
    expect(new Date(from).getTime()).toBe(startOfDayBack(60).getTime())
  })

  it('falls back to the default preset for an unknown range', () => {
    const { from } = resolveRange({ range: 'bogus' }, now)
    expect(new Date(from).getTime()).toBe(startOfDayBack(RANGE_DAYS[DEFAULT_FILTERS.range]).getTime())
  })

  it('extends a past custom end to end-of-day and drops a future one', () => {
    const past = new Date(2026, 0, 31) // local start of day
    const { from, to } = resolveRange({ range: 'custom', customFrom: new Date(2026, 0, 1), customTo: past }, now)
    expect(new Date(from).getTime()).toBe(new Date(2026, 0, 1).getTime())
    const end = new Date(past)
    end.setHours(23, 59, 59, 999)
    expect(to).toBe(end.toISOString())
    expect(resolveRange({ range: 'custom', customFrom: null, customTo: new Date(2027, 0, 1) }, now)).toEqual({ from: null, to: null })
  })
})

describe('clampCustomRange', () => {
  const end = new Date('2026-06-15T00:00:00Z')

  it('passes a window within the cap through unchanged', () => {
    const start = new Date(end.getTime() - 30 * DAY_MS)
    expect(clampCustomRange(start, end)).toEqual({ start, end })
  })

  it('pulls the start forward to end - MAX_RANGE_DAYS when the window is too long', () => {
    const start = new Date(end.getTime() - 500 * DAY_MS)
    const clamped = clampCustomRange(start, end)
    expect(clamped.end).toEqual(end)
    expect((end.getTime() - clamped.start.getTime()) / DAY_MS).toBe(MAX_RANGE_DAYS)
  })

  it('keeps the widest window, once extended to the end of its last day, inside the API cap', () => {
    const API_MAX_RANGE_DAYS = 367 // MetricsSnapshotsService MAX_RANGE_DAYS
    const lastDay = new Date(2026, 5, 15)
    const { start, end: clampedEnd } = clampCustomRange(new Date(2020, 0, 1), lastDay)
    const now = new Date(2026, 5, 20)
    const { from, to } = resolveRange({ range: 'custom', customFrom: start, customTo: clampedEnd }, now)
    expect((new Date(to).getTime() - new Date(from).getTime()) / DAY_MS).toBeLessThan(API_MAX_RANGE_DAYS - 0.5)
  })

  it('leaves a half-picked range alone', () => {
    expect(clampCustomRange(end, null)).toEqual({ start: end, end: null })
    expect(clampCustomRange(null, null)).toEqual({ start: null, end: null })
  })
})

describe('normalizeDimension', () => {
  it('keeps a known dimension and falls back to the default for anything else', () => {
    for (const { value } of DIMENSION_OPTIONS) {
      expect(normalizeDimension(value)).toBe(value)
    }
    // e.g. a hand-edited URL
    expect(normalizeDimension('label')).toBe(DEFAULT_FILTERS.dimension)
    expect(normalizeDimension(undefined)).toBe(DEFAULT_FILTERS.dimension)
  })
})

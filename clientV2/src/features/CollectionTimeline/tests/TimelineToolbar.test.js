import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import TimelineToolbar from '../components/TimelineToolbar.vue'
import { DAY_MS, DEFAULT_FILTERS, MAX_RANGE_DAYS } from '../lib/timelineFilters.js'

const stubs = {
  SelectButton: { name: 'SelectButton', props: ['modelValue', 'options'], template: '<div class="select-stub" />' },
  DatePicker: { name: 'DatePicker', props: ['modelValue', 'minDate', 'maxDate'], template: '<div class="picker-stub" />' },
}

function mountToolbar(filters = {}, index = null) {
  return mount(TimelineToolbar, {
    props: { filters: { ...DEFAULT_FILTERS, ...filters }, index },
    global: { stubs },
  })
}

const lastFilters = w => w.emitted('update:filters').at(-1)[0]

// The selector in the toolbar group with the given label, so a test does not
// depend on the order of the groups.
function selector(wrapper, label) {
  return wrapper.findAll('.group')
    .find(g => g.find('.group-label').exists() && g.find('.group-label').text() === label)
    .findComponent({ name: 'SelectButton' })
}

describe('timelineToolbar', () => {
  it('clamps a picked custom window longer than MAX_RANGE_DAYS by pulling the start forward', async () => {
    const wrapper = mountToolbar({ range: 'custom', customFrom: new Date(2025, 0, 1), customTo: new Date(2025, 0, 2) })
    const end = new Date(2026, 5, 15)
    const start = new Date(end.getTime() - 500 * DAY_MS)
    wrapper.findComponent({ name: 'DatePicker' }).vm.$emit('update:modelValue', [start, end])

    const f = lastFilters(wrapper)
    expect(f.customTo).toEqual(end)
    expect((f.customTo.getTime() - f.customFrom.getTime()) / DAY_MS).toBe(MAX_RANGE_DAYS)
    // The rest of the filter object is carried through untouched.
    expect(f.range).toBe('custom')
    expect(f.dimension).toBe(DEFAULT_FILTERS.dimension)
  })

  it('passes a custom window within the cap and a half-picked range through as is', async () => {
    const wrapper = mountToolbar({ range: 'custom' })
    const picker = wrapper.findComponent({ name: 'DatePicker' })
    const start = new Date(2026, 0, 1)
    const end = new Date(2026, 1, 1)
    picker.vm.$emit('update:modelValue', [start, end])
    expect(lastFilters(wrapper)).toMatchObject({ customFrom: start, customTo: end })

    picker.vm.$emit('update:modelValue', [start, null])
    expect(lastFilters(wrapper)).toMatchObject({ customFrom: start, customTo: null })
  })

  it('caps the latest selectable end at start + MAX_RANGE_DAYS while the end is unpicked', () => {
    const start = new Date(2024, 0, 1)
    const wrapper = mountToolbar({ range: 'custom', customFrom: start, customTo: null })
    const { maxDate } = wrapper.findComponent({ name: 'DatePicker' }).props()
    expect(maxDate.getTime()).toBe(start.getTime() + MAX_RANGE_DAYS * DAY_MS)

    // With both bounds picked the cap relaxes back to today.
    const full = mountToolbar({ range: 'custom', customFrom: start, customTo: new Date(2024, 2, 1) })
    const today = new Date()
    expect(full.findComponent({ name: 'DatePicker' }).props().maxDate.toDateString()).toBe(today.toDateString())
  })

  it('seeds a 180-day window (floored at the earliest snapshot) when Custom is first chosen', () => {
    const wrapper = mountToolbar({}, { snapshotCount: 3, earliestSnapshotAt: '2026-01-01T00:00:00Z', latestSnapshotAt: '2026-02-01T00:00:00Z' })
    selector(wrapper, 'Range').vm.$emit('update:modelValue', 'custom')
    const f = lastFilters(wrapper)
    expect(f.range).toBe('custom')
    const span = (f.customTo.getTime() - f.customFrom.getTime()) / DAY_MS
    expect(span).toBeLessThanOrEqual(180)
    expect(f.customFrom.getTime()).toBeGreaterThanOrEqual(new Date('2026-01-01T00:00:00Z').getTime())
  })

  it('clears only focus when the View changes', () => {
    const wrapper = mountToolbar({ dimension: 'stig', focus: 'RHEL_9_STIG', assetId: 42 })
    selector(wrapper, 'View').vm.$emit('update:modelValue', 'stigAsset')
    expect(lastFilters(wrapper)).toMatchObject({ dimension: 'stigAsset', focus: null, assetId: 42 })
  })
})

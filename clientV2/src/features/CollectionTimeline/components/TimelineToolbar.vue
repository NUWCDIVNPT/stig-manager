<script setup>
import DatePicker from 'primevue/datepicker'
import SelectButton from 'primevue/selectbutton'
import { computed } from 'vue'
import { formatNumber } from '../../../shared/lib.js'
import { clampCustomRange, DAY_MS, DIMENSION_OPTIONS, MAX_RANGE_DAYS, RANGE_DAYS, RANGE_PRESETS } from '../lib/timelineFilters.js'

const props = defineProps({
  // Two-way bound filters object:
  // { range, customFrom, customTo, dimension, resolution, assetId, focus }
  filters: { type: Object, required: true },
  // Index payload from /snapshots/index: the coverage of captured history
  index: { type: Object, default: null },
})

const emit = defineEmits(['update:filters'])

function patch(partial) {
  emit('update:filters', { ...props.filters, ...partial })
}

// Changing the View clears only `focus` — a one-time isolation hint set by a
// graph-icon link, whose value is tied to the dimension it came from. The Asset
// selection (assetId) is kept so returning to the Asset view restores it.
function onDimensionChange(v) {
  patch({ dimension: v, focus: null })
}

// The custom range is bounded to [earliest snapshot, today] so users cannot
// pick a future date or a window that predates any captured data, and to
// MAX_RANGE_DAYS (the API cap): once a start is picked, the latest selectable
// end is start + MAX_RANGE_DAYS.
const maxDate = computed(() => {
  const today = new Date()
  const { customFrom, customTo } = props.filters
  if (customFrom && !customTo) {
    const cap = new Date(new Date(customFrom).getTime() + MAX_RANGE_DAYS * DAY_MS)
    return cap < today ? cap : today
  }
  return today
})
const minDate = computed(() =>
  props.index?.earliestSnapshotAt ? new Date(props.index.earliestSnapshotAt) : null,
)

// Default custom window: the last 180 days, floored at the earliest snapshot.
function default180() {
  const to = new Date()
  const from = new Date(to.getTime() - 180 * DAY_MS)
  const earliest = minDate.value
  return { from: earliest && earliest > from ? earliest : from, to }
}

// Seed a sane window the first time Custom is chosen so the picker is never empty.
function onRangeChange(v) {
  if (v === 'custom' && (!props.filters.customFrom || !props.filters.customTo)) {
    const { from, to } = default180()
    patch({ range: v, customFrom: from, customTo: to })
  }
  else {
    patch({ range: v })
  }
}

// PrimeVue's range DatePicker binds to a [start, end] array.
const customRange = computed(() => {
  const f = props.filters
  if (!f.customFrom && !f.customTo) {
    return null
  }
  return [f.customFrom ? new Date(f.customFrom) : null, f.customTo ? new Date(f.customTo) : null]
})
// A prefilled window longer than MAX_RANGE_DAYS is clamped by pulling the
// start forward (the picker itself prevents picking one).
function onCustomRange(v) {
  const [rawStart, rawEnd] = Array.isArray(v) ? v : [null, null]
  const { start, end } = clampCustomRange(rawStart, rawEnd)
  patch({ customFrom: start, customTo: end })
}

const resolutionOptions = [
  { label: 'Daily', value: 'daily' },
  { label: 'Weekly', value: 'weekly' },
  { label: 'Monthly', value: 'monthly' },
]

// --- Coverage info box -------------------------------------------------------
// Communicates the range of captured history so an empty/sparse timeline (e.g.
// right after the feature is switched on) reads as "no data yet", not "broken".
const indexReady = computed(() => props.index != null)
const snapshotCount = computed(() => Number(props.index?.snapshotCount || 0))
const hasData = computed(() => snapshotCount.value > 0)

const resolutionWord = computed(() =>
  resolutionOptions.find(o => o.value === props.filters.resolution)?.label || 'Snapshot')

// One coverage for every resolution: weekly and monthly are picked from the
// same captures as daily.
const latestDate = computed(() =>
  props.index?.latestSnapshotAt ? new Date(props.index.latestSnapshotAt) : null,
)

function fmtDate(d) {
  return d ? d.toLocaleDateString() : '—'
}

// Human "N days/weeks/months of history" so users gauge depth at a glance.
const spanText = computed(() => {
  if (!minDate.value || !latestDate.value) {
    return ''
  }
  const days = Math.max(1, Math.round((latestDate.value - minDate.value) / DAY_MS))
  if (days < 14) {
    return `${days} day${days === 1 ? '' : 's'} of history`
  }
  if (days < 70) {
    return `${Math.round(days / 7)} week${Math.round(days / 7) === 1 ? '' : 's'} of history`
  }
  return `${Math.round(days / 30)} month${Math.round(days / 30) === 1 ? '' : 's'} of history`
})

// True when a preset range reaches further back than any captured snapshot, so
// the chart looks short for a reason worth stating (custom ranges are skipped).
const rangeExceedsHistory = computed(() => {
  const reqDays = RANGE_DAYS[props.filters.range]
  if (!minDate.value || !reqDays) {
    return false
  }
  const availDays = (Date.now() - minDate.value.getTime()) / DAY_MS
  return reqDays > availDays + 1
})
</script>

<template>
  <div class="timeline-toolbar">
    <div v-if="indexReady" class="coverage-box" :class="{ empty: !hasData }">
      <span class="coverage-icon" aria-hidden="true">i</span>
      <span v-if="hasData" class="coverage-text">
        <strong>{{ resolutionWord }} snapshots available:</strong>
        {{ fmtDate(minDate) }} – {{ fmtDate(latestDate) }}
        <span class="coverage-sub">· {{ formatNumber(snapshotCount) }} captured · {{ spanText }}</span>
        <span v-if="rangeExceedsHistory" class="coverage-sub">— the selected range predates the first snapshot, so the chart starts at the earliest captured.</span>
      </span>
      <span v-else class="coverage-text">
        <strong>No history captured yet.</strong>
        Snapshots are recorded by the Metrics Snapshots Job; the ranges below fill in as days accrue.
      </span>
    </div>

    <div class="group">
      <span class="group-label">Range</span>
      <SelectButton
        :model-value="filters.range"
        :options="RANGE_PRESETS"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        @update:model-value="onRangeChange"
      />
    </div>

    <div v-if="filters.range === 'custom'" class="group">
      <span class="group-label">Date range</span>
      <DatePicker
        :model-value="customRange"
        selection-mode="range"
        :min-date="minDate"
        :max-date="maxDate"
        :manual-input="false"
        :number-of-months="2"
        date-format="mm/dd/yy"
        show-icon
        icon-display="input"
        placeholder="Start – End"
        @update:model-value="onCustomRange"
      />
    </div>

    <div class="group">
      <span class="group-label">Resolution</span>
      <SelectButton
        :model-value="filters.resolution"
        :options="resolutionOptions"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        @update:model-value="v => patch({ resolution: v })"
      />
    </div>

    <!-- View sits at the right, over the side panel its STIG and Asset views open. -->
    <div class="group group-end">
      <span class="group-label">View</span>
      <SelectButton
        :model-value="filters.dimension"
        :options="DIMENSION_OPTIONS"
        option-label="label"
        option-value="value"
        :allow-empty="false"
        @update:model-value="onDimensionChange"
      />
    </div>

    <!-- Tab-level actions (Export CSV), at the far right of the controls. -->
    <div v-if="$slots.actions" class="group">
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
.timeline-toolbar {
  flex-shrink: 0;
  padding: 12px 0.5rem 12px 20px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px;
}
/* Full-width info strip sitting above the controls; reads as context, not a
   control, so it stays muted and unobtrusive. */
.coverage-box {
  flex-basis: 100%;
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid var(--color-border-light);
  border-left: 3px solid var(--color-border-default);
  border-radius: 6px;
  background: var(--color-background-subtle);
  font-size: var(--text-md);
}
/* No data yet is the case most worth noticing, so lift its accent. */
.coverage-box.empty {
  border-left-color: var(--metrics-status-chart-submitted);
}
.coverage-icon {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 1.1rem;
  height: 1.1rem;
  border-radius: 50%;
  border: 1px solid var(--color-border-default);
  color: var(--color-text-dim);
  font-style: italic;
  font-size: var(--text-sm);
  line-height: 1;
}
.coverage-text { color: var(--color-text-primary); }
.coverage-text strong { font-weight: 600; }
.coverage-sub { color: var(--color-text-dim); }

.group { display: flex; align-items: center; gap: 8px; }
/* Anchor View to the right; it wraps below on narrow viewports. */
.group-end { margin-left: auto; }
.group-label {
  font-size: var(--text-sm);
  color: var(--color-text-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
</style>

<script setup>
import { TOOLTIPS } from '../../../shared/lib/tooltips.js'
import LegendItem from './LegendItem.vue'

defineProps({
  title: { type: String, default: '' },
  subtitle: { type: String, default: '' },
  minHeight: { type: String, default: '240px' },
  // Legend rows [{ key?, label, color, count, tip? }] rendered as LegendItems;
  // a row without its own `tip` gets the generic "latest value" hover text.
  // Cards with a custom legend (the CORA pill, the Progress total) use the
  // `legend` slot instead.
  legend: { type: Array, default: null },
  // When true, show an × in the header that emits `dismiss` (used by the ad-hoc
  // "+ Add a chart" charts so the user can remove one).
  dismissible: { type: Boolean, default: false },
  // When true, cap the legend rail height and let it scroll — for legends with a
  // potentially long list (e.g. one row per STIG on an Asset).
  legendScroll: { type: Boolean, default: false },
})
defineEmits(['dismiss'])
</script>

<template>
  <div class="metric-card chart-card" :style="{ minHeight }">
    <div class="metric-header">
      <div class="metric-header-text">
        <h2 class="metric-title">
          {{ title }}
        </h2>
        <span v-if="subtitle" class="metric-subtitle">{{ subtitle }}</span>
      </div>
      <div class="metric-header-actions">
        <slot name="actions" />
        <button
          v-if="dismissible"
          type="button"
          class="chart-dismiss"
          title="Remove chart"
          aria-label="Remove chart"
          @click="$emit('dismiss')"
        >
          ×
        </button>
      </div>
    </div>
    <div class="chart-canvas">
      <slot />
    </div>
    <!-- Omit the legend rail entirely when there is no legend so the chart
         spans full width (the per-STIG view uses one shared panel). -->
    <div v-if="legend || $slots.legend" class="legend-list" :class="{ 'legend-list--scroll': legendScroll }">
      <slot name="legend">
        <LegendItem
          v-for="row in legend"
          :key="row.key ?? row.label"
          :color="row.color"
          :label="row.label"
          :count="row.count"
          :tip="row.tip ?? TOOLTIPS.timelineLegend.latest"
        />
      </slot>
    </div>
  </div>
</template>

<style scoped>
@import '../../CollectionMetrics/components/metrics.css';

/* The card spans ChartStack's chart and legend columns and lays its own chart
   and legend on them, so they line up with the other cards'. */
.chart-card {
  display: grid;
  grid-template-columns: subgrid;
  grid-template-rows: auto 1fr;
  gap: 10px normal;
}

/* Stack title + subtitle on the left; header actions (e.g. a mode toggle) sit
   to the right. Spacing lives on the action content so an empty slot adds none. */
.metric-header { align-items: flex-start; grid-column: 1 / -1; }
.metric-header-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.metric-header-actions {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}
/* Dismiss × for ad-hoc charts. Sits after any action (e.g. a mode toggle). */
.chart-dismiss {
  width: 22px;
  height: 22px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  border: none;
  border-radius: 50%;
  color: var(--color-text-dim);
  font-size: var(--text-2xl);
  line-height: 1;
  cursor: pointer;
}
.chart-dismiss:hover {
  color: var(--color-text-primary);
  background: var(--color-background-light);
}
.chart-canvas {
  min-width: 0;
  min-height: 200px;
  background: var(--color-background-subtle);
  border-radius: 6px;
  overflow: hidden;
}
/* No legend: the chart takes the legend column too. */
.chart-canvas:last-child { grid-column: 1 / -1; }
/* Two-column grid (chip | values), each column as wide as its content. Every
   slotted row spans it as a subgrid, so chips in a list share the widest
   label's width and the values line up; rows carry no layout of their own. */
.legend-list {
  display: grid;
  grid-template-columns: minmax(0, max-content) auto;
  justify-content: start;
  align-content: start;
  row-gap: 3px;
  column-gap: 0.75rem;
  min-width: 0;
}
.legend-list > :deep(*) {
  display: grid;
  grid-template-columns: subgrid;
  grid-column: 1 / -1;
  align-items: center;
}
/* Long legends (e.g. one row per STIG) cap their height and scroll so the card
   stays compact instead of growing with the item count. align-self keeps the
   rail from stretching the row taller than its cap. */
.legend-list--scroll {
  max-height: 20rem;
  overflow-y: auto;
  align-self: start;
  padding-right: 4px;
}
/* Legend below the chart (ChartStack's `legendsBelow`, or a narrow stack): its
   rows flow across the card. */
.chart-stack--legends-below .legend-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 1.25rem;
}
.chart-stack--legends-below .legend-list > :deep(*) {
  display: flex;
  gap: 0.5rem;
  max-width: 100%;
}
@container chart-stack (max-width: 640px) {
  .legend-list {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 1.25rem;
  }
  .legend-list > :deep(*) {
    display: flex;
    gap: 0.5rem;
    max-width: 100%;
  }
}
.metric-subtitle {
  font-size: var(--text-md);
  color: var(--color-text-dim);
}
</style>

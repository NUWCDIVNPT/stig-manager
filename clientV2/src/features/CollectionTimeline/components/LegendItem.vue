<script setup>
import { computed } from 'vue'
import { formatNumber } from '../../../shared/lib.js'
import { contrastTextColor } from '../../../shared/lib/colorUtils.js'

const props = defineProps({
  color: { type: String, required: true },
  label: { type: String, required: true },
  count: { type: [Number, String], default: null },
  // Hover text saying what the figure is.
  tip: { type: String, default: undefined },
})

// Chip text follows the fill: bright on the dark status colors, dark on the
// pastel CAT colors, the same pairing the dashboard Progress and CORA cards use.
const chipStyle = computed(() => ({
  backgroundColor: props.color,
  color: contrastTextColor(props.color, 'var(--color-text-dark)', 'var(--color-text-bright)'),
}))

// v-tooltip binding for the figure's hover text (null: the directive no-ops).
// Wider than the default so a sentence sits on a line or two.
const TIP_PT = { root: { style: { maxWidth: '26rem' } } }
const tooltip = computed(() => (props.tip ? { value: props.tip, pt: TIP_PT } : null))

// Counts are numbers or pre-formatted strings ('45%').
function fmt(n) {
  return typeof n === 'number' ? formatNumber(n) : String(n)
}
</script>

<template>
  <div class="legend-item">
    <span class="legend-chip" :style="chipStyle" :title="label">{{ label }}</span>
    <span class="values">
      <!-- Optional secondary markup after the label (e.g. the CORA rating pill). -->
      <slot name="meta" />
      <!-- v-tooltip rather than `title`: it explains a bare figure, so it
           shows at once and in the app's tooltip style. -->
      <span v-if="count != null" v-tooltip.top="tooltip" class="count">{{ fmt(count) }}</span>
    </span>
  </div>
</template>

<style scoped>
@import '../../CollectionMetrics/components/metrics.css';

/* Chip | values row, laid out by ChartCard's legend list (a subgrid row of
   its two-column grid). A rare extra-long benchmark id truncates inside the
   chip; the full id is in the title tooltip and the chart tooltip. */
.legend-item {
  font-size: var(--text-md);
  text-align: left;
}
.legend-chip {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.values {
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
  white-space: nowrap;
}
.count {
  font-weight: 600;
  color: var(--color-text-primary);
}
</style>

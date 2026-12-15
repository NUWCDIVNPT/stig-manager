<script setup>
defineProps({
  // Put every legend below its chart at any width, for a stack where one long
  // legend (one row per STIG) would cost all the charts the same width.
  legendsBelow: { type: Boolean, default: false },
})
</script>

<!-- The column of chart cards in a Timeline view. Its grid has a chart column
     and a legend column that every ChartCard shares as a subgrid: the legend
     column is as wide as the widest legend in the stack, so the charts get the
     rest of the width and the legends still line up from card to card. -->
<template>
  <div class="chart-stack" :class="{ 'chart-stack--legends-below': legendsBelow }">
    <div class="chart-stack-grid">
      <slot />
    </div>
  </div>
</template>

<style scoped>
/* The query container has to be outside the grid: containment on a card would
   stop it being a subgrid. ChartCard queries it too. */
.chart-stack {
  container: chart-stack / inline-size;
}
.chart-stack-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) fit-content(340px);
  gap: 20px 14px;
}
.chart-stack-grid > :slotted(*) {
  grid-column: 1 / -1;
  min-width: 0;
}
/* One column, so each card's legend drops below its chart: when asked for, and
   whenever the stack is narrow. ChartCard and ProgressChartCard restyle the
   legend on the same two conditions. */
.chart-stack--legends-below .chart-stack-grid {
  grid-template-columns: minmax(0, 1fr);
}
@container chart-stack (max-width: 640px) {
  .chart-stack-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

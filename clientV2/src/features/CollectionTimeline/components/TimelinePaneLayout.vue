<!-- The two-pane Timeline layout: the charts scroll in their own column and the
     side panel (STIG selection panel, Asset picker) stays whole beside them.
     Fills the height its parent gives it. -->
<template>
  <div class="pane-layout">
    <div class="pane-charts sm-scrollbar-thin">
      <div class="pane-charts-column">
        <slot />
      </div>
    </div>
    <div class="pane-side">
      <slot name="panel" />
    </div>
  </div>
</template>

<style scoped>
.pane-layout {
  display: flex;
  gap: 12px;
  height: 100%;
  min-height: 0;
}
.pane-charts {
  flex: 1;
  min-width: 0;
  overflow-y: auto;
  padding: 0 8px 20px 0;
}
/* The cards stack in a column of its own, free to be as tall as they need;
   the scroll area around it is the part with a fixed height. */
.pane-charts-column {
  display: flex;
  flex-direction: column;
  gap: 20px;
}
/* The panel sizes itself within this column: `flex: 1` to fill it, or its own
   content height with `min-height: 0` to shrink and scroll inside. */
.pane-side {
  flex-shrink: 0;
  min-height: 0;
  padding-bottom: 20px;
  display: flex;
  flex-direction: column;
}

/* Narrow: the panel stacks above the charts and the whole tab scrolls
   (CollectionTimelineTab lifts its own overflow at the same width). */
@media (max-width: 900px) {
  .pane-layout {
    flex-direction: column-reverse;
    height: auto;
  }
  .pane-charts {
    overflow-y: visible;
    padding: 0;
  }
  .pane-side {
    padding-bottom: 0;
  }
}
</style>

<script setup>
import Skeleton from 'primevue/skeleton'
import { computed } from 'vue'
import AssetPickerPanel from './AssetPickerPanel.vue'
import AssetSeriesCharts from './AssetSeriesCharts.vue'
import TimelinePaneLayout from './TimelinePaneLayout.vue'

const props = defineProps({
  // Rows from /metrics/snapshots/stig scoped to one Asset (assetId filter):
  // one row per (snapshotAt, STIG) for the chosen Asset.
  series: { type: Array, required: true },
  // The chosen Asset (null prompts for one).
  assetId: { type: String, default: null },
  // The Asset roster for the picker: [{ assetId, name, labels, stigCount, benchmarkIds }].
  assets: { type: Array, default: () => [] },
  assetsLoading: { type: Boolean, default: false },
  // True while the series is (re)fetching; lets the picker stay put and only the
  // chart area swap to a skeleton.
  loading: { type: Boolean, default: false },
})
const emit = defineEmits(['select-asset'])

// Only the STIGs the Asset has *now* — those present in the most recent point
// (the live current-state point when included, else the last captured snapshot).
// A STIG the Asset no longer carries drops out entirely rather than trailing off.
// Rows arrive ordered by snapshotAt ASC, so the last row is of that point.
const currentSeries = computed(() => {
  const rows = props.series
  const latestAt = rows.at(-1)?.snapshotAt
  const current = new Set(rows.filter(r => r.snapshotAt === latestAt).map(r => r.benchmarkId))
  return rows.filter(r => current.has(r.benchmarkId))
})
</script>

<template>
  <TimelinePaneLayout>
    <div v-if="assetId == null" class="prompt-card metric-card">
      <h2 class="metric-title">
        Select an Asset
      </h2>
      <p>Pick an Asset from the list to chart every STIG assigned to it over time.</p>
    </div>

    <template v-else-if="loading">
      <div v-for="i in 3" :key="i" class="metric-card chart-card skeleton-card">
        <Skeleton height="200px" />
      </div>
    </template>

    <div v-else-if="currentSeries.length === 0" class="prompt-card metric-card">
      <h2 class="metric-title">
        No snapshots for this Asset
      </h2>
      <p>No snapshots were captured for the selected Asset in this range.</p>
    </div>

    <!-- The Asset view plots every (current) STIG, so the side panel is the
         Asset picker instead of a per-STIG panel. AssetSeriesCharts renders the
         per-STIG Assessed lines plus whole-Asset Severity and Progress charts. -->
    <AssetSeriesCharts v-else :series="currentSeries" />

    <template #panel>
      <AssetPickerPanel
        :assets="assets"
        :loading="assetsLoading"
        :selected-asset-id="assetId"
        @select="id => emit('select-asset', id)"
      />
    </template>
  </TimelinePaneLayout>
</template>

<style scoped>
@import '../../CollectionMetrics/components/metrics.css';

.skeleton-card { min-height: 240px; }
.prompt-card {
  text-align: center;
  padding: 32px;
}
.prompt-card .metric-title { margin-bottom: 8px; }
.prompt-card p { color: var(--color-text-dim); margin: 0; }
</style>

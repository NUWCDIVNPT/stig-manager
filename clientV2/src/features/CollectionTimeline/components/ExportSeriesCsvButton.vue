<script setup>
import { computed } from 'vue'
import ActionButton from '../../../components/common/ActionButton.vue'
import { csvMarking, downloadCsv } from '../../../shared/csv.js'
import { filenameComponentFromDate } from '../../../shared/lib.js'
import { seriesToCsv } from '../lib/seriesCsv.js'

const props = defineProps({
  // Snapshot series rows currently displayed (any Timeline dimension).
  rows: { type: Array, default: () => [] },
  dimension: { type: String, required: true },
  collectionId: { type: String, required: true },
  // Live Collection name for the filename; rows carry only their own
  // dimension identity, not the Collection context.
  collectionName: { type: String, default: '' },
  // The Asset being charted in the Asset view: named in the filename and in an
  // Asset column, since the rows themselves do not say which Asset they are for.
  assetName: { type: String, default: '' },
  // True while the series is being reloaded. The rows on hand then answer the
  // previous request, which the other props (dimension, Asset, Collection) no
  // longer describe.
  loading: { type: Boolean, default: false },
})

const empty = computed(() => !props.rows?.length)

function handleExport() {
  const scope = [props.collectionName || props.collectionId, props.assetName].filter(Boolean).join('-')
  downloadCsv(
    seriesToCsv(props.rows, props.dimension, { assetName: props.assetName, marking: csvMarking() }),
    `timeline-${props.dimension}-${scope}_${filenameComponentFromDate()}.csv`,
  )
}
</script>

<template>
  <ActionButton
    icon="pi pi-download icon-blue"
    :disabled="empty || loading"
    title="Export the displayed series to CSV"
    @click="handleExport"
  >
    Export CSV
  </ActionButton>
</template>

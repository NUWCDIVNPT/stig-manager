<script setup>
import Button from 'primevue/button'
import { computed, useSlots } from 'vue'
import { exportDataTableCsv } from '../../shared/csv.js'

const props = defineProps({
  // Standard Actions
  showRefresh: {
    type: Boolean,
    default: true,
  },
  refreshLoading: {
    type: Boolean,
    default: false,
  },
  showExport: {
    type: Boolean,
    default: true,
  },
  /**
   * DataTable instance (template ref value). When provided, the export
   * action runs the shared exportDataTableCsv instead of emitting 'action'.
   */
  dt: {
    type: Object,
    default: null,
  },
  selectedItems: {
    type: [Array, Object],
    default: () => [],
  },
  totalCount: {
    type: Number,
    default: 0,
  },
  filteredCount: {
    type: Number,
    default: null,
  },
  showSelected: {
    type: Boolean,
    default: false,
  },
  /**
   * Custom left actions.
   * Structure: {
   *   key: string, (required) used for the action event name
   *   icon: string, (required)
   *   iconColor?: string, (CSS color applied to just the icon — use a theme variable, never a color literal)
   *   label?: string,
   *   title?: string,
   *   disabled?: boolean,
   *   loading?: boolean
   * }
   */
  actions: {
    type: Array,
    default: () => [],
  },

  /**
   * Custom right metrics.
   * Structure: {
   *   key: string, (required)
   *   value: string|number, (required)
   *   label?: string,
   *   icon?: string,
   *   iconSrc?: string,
   *   title?: string,
   *   class?: string|object,
   *   style?: string|object
   * }
   */
  metrics: {
    type: Array,
    default: () => [],
  },
  totalLabel: {
    type: String,
    default: 'rows',
  },
  totalIcon: {
    type: String,
    default: 'pi pi-list',
  },
  totalIconSrc: {
    type: String,
    default: '',
  },
})

const emit = defineEmits(['action', 'refresh'])
const slots = useSlots()

const resolvedActions = computed(() => {
  const base = [] // might not need this, not sure yet.

  // Add standard refresh if enabled
  if (props.showRefresh) {
    base.push({
      key: 'refresh',
      icon: 'pi pi-refresh',
      title: 'Reload this grid',
      loading: props.refreshLoading,
      disabled: props.refreshLoading,
    })
  }

  // Add standard export if enabled
  if (props.showExport) {
    base.push({
      key: 'export',
      icon: 'pi pi-download',
      label: 'CSV',
      title: 'Export to CSV',
    })
  }

  return [...base, ...props.actions]
})

const selectedCount = computed(() => {
  if (Array.isArray(props.selectedItems)) {
    return props.selectedItems.length
  }
  return props.selectedItems ? 1 : 0
})

function onActionClick(action) {
  if (action.key === 'refresh') {
    emit('refresh')
  }
  else if (action.key === 'export') {
    exportDataTableCsv(props.dt)
  }
  else {
    emit('action', action.key)
  }
}
</script>

<template>
  <div class="status-footer">
    <div class="status-footer__left">
      <Button
        v-for="action in resolvedActions"
        :key="action.key"
        :icon="action.icon"
        :loading="action.loading"
        :disabled="action.disabled"
        text
        class="status-footer__button"
        :class="{ 'status-footer__button--has-label': action.label }"
        :title="action.title"
        :label="action.label"
        :pt="action.iconColor ? { icon: { style: { color: action.iconColor } } } : undefined"
        @click="onActionClick(action)"
      />

      <template v-if="slots['left-extra']">
        <div class="status-footer__divider" />
        <slot name="left-extra" />
      </template>
    </div>

    <div class="status-footer__right">
      <template v-if="slots['right-extra']">
        <slot name="right-extra" />
        <div class="status-footer__divider" />
      </template>

      <div
        v-for="metric in metrics"
        :key="metric.key"
        class="status-footer__info-box"
        :class="[metric.class]"
        :style="metric.style"
        :title="metric.title"
      >
        <img
          v-if="metric.iconSrc"
          :src="metric.iconSrc"
          class="status-footer__info-icon status-footer__info-icon--img"
          alt=""
          aria-hidden="true"
        >
        <i
          v-else-if="metric.icon"
          class="status-footer__info-icon"
          :class="[metric.icon]"
          aria-hidden="true"
        />
        <span class="status-footer__info-value">{{ metric.value }}</span>
        <span v-if="metric.label" class="status-footer__info-label">{{ metric.label }}</span>
      </div>

      <div
        v-if="showSelected"
        class="status-footer__info-box status-footer__metric-selected"
        title="Selected rows"
      >
        <i class="status-footer__info-icon pi pi-check-square" aria-hidden="true" />
        <span class="status-footer__info-value">{{ selectedCount }}</span>
        <span class="status-footer__info-label">selected</span>
      </div>

      <div
        v-if="filteredCount !== null"
        class="status-footer__info-box status-footer__metric-total status-footer__metric-filtered"
        :title="`Filtered: showing ${filteredCount} of ${totalCount} ${totalLabel}`"
      >
        <i class="status-footer__info-icon pi pi-filter-fill" aria-hidden="true" />
        <span class="status-footer__info-value">{{ filteredCount }}</span>
        <span class="status-footer__info-label">of {{ totalCount }} {{ totalLabel }}</span>
      </div>
      <div
        v-else
        class="status-footer__info-box status-footer__metric-total"
        :title="`Total ${totalLabel}`"
      >
        <img
          v-if="totalIconSrc"
          :src="totalIconSrc"
          class="status-footer__info-icon status-footer__info-icon--img"
          alt=""
          aria-hidden="true"
        >
        <i v-else class="status-footer__info-icon" :class="totalIcon" aria-hidden="true" />
        <span class="status-footer__info-value">{{ totalCount }}</span>
        <span class="status-footer__info-label">{{ totalLabel }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.status-footer {
  --color-selection-green: rgb(34, 197, 94);
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0.3rem 0.4rem;
  background: var(--color-background-subtle);
  height: 35px;
}

.status-footer__left {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.status-footer__divider {
  display: flex;
  align-items: center;
  border-top: 1px solid var(--color-border-default);
  padding: 0 20px;
}

.status-footer__right {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}

.status-footer__button {
  height: 1.5rem;
  width: 1.75rem;
  color: var(--color-text-dim);
  white-space: nowrap;
  flex-shrink: 0;
}

.status-footer__button--has-label {
  width: auto;
  padding: 0 0.5rem;
}

.status-footer__button:hover {
  color: var(--color-primary-highlight);
  background: var(--color-button-hover-bg);
}

.status-footer__info-box {
  display: flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.1rem 0.25rem;
  background: var(--color-background-subtle);
  border: 1px solid var(--color-border-default);
  border-radius: 0.125rem;
  color: var(--color-text-primary);
}

.status-footer__metric-total {
  background: color-mix(in srgb, var(--color-primary-highlight) 8%, transparent);
  border-color: color-mix(in srgb, var(--color-primary-highlight) 8%, transparent);
}

/* A filter hides rows: stands out from the plain total so a remembered filter is noticed */
.status-footer__metric-filtered {
  background: color-mix(in srgb, var(--color-primary-highlight) 20%, transparent);
  border-color: var(--color-primary-highlight);
  border-radius: 4px;
}

.status-footer__metric-filtered .status-footer__info-label {
  color: var(--color-primary-highlight-light);
}

.status-footer__metric-selected {
  background: color-mix(in srgb, var(--color-selection-green) 8%, transparent);
  border-color: color-mix(in srgb, var(--color-selection-green) 8%, transparent);
}

.status-footer__metric-selected .status-footer__info-icon {
  color: var(--color-selection-green);
}

.status-footer__info-icon {
  color: var(--color-primary-highlight);
}

.status-footer__info-icon--img {
  width: 1em;
  height: 1em;
  object-fit: contain;
  display: inline-block;
}

.status-footer__info-value {
  font-weight: 600;
  color: var(--color-text-bright);
}

.status-footer__info-label {
  color: var(--color-text-dim);
  text-transform: lowercase;
}
</style>

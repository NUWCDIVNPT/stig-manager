<script setup>
import Popover from 'primevue/popover'
import { computed, ref } from 'vue'
import { useDismissPopovers } from '../../../shared/composables/useDismissPopovers.js'
import { TOOLTIPS } from '../../../shared/lib/tooltips.js'
import { headerPopoverPt } from '../lib/headerPopoverPt.js'

// The All STIGs title as a button, opening a list of STIGs to jump to in the grid
const props = defineProps({
  label: {
    type: String,
    required: true,
  },
  // [{ benchmarkId, revisionStr }]
  stigs: {
    type: Array,
    default: () => [],
  },
  // Returns the benchmarkId the grid is showing, or null. Asked on each open, since scrolling changes it.
  stigInView: {
    type: Function,
    default: () => null,
  },
})

const emit = defineEmits(['jump'])

const popover = ref()
const trigger = ref()
const isOpen = computed(() => popover.value?.visible ?? false)
const currentStig = ref(null)

// Popover focuses this item as it opens, which also scrolls the list to it
const focusedStig = computed(() => currentStig.value ?? props.stigs[0]?.benchmarkId)

useDismissPopovers(popover)

function toggle(event) {
  if (!isOpen.value) {
    currentStig.value = props.stigInView()
  }
  popover.value.toggle(event)
}

function jump(benchmarkId) {
  popover.value.hide()
  trigger.value.focus()
  emit('jump', benchmarkId)
}
</script>

<template>
  <button ref="trigger" v-tooltip.bottom="TOOLTIPS.assetReview.jumpToStig" type="button" class="stig-jump__trigger" aria-haspopup="true" :aria-expanded="isOpen" @click="toggle">
    {{ label }}
    <i class="pi pi-chevron-down stig-jump__caret" />
  </button>
  <Popover ref="popover" :dismissable="false" :pt="headerPopoverPt">
    <div class="stig-jump">
      <div v-tooltip.right="TOOLTIPS.assetReview.jumpToStig" class="stig-jump__heading">
        Jump to STIG
      </div>
      <ul class="stig-jump__list">
        <li v-for="stig in stigs" :key="stig.benchmarkId">
          <button
            v-tooltip.right="'Jump to the first rule of this STIG'"
            type="button" class="stig-jump__item" :class="{ 'stig-jump__item--current': stig.benchmarkId === currentStig }"
            :aria-current="stig.benchmarkId === currentStig" :autofocus="stig.benchmarkId === focusedStig" @click="jump(stig.benchmarkId)"
          >
            <span>{{ stig.benchmarkId }}</span>
            <span class="stig-jump__revision">{{ stig.revisionStr }}</span>
          </button>
        </li>
      </ul>
    </div>
  </Popover>
</template>

<style scoped>
.stig-jump__trigger {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
  flex-shrink: 0;
  padding: 0.3rem 0.5rem;
  /* The text stays where the plain title's is */
  margin-left: -0.5rem;
  border: none;
  border-radius: 4px;
  background: none;
  font-family: inherit;
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--color-text-primary);
  white-space: nowrap;
  cursor: pointer;
}

.stig-jump__trigger:hover {
  background: color-mix(in srgb, var(--color-background-light) 85%, transparent);
}

.stig-jump__caret {
  font-size: var(--icon-xs);
  color: var(--color-text-dim);
}

.stig-jump {
  padding: 0.4rem 0;
}

.stig-jump__heading {
  width: fit-content;
  padding: 0.35rem 0.9rem;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-dim);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

/* Same list height as the breadcrumb pulldowns */
.stig-jump__list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: min(35rem, 70vh);
  overflow-y: auto;
}

.stig-jump__item {
  display: flex;
  align-items: baseline;
  gap: 0.35rem;
  width: 100%;
  padding: 0.55rem 0.9rem;
  border: none;
  background: none;
  font-family: inherit;
  font-size: var(--text-md);
  color: var(--color-text-primary);
  text-align: left;
  cursor: pointer;
}

.stig-jump__item:hover,
.stig-jump__item:focus-visible {
  background: var(--color-bg-hover-strong);
}

.stig-jump__item--current {
  font-weight: 600;
  color: var(--color-text-bright);
  box-shadow: inset 3px 0 0 0 var(--color-primary-highlight);
}

.stig-jump__revision {
  font-size: var(--text-sm);
  color: var(--color-text-dim);
}
</style>

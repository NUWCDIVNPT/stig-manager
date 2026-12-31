<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import NotificationCard from '../../../../components/global/NotificationCard.vue'
import { useStigImportStore } from '../stores/stigImportStore.js'

const { state, isActive, counts, close, showResults, pause, resume } = useStigImportStore()
const router = useRouter()
const route = useRoute()

const title = computed(() => ({
  running: 'Importing STIGs…',
  paused: 'STIG Import Paused',
  done: 'STIG Import Complete',
})[state.phase])

const currentFile = computed(() => state.rows.find(row => row.status === 'running')?.filename)

function viewResults() {
  showResults()
  router.push({ name: 'admin-stigs' })
}

function goStigManagement() {
  close()
  router.push({ name: 'admin-stigs' })
}
</script>

<template>
  <NotificationCard @dismiss="close">
    <template #header>
      <span v-if="state.phase === 'paused'" class="pi pi-pause header-icon" />
      <span v-else-if="isActive" class="pi pi-spin pi-spinner header-icon" />
      <span v-else-if="counts.failed" class="pi pi-exclamation-circle header-icon header-icon--warn" />
      <span v-else class="pi pi-check-circle header-icon header-icon--done" />
      <span class="header-title">{{ title }}</span>
    </template>
    <template v-if="isActive" #close>
      <!-- hide close button while in progress -->
    </template>

    <template v-if="isActive">
      <div class="progress-track">
        <div class="progress-fill" :style="{ width: `${counts.percent}%` }" />
      </div>
      <div class="progress-meta">
        <span class="meta-count">{{ counts.processed }} / {{ counts.total }} files</span>
        <span class="meta-text">{{ state.phase === 'paused' ? 'Paused' : currentFile }}</span>
      </div>
      <div class="action-row">
        <button v-if="state.phase === 'running'" class="action-btn" @click="pause">
          <span class="pi pi-pause" />
          Pause
        </button>
        <button v-else class="action-btn" @click="resume">
          <span class="pi pi-play" />
          Resume
        </button>
      </div>
    </template>
    <template v-else>
      <div class="progress-meta">
        <span class="meta-count">
          {{ counts.processed }} file{{ counts.processed !== 1 ? 's' : '' }} processed{{ counts.failed ? `, ${counts.failed} error${counts.failed !== 1 ? 's' : ''}` : '' }}
        </span>
      </div>
      <div class="action-row">
        <button class="action-btn" @click="viewResults">
          <span class="pi pi-external-link" />
          View Results
        </button>
        <button v-if="route.name !== 'admin-stigs'" class="action-btn" @click="goStigManagement">
          <span class="pi pi-arrow-right" />
          Go to STIG Management
        </button>
      </div>
    </template>
  </NotificationCard>
</template>

<style scoped>
.header-icon {
  font-size: var(--text-xl);
  color: var(--color-text-dim);
  flex-shrink: 0;
}

.header-icon--done {
  color: var(--color-success);
}

.header-icon--warn {
  color: var(--color-warning-yellow);
}

.header-title {
  font-size: var(--text-xl);
  font-weight: 600;
  color: var(--color-text-primary);
  flex: 1;
}

.progress-track {
  height: 4px;
  background: var(--color-border-default);
  border-radius: 2px;
  overflow: hidden;
}

.progress-fill {
  height: 100%;
  background: var(--color-action-blue-dark);
  border-radius: 2px;
  transition: width 0.2s ease;
}

.progress-meta {
  display: flex;
  align-items: baseline;
  gap: 0.5rem;
}

.meta-count {
  font-size: var(--text-md);
  color: var(--color-text-dim);
  flex-shrink: 0;
}

.meta-text {
  font-size: var(--text-md);
  color: var(--color-text-dim);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.action-row {
  display: flex;
  gap: 0.5rem;
  margin-top: 0.25rem;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.4rem;
  padding: 0.35rem 0.75rem;
  font-size: var(--text-md);
  font-weight: 500;
  color: var(--color-action-blue);
  background: color-mix(in srgb, var(--color-action-blue-dark) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-action-blue-dark) 35%, transparent);
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}

.action-btn:hover {
  background: color-mix(in srgb, var(--color-action-blue-dark) 20%, transparent);
  color: var(--color-primary-highlight);
}
</style>

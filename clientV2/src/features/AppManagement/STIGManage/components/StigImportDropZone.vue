<script setup>
import { computed, ref } from 'vue'
import { formatExtensionList } from '../../../../shared/lib.js'
import { STIG_FILE_TYPES, useStigImportStore } from '../stores/stigImportStore.js'

defineProps({
  dragActive: { type: Boolean, required: true },
})

const { state, addFiles } = useStigImportStore()

const accept = STIG_FILE_TYPES.map(type => `.${type}`).join(',')
const fileInputRef = ref(null)
const hasFiles = computed(() => state.rows.length > 0)

function openFilePicker() {
  fileInputRef.value.click()
}

function onFileInput(event) {
  addFiles(event.target.files)
  event.target.value = '' // so the same file can be picked again
}
</script>

<template>
  <div v-if="!hasFiles" class="instructions-box">
    <i class="pi pi-info-circle instructions-box__icon" />
    <p class="instructions-box__text">
      Browse for or drop STIG ZIP archives (.zip) and XCCDF files (.xml), in any
      combination. Folders can be dropped too — their contents are scanned for
      matching files. ZIP archives are unpacked in the browser and each XML inside
      is uploaded individually.
    </p>
  </div>

  <div
    class="drop-zone"
    :class="{ 'drop-zone--active': dragActive, 'drop-zone--compact': hasFiles }"
    role="button"
    tabindex="0"
    @click="openFilePicker"
    @keydown.enter="openFilePicker"
    @keydown.space.prevent="openFilePicker"
  >
    <input
      ref="fileInputRef"
      type="file"
      :accept="accept"
      multiple
      class="drop-zone__input"
      @change="onFileInput"
    >

    <i class="pi pi-cloud-upload drop-zone__upload-icon" />
    <span class="drop-zone__prompt">
      <template v-if="dragActive">Drop files here</template>
      <template v-else-if="hasFiles">Drop more files or folders, or click to browse</template>
      <template v-else>Drag & drop files or folders here, or click to browse</template>
    </span>
    <span class="drop-zone__hint">Accepted formats: .zip · .xml — multiple files and folders allowed</span>
  </div>

  <div v-if="state.rejectedCount" class="rejected-note">
    <i class="pi pi-exclamation-triangle" />
    {{ state.rejectedCount }} unsupported file{{ state.rejectedCount === 1 ? '' : 's' }} ignored — only {{ formatExtensionList(STIG_FILE_TYPES) }} are accepted
  </div>
</template>

<style scoped>
.instructions-box {
  display: flex;
  align-items: flex-start;
  gap: 0.75rem;
  padding: 1rem 1.1rem;
  background: color-mix(in srgb, var(--color-action-blue-dark) 10%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-action-blue-dark) 25%, transparent);
  border-radius: 6px;
  flex-shrink: 0;
}

.instructions-box__icon {
  color: var(--color-action-blue-dark);
  font-size: var(--text-lg);
  margin-top: 0.15rem;
  flex-shrink: 0;
}

.instructions-box__text {
  margin: 0;
  font-size: var(--text-md);
  color: var(--color-text-primary);
  line-height: 1.6;
}

.drop-zone {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.75rem;
  padding: 2.5rem 1.5rem;
  border: 2px dashed var(--color-border-default);
  border-radius: 8px;
  cursor: pointer;
  background: color-mix(in srgb, var(--color-background-light) 30%, transparent);
  transition: border-color 0.15s, background 0.15s;
  flex: 1;
  min-height: 0;
  outline: none;
}

.drop-zone:hover,
.drop-zone:focus-visible {
  border-color: var(--color-primary-highlight);
  background: color-mix(in srgb, var(--color-primary-highlight) 5%, transparent);
}

.drop-zone--active {
  border-color: var(--color-primary-highlight);
  background: color-mix(in srgb, var(--color-primary-highlight) 10%, transparent);
}

.drop-zone--compact {
  flex: 0 0 auto;
  padding: 1.1rem 1.5rem;
  gap: 0.4rem;
}

.drop-zone--compact .drop-zone__upload-icon {
  font-size: var(--text-2xl);
}

.drop-zone__input {
  display: none;
}

.drop-zone__upload-icon {
  font-size: var(--text-display-lg);
  color: var(--color-text-dim);
  pointer-events: none;
}

.drop-zone__prompt {
  font-size: var(--text-lg);
  color: var(--color-text-primary);
  pointer-events: none;
}

.drop-zone__hint {
  font-size: var(--text-md);
  color: var(--color-text-dim);
  pointer-events: none;
}

.rejected-note {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  font-size: var(--text-md);
  color: var(--color-warning-yellow);
  flex-shrink: 0;
}
</style>

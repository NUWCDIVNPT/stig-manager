<script setup>
import Button from 'primevue/button'
import Checkbox from 'primevue/checkbox'
import Dialog from 'primevue/dialog'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { dangerBtnPt, frameDialogPt, primaryBtnPt, secondaryBtnPt } from '../../../../shared/lib/dialogPt.js'
import { readStoredValue, storeValue } from '../../../../shared/lib/localStorage.js'
import { useFileDropZone } from '../composables/useFileDropZone.js'
import { useStigImportStore } from '../stores/stigImportStore.js'
import StigImportDropZone from './StigImportDropZone.vue'
import StigImportFileTable from './StigImportFileTable.vue'
import StigImportProgress from './StigImportProgress.vue'

const REPLACE_KEY = 'stigImportClobber'

const { state, isActive, minimize, close, leavePage, addFiles, start, pause, resume } = useStigImportStore()
onBeforeUnmount(leavePage)

const replaceRevisions = ref(readStoredValue(REPLACE_KEY, 'false') === 'true')
watch(replaceRevisions, value => storeValue(REPLACE_KEY, String(value)))

// The whole body takes drops, not just the drop zone
const { dragActive, onDragOver, onDragLeave, onDrop } = useFileDropZone({
  onFiles: addFiles,
  enabled: () => state.phase === 'pick',
})

const importLabel = computed(() => (state.rows.length > 1 ? `Import ${state.rows.length} files` : 'Import'))

const checkboxPt = {
  box: ({ context }) => ({
    style: `background-color: transparent; border-color: var(--color-border-hover); ${context.checked ? 'background-color: var(--color-primary-highlight); border-color: var(--color-primary-highlight);' : ''}`,
  }),
}
</script>

<template>
  <Dialog
    :visible="state.view === 'dialog'"
    modal
    :draggable="false"
    :close-on-escape="!isActive"
    :style="{ width: '1080px', maxWidth: '95vw', height: '640px', maxHeight: '95vh' }"
    :pt="frameDialogPt"
    @update:visible="close"
  >
    <template #header>
      <div class="modal-header">
        <div class="modal-header-icon">
          <i class="pi pi-upload" />
        </div>
        <div class="modal-header-title">
          Import STIG ZIP Archives or XCCDF Files
        </div>
      </div>
    </template>

    <template #closebutton>
      <button
        v-if="isActive"
        type="button"
        class="dialog-header-icon"
        aria-label="Minimize"
        title="Minimize (keep importing in the background)"
        @click="minimize"
      >
        <span class="dialog-header-icon__minimize-bar" />
      </button>
      <button
        type="button"
        class="dialog-header-icon"
        aria-label="Close"
        :title="isActive ? 'Stop import and close' : 'Close'"
        @click="close"
      >
        <span class="pi pi-times" />
      </button>
    </template>

    <div
      class="modal-body"
      :class="{ 'modal-body--drop-active': dragActive }"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <StigImportDropZone v-if="state.phase === 'pick'" :drag-active="dragActive" />
      <StigImportFileTable v-if="state.rows.length" />
      <StigImportProgress v-if="state.phase !== 'pick'" />

      <div v-if="state.phase === 'pick'" class="checkbox-row">
        <Checkbox
          v-model="replaceRevisions"
          input-id="replace-revisions"
          :binary="true"
          :pt="checkboxPt"
        />
        <label for="replace-revisions" class="checkbox-label">
          Replace existing Revisions
        </label>
      </div>
    </div>

    <template #footer>
      <div class="modal-footer">
        <template v-if="state.phase === 'pick'">
          <Button label="Cancel" :pt="secondaryBtnPt" @click="close" />
          <Button
            :label="importLabel"
            icon="pi pi-upload"
            :pt="primaryBtnPt"
            :disabled="!state.rows.length"
            @click="start(replaceRevisions)"
          />
        </template>

        <template v-else-if="isActive">
          <Button
            label="Run in Background"
            icon="pi pi-window-minimize"
            :pt="secondaryBtnPt"
            @click="minimize"
          />
          <Button
            v-if="state.phase === 'running'"
            label="Pause"
            icon="pi pi-pause"
            title="Finish the current file, then wait"
            :pt="secondaryBtnPt"
            @click="pause"
          />
          <Button
            v-else
            label="Resume"
            icon="pi pi-play"
            :pt="primaryBtnPt"
            @click="resume"
          />
          <Button
            label="Stop"
            icon="pi pi-stop-circle"
            title="Abort the in-flight file and close"
            severity="danger"
            :pt="dangerBtnPt"
            @click="close"
          />
        </template>

        <Button v-else label="Close" :pt="primaryBtnPt" @click="close" />
      </div>
    </template>
  </Dialog>
</template>

<style scoped>
.modal-header {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  padding: 1rem 1.1rem;
}

.modal-header-icon {
  width: 2rem;
  height: 2rem;
  border-radius: 50%;
  background: color-mix(in srgb, var(--color-action-blue) 20%, transparent);
  border: 1px solid color-mix(in srgb, var(--color-action-blue) 40%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--color-action-blue);
  flex-shrink: 0;
}

.modal-header-title {
  font-size: var(--text-xl);
  font-weight: 700;
  color: var(--color-text-bright);
}

.modal-body {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1.25rem;
  flex: 1;
  min-height: 0;
}

.modal-body--drop-active {
  outline: 2px dashed var(--color-primary-highlight);
  outline-offset: -6px;
  background: color-mix(in srgb, var(--color-primary-highlight) 5%, transparent);
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  flex-shrink: 0;
}

.checkbox-label {
  font-size: var(--text-md);
  color: var(--color-text-primary);
  cursor: pointer;
  user-select: none;
}

.dialog-header-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 2rem;
  height: 2rem;
  padding: 0;
  border: none;
  background: transparent;
  color: var(--color-text-dim);
  border-radius: 4px;
  cursor: pointer;
  transition: background-color 0.15s, color 0.15s;
}

.dialog-header-icon:hover {
  background: color-mix(in srgb, var(--color-text-primary) 12%, transparent);
  color: var(--color-text-primary);
}

.dialog-header-icon:focus-visible {
  outline: 2px solid var(--color-action-blue);
  outline-offset: 1px;
}

.dialog-header-icon__minimize-bar {
  display: block;
  width: 12px;
  height: 2px;
  background: currentColor;
  border-radius: 1px;
}

.modal-footer {
  display: flex;
  align-items: center;
  gap: 0.8rem;
  padding: 0.9rem 1.1rem;
  justify-content: flex-end;
  min-height: 3.5rem;
}
</style>

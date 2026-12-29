<script setup>
import InputText from 'primevue/inputtext'
import { ref, shallowRef } from 'vue'
import DeleteModal from './DeleteModal.vue'

const props = defineProps({
  modelValue: {
    type: Array,
    required: true,
  },
})

const emit = defineEmits(['update:modelValue', 'save'])

const deleteModalVisible = ref(false)
const pendingDeleteRow = shallowRef(null)

// Rows have no id, so give each row object its own key. Keying by position would
// leave the cursor on a different row when the parent replaces the rows.
const rowKeys = new WeakMap()
let nextRowKey = 0
function rowKey(row) {
  if (!rowKeys.has(row)) {
    rowKeys.set(row, nextRowKey++)
  }
  return rowKeys.get(row)
}

function addRow() {
  const arr = [...props.modelValue]
  arr.push({ key: '', value: '' })
  emit('update:modelValue', arr)
}

function removeRow(row) {
  emit('update:modelValue', props.modelValue.filter(r => r !== row))
  emit('save')
}

function confirmRemoveRow(row) {
  if (!row.key.trim() && !row.value.trim()) {
    removeRow(row)
    return
  }
  pendingDeleteRow.value = row
  deleteModalVisible.value = true
}

function onDeleteConfirmed() {
  removeRow(pendingDeleteRow.value)
  pendingDeleteRow.value = null
}
</script>

<template>
  <div class="metadata-editor">
    <div class="field-header-row">
      <span class="flabel">Metadata</span>
      <button class="meta-add-btn" title="Add metadata key" @click="addRow">
        <i class="pi pi-plus" /> Add
      </button>
    </div>

    <div class="meta-content-area">
      <div class="meta-grid">
        <template v-for="row in modelValue" :key="rowKey(row)">
          <InputText
            v-model="row.key"
            placeholder="Key"
            class="meta-input"
            :invalid="!row.key?.trim() && !!row.value?.trim()"
            @blur="emit('save')"
          />
          <InputText v-model="row.value" placeholder="Value" class="meta-input" @blur="emit('save')" />
          <button class="meta-del" title="Remove" @click="confirmRemoveRow(row)">
            <i class="pi pi-times" />
          </button>
        </template>
        <div v-if="modelValue.length === 0" style="grid-column: 1 / -1; padding: 1.5rem; color: var(--color-text-dim); text-align: center; font-size: var(--text-sm); opacity: 0.7;">
          No metadata assigned.
        </div>
      </div>
    </div>

    <DeleteModal
      v-model:visible="deleteModalVisible"
      title="Remove Metadata"
      :message="`Remove the '${pendingDeleteRow?.key || 'this'}' metadata key and its value?`"
      @confirm="onDeleteConfirmed"
    />
  </div>
</template>

<style scoped>
.metadata-editor {
  display: flex;
  flex-direction: column;
  gap: 0.35rem;
  min-height: 0;
  flex: 1;
}

.field-header-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.flabel {
  font-size: var(--text-md);
  font-weight: 600;
  color: var(--color-text-primary);
  text-transform: none;
  letter-spacing: normal;
}

.meta-content-area {
  flex: 1;
  display: flex;
  flex-direction: column;
  border: 1px solid var(--color-border-default);
  border-radius: 6px;
  background: var(--color-background-light);
  overflow: hidden;
  min-height: 0;
}

.meta-grid {
  display: grid;
  grid-template-columns: 1fr 1fr auto;
  gap: 0.5rem;
  padding: 0.75rem;
  overflow-y: auto;
  flex: 1;
  align-content: start;
}

.meta-input {
  width: 100%;
  font-size: var(--text-md);
  background: var(--color-background-light);
  color: var(--color-text-primary);
  border-color: var(--color-border-default);
}

.meta-input.p-invalid {
  border-color: #f87171 !important;
  box-shadow: 0 0 0 1px rgba(248, 113, 113, 0.4) !important;
}

.meta-del {
  background: transparent;
  border: none;
  color: var(--color-text-dim);
  cursor: pointer;
  padding: 0.2rem;
  border-radius: 3px;
  font-size: var(--icon-xs);
  transition: color 0.15s;
  display: flex;
  align-items: center;
}

.meta-del:hover {
  color: #f87171;
}

.meta-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  background: var(--color-background-dark);
  border: 1px solid var(--color-border-default);
  border-radius: 4px;
  color: var(--color-text-primary);
  font-size: var(--text-md);
  font-weight: 550;
  padding: 0.35rem 0.75rem;
  cursor: pointer;
  transition: all 0.15s;
}

.meta-add-btn i {
  font-size: var(--text-md);
  color: var(--color-text-dim);
}

.meta-add-btn:hover {
  border-color: var(--color-border-hover);
  color: var(--color-text-bright);
}

.meta-add-btn:hover i {
  color: var(--color-text-bright);
}
</style>

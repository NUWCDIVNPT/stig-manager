import { ref } from 'vue'

// Recursively collects File objects from a dropped file/directory entry
async function collectFilesFromEntry(entry, out) {
  if (entry.isFile) {
    const file = await new Promise((resolve, reject) => entry.file(resolve, reject))
    out.push(file)
  }
  else if (entry.isDirectory) {
    const reader = entry.createReader()
    let batch
    do {
      // readEntries returns at most ~100 entries per call; loop until drained
      batch = await new Promise((resolve, reject) => reader.readEntries(resolve, reject))
      await Promise.all(batch.map(child => collectFilesFromEntry(child, out)))
    } while (batch.length)
  }
}

async function droppedFiles(dataTransfer) {
  // Entries must be captured synchronously, before the first await
  const entries = [...dataTransfer?.items ?? []].map(item => item.webkitGetAsEntry?.()).filter(Boolean)
  if (!entries.length) {
    return [...dataTransfer?.files ?? []]
  }
  const files = []
  // An unreadable entry is skipped
  await Promise.all(entries.map(entry => collectFilesFromEntry(entry, files).catch(() => {})))
  return files
}

/**
 * Drag handlers for an element that takes dropped files and folders (scanned recursively).
 * `onFiles` gets every file dropped and decides which to accept; nothing is taken while
 * `enabled()` is false.
 */
export function useFileDropZone({ onFiles, enabled = () => true }) {
  const dragActive = ref(false)

  // Always prevent the default, or a stray drop would navigate the page
  function onDragOver(event) {
    event.preventDefault()
    dragActive.value = enabled()
  }

  function onDragLeave(event) {
    // dragleave also fires when moving between children
    if (!event.currentTarget.contains(event.relatedTarget)) {
      dragActive.value = false
    }
  }

  async function onDrop(event) {
    event.preventDefault()
    dragActive.value = false
    if (enabled()) {
      onFiles(await droppedFiles(event.dataTransfer))
    }
  }

  return { dragActive, onDragOver, onDragLeave, onDrop }
}

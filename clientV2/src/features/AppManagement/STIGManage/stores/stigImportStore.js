import JSZip from 'jszip'
import { computed, reactive } from 'vue'
import { useNotifications } from '../../../../shared/composables/useNotifications.js'
import { fileExtension } from '../../../../shared/lib.js'
import { MAX_ZIP_DEPTH } from '../../../../shared/lib/zipFiles.js'
import { importStigFile } from '../api/stigsAdminApi.js'
import StigImportProgressNotification from '../components/StigImportProgressNotification.vue'
import { ROW_STATUS } from '../lib/stigImportStatus.js'

// Module-level so a running import survives its dialog, and the whole page, unmounting
const state = reactive({
  view: 'closed', // where the import shows: 'closed' | 'dialog' | 'card'
  phase: 'pick', // 'pick' | 'running' | 'paused' | 'done'
  stopped: false,
  rejectedCount: 0, // unsupported files in the last batch added
  rows: [], // see makeRow
})

const isActive = computed(() => state.phase === 'running' || state.phase === 'paused')

const counts = computed(() => {
  const byStatus = Object.fromEntries(Object.keys(ROW_STATUS).map(status => [status, 0]))
  for (const row of state.rows) {
    byStatus[row.status]++
  }
  const total = state.rows.length
  const processed = total - byStatus.pending - byStatus.running
  // percent can step back when a zip opens and the total grows
  return { ...byStatus, total, processed, percent: total ? Math.round((processed / total) * 100) : 0 }
})

// ── Where the import shows ───────────────────────────────────────────────────
const notifs = useNotifications()
let cardId = null

function show(view) {
  notifs.remove(cardId)
  cardId = view === 'card' ? notifs.push(StigImportProgressNotification) : null
  state.view = view
}

// The import still going if there is one, else a blank picker
function open() {
  if (!isActive.value) {
    Object.assign(state, { phase: 'pick', stopped: false, rejectedCount: 0, rows: [] })
  }
  show('dialog')
}

function minimize() {
  show('card')
}

function showResults() {
  show('dialog')
}

// Closing stops an import that is still going; minimize keeps it
function close() {
  if (isActive.value) {
    stop()
  }
  show('closed')
}

// Browser Back can leave the page with the dialog open
function leavePage() {
  if (state.view === 'dialog') {
    show(isActive.value ? 'card' : 'closed')
  }
}

// ── Picking files ────────────────────────────────────────────────────────────
// What to do with each file type. Add one here to accept and process it.
const PROCESSORS = { xml: uploadXml, zip: unpackZip }
export const STIG_FILE_TYPES = Object.keys(PROCESSORS)

// getBlob is a function so the file itself stays out of the reactive proxy
function makeRow({ id, filename, getBlob, size = null, source = '', depth = 0 }) {
  return { id, filename, getBlob, size, source, depth, type: fileExtension(filename), status: 'pending', message: '', detail: '' }
}

function addFiles(files) {
  if (state.phase !== 'pick') {
    return
  }
  const rows = new Map(state.rows.map(row => [row.id, row]))
  state.rejectedCount = 0
  for (const file of files) {
    const id = `${file.name}::${file.size}`
    if (!STIG_FILE_TYPES.includes(fileExtension(file.name))) {
      state.rejectedCount++
    }
    else if (!rows.has(id)) {
      rows.set(id, makeRow({ id, filename: file.name, size: file.size, getBlob: () => file }))
    }
  }
  state.rows = [...rows.values()]
}

function removeFile(id) {
  state.rows = state.rows.filter(row => row.id !== id)
}

function clearFiles() {
  state.rows = []
  state.rejectedCount = 0
}

// ── Running the import ───────────────────────────────────────────────────────
let abortController = null
let endPause = null

async function start(clobber) {
  state.phase = 'running'
  abortController = new AbortController()
  const options = { clobber, signal: abortController.signal }
  try {
    let row = await nextRow()
    while (row) {
      row.status = 'running'
      await PROCESSORS[row.type](row, options)
      row = await nextRow()
    }
  }
  finally {
    state.phase = 'done'
  }
}

// The next file to process, once any pause is over; nothing when stopped or finished
async function nextRow() {
  const row = state.rows.find(r => r.status === 'pending')
  if (row && state.phase === 'paused' && !state.stopped) {
    await new Promise((resolve) => {
      endPause = resolve
    })
  }
  return state.stopped ? undefined : row
}

// Takes effect once the current file finishes
function pause() {
  if (state.phase === 'running') {
    state.phase = 'paused'
  }
}

function resume() {
  if (state.phase === 'paused') {
    state.phase = 'running'
    endPause?.()
  }
}

function stop() {
  state.stopped = true
  abortController.abort()
  resume() // a paused import has to move on to end
}

function fail(row, message, detail = '') {
  Object.assign(row, { status: 'failed', message, detail })
}

async function uploadXml(row, { clobber, signal }) {
  try {
    const result = await importStigFile(await row.getBlob(), row.filename, clobber, signal)
    row.status = result?.action ?? 'inserted'
    row.message = result?.revisionStr ? `${row.status} (${result.revisionStr})` : row.status
  }
  catch (err) {
    if (state.stopped) {
      row.status = 'pending'
      return
    }
    const body = typeof err?.body === 'string' ? { error: err.body } : err?.body
    fail(row, body?.error || body?.message || err?.message || 'Upload failed', body?.detail)
  }
}

// Swaps a zip's row for rows of the files inside it, which are then processed in turn
async function unpackZip(row) {
  if (row.depth > MAX_ZIP_DEPTH) {
    fail(row, `Nested more than ${MAX_ZIP_DEPTH} levels deep`)
    return
  }
  let zip
  try {
    zip = await JSZip.loadAsync(await row.getBlob())
  }
  catch {
    fail(row, 'Could not open ZIP archive')
    return
  }

  const inside = Object.entries(zip.files)
    .filter(([path, entry]) => !entry.dir && STIG_FILE_TYPES.includes(fileExtension(path)))
    .map(([path, entry]) => makeRow({
      id: `${row.id}::${path}`,
      filename: path.split('/').pop(),
      getBlob: () => entry.async('blob'),
      source: row.source ? `${row.source} → ${row.filename}` : row.filename,
      depth: row.depth + 1,
    }))
  if (!inside.length) {
    fail(row, 'No XML files found in archive')
    return
  }
  // A new array: the table's virtual scroller misses in-place changes
  state.rows = state.rows.flatMap(r => (r.id === row.id ? inside : [r]))
}

export function useStigImportStore() {
  return { state, isActive, counts, open, minimize, showResults, close, leavePage, addFiles, removeFile, clearFiles, start, pause, resume }
}

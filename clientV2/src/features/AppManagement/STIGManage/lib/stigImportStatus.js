// How a finished file ended. A new one added here shows up in the table, the counts and the summary.
const RESULTS = {
  inserted: { label: 'inserted', icon: 'pi pi-check-circle', color: 'var(--color-action-green)' },
  replaced: { label: 'replaced', icon: 'pi pi-check-circle', color: 'var(--color-action-green)' },
  preserved: { label: 'preserved', icon: 'pi pi-minus-circle', color: 'var(--color-text-dim)' },
  failed: { label: 'failed', icon: 'pi pi-times-circle', color: 'var(--color-action-red)' },
}

export const RESULT_STATUSES = Object.keys(RESULTS)

// Every status a file's row can have
export const ROW_STATUS = {
  pending: { label: 'not processed', icon: 'pi pi-circle', color: 'var(--color-text-dim)' },
  running: { label: 'processing', icon: 'pi pi-spin pi-spinner', color: 'var(--color-text-primary)' },
  ...RESULTS,
}

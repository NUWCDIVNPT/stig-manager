import { assessedResults, isReviewComplete } from '../../../shared/lib/reviewFormUtils.js'

export function statusLabel(row) {
  return (row?.status?.label || row?.status || '').toLowerCase()
}

function hasAssessment(row) {
  return assessedResults.includes(row?.result)
}

// All STIGs can mix in rows the user can only read
const isReadOnly = row => row?.access === 'r'

// A rule in two STIGs has a row in each but one review, so it counts once
const oncePerRule = rows => [...new Map(rows.map(row => [row.ruleId, row])).values()]

// Submit All: rows that are `saved` AND complete become eligible. Everything
// else is bucketed for the confirm dialog's skip breakdown.
export function planSubmitAll(rows = [], fieldSettings) {
  const eligible = []
  const skip = { unreviewed: 0, incomplete: 0, submitted: 0, accepted: 0, rejected: 0, readOnly: 0 }
  for (const row of rows) {
    const status = statusLabel(row)
    if (isReadOnly(row)) {
      skip.readOnly++
    }
    else if (status === 'saved' && isReviewComplete(row, fieldSettings)) {
      eligible.push(row)
    }
    else if (status === 'submitted') {
      skip.submitted++
    }
    else if (status === 'accepted') {
      skip.accepted++
    }
    else if (status === 'rejected') {
      skip.rejected++
    }
    else if (!hasAssessment(row)) {
      skip.unreviewed++
    }
    else {
      skip.incomplete++
    }
  }
  const skipLines = [
    { label: 'unreviewed', count: skip.unreviewed },
    { label: 'incomplete', count: skip.incomplete },
    { label: 'read only', count: skip.readOnly },
  ].filter(line => line.count > 0)
  return { eligible: oncePerRule(eligible), skip, skipLines }
}

// Accept All: rows currently `submitted` become eligible.
export function planAcceptAll(rows = []) {
  const eligible = []
  let notSubmitted = 0
  let readOnly = 0
  for (const row of rows) {
    if (isReadOnly(row)) {
      readOnly++
    }
    else if (statusLabel(row) === 'submitted') {
      eligible.push(row)
    }
    else {
      notSubmitted++
    }
  }
  const skipLines = [
    { label: 'not submitted', count: notSubmitted },
    { label: 'read only', count: readOnly },
  ].filter(line => line.count > 0)
  return { eligible: oncePerRule(eligible), skip: { notSubmitted }, skipLines }
}

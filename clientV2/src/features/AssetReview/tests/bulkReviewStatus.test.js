import { describe, expect, it } from 'vitest'
import { planAcceptAll, planSubmitAll, statusLabel } from '../lib/bulkReviewStatus.js'

const fieldSettings = {
  detail: { enabled: 'always', required: 'always' },
  comment: { enabled: 'always', required: 'findings' },
}

function row(over) {
  return { ruleId: 'r', result: 'pass', detail: 'd', comment: '', status: 'saved', ...over }
}

describe('statusLabel', () => {
  it('reads a plain string status', () => {
    expect(statusLabel({ status: 'Submitted' })).toBe('submitted')
  })
  it('reads an object label status', () => {
    expect(statusLabel({ status: { label: 'Rejected' } })).toBe('rejected')
  })
  it('returns empty string when absent', () => {
    expect(statusLabel({})).toBe('')
  })
})

describe('planSubmitAll', () => {
  it('marks saved + complete rows eligible', () => {
    const { eligible } = planSubmitAll([row({ ruleId: 'r1' })], fieldSettings)
    expect(eligible.map(r => r.ruleId)).toEqual(['r1'])
  })

  it('skips saved rows missing a required field as incomplete', () => {
    const rows = [row({ ruleId: 'r1', result: 'fail', comment: '' })]
    const { eligible, skip } = planSubmitAll(rows, fieldSettings)
    expect(eligible).toHaveLength(0)
    expect(skip.incomplete).toBe(1)
  })

  it('counts rows without an assessed result as unreviewed', () => {
    const { skip } = planSubmitAll([row({ result: 'notchecked', status: '' })], fieldSettings)
    expect(skip.unreviewed).toBe(1)
  })

  it('buckets already-processed statuses without submitting them', () => {
    const rows = [
      row({ ruleId: 'r1', status: 'submitted' }),
      row({ ruleId: 'r2', status: 'accepted' }),
      row({ ruleId: 'r3', status: { label: 'rejected' } }),
    ]
    const { eligible, skip } = planSubmitAll(rows, fieldSettings)
    expect(eligible).toHaveLength(0)
    expect(skip).toMatchObject({ submitted: 1, accepted: 1, rejected: 1 })
  })

  it('reads status from an object label', () => {
    const { eligible } = planSubmitAll([row({ status: { label: 'saved' } })], fieldSettings)
    expect(eligible).toHaveLength(1)
  })

  it('exposes only the nonzero unreviewed/incomplete skip lines for the dialog', () => {
    const rows = [
      row({ ruleId: 'r1', result: 'fail', comment: '' }), // incomplete
      row({ ruleId: 'r2', result: 'notchecked', status: '' }), // unreviewed
      row({ ruleId: 'r3', status: 'submitted' }), // already processed — not surfaced
    ]
    const { skipLines } = planSubmitAll(rows, fieldSettings)
    expect(skipLines).toEqual([
      { label: 'unreviewed', count: 1 },
      { label: 'incomplete', count: 1 },
    ])
  })

  it('skips read-only rows, whatever their status, and says so', () => {
    const rows = [
      row({ ruleId: 'r1', access: 'rw' }),
      row({ ruleId: 'r2', access: 'r' }),
      row({ ruleId: 'r3', access: 'r', status: 'submitted' }),
    ]
    const { eligible, skipLines } = planSubmitAll(rows, fieldSettings)
    expect(eligible.map(r => r.ruleId)).toEqual(['r1'])
    expect(skipLines).toEqual([{ label: 'read only', count: 2 }])
  })

  it('counts a rule in two STIGs once', () => {
    const rows = [
      row({ ruleId: 'r1', benchmarkId: 'STIG_A', access: 'rw' }),
      row({ ruleId: 'r1', benchmarkId: 'STIG_B', access: 'rw' }),
      row({ ruleId: 'r2', benchmarkId: 'STIG_B', access: 'rw' }),
    ]
    const { eligible, skipLines } = planSubmitAll(rows, fieldSettings)
    expect(eligible.map(r => r.ruleId)).toEqual(['r1', 'r2'])
    expect(skipLines).toEqual([])
  })

  it.each([
    ['writable row first', ['rw', 'r']],
    ['read-only row first', ['r', 'rw']],
  ])('does not also skip a rule as read only when another STIG makes it writable (%s)', (_, [first, second]) => {
    const { eligible, skipLines } = planSubmitAll([
      row({ ruleId: 'r1', benchmarkId: 'STIG_A', access: first }),
      row({ ruleId: 'r1', benchmarkId: 'STIG_B', access: second }),
    ], fieldSettings)
    expect(eligible.map(r => r.ruleId)).toEqual(['r1'])
    expect(skipLines).toEqual([])
  })

  it('counts a skipped rule in two STIGs once', () => {
    const { skipLines } = planSubmitAll([
      row({ ruleId: 'r1', benchmarkId: 'STIG_A', access: 'r' }),
      row({ ruleId: 'r1', benchmarkId: 'STIG_B', access: 'r' }),
      row({ ruleId: 'r2', benchmarkId: 'STIG_A', access: 'rw', result: 'notchecked', status: '' }),
      row({ ruleId: 'r2', benchmarkId: 'STIG_B', access: 'rw', result: 'notchecked', status: '' }),
    ], fieldSettings)
    expect(skipLines).toEqual([
      { label: 'unreviewed', count: 1 },
      { label: 'read only', count: 1 },
    ])
  })

  it('returns no skip lines when every row is eligible', () => {
    const { skipLines } = planSubmitAll([row({ ruleId: 'r1' })], fieldSettings)
    expect(skipLines).toEqual([])
  })
})

describe('planAcceptAll', () => {
  it('marks submitted rows eligible and counts the rest', () => {
    const rows = [
      row({ ruleId: 'r1', status: 'submitted' }),
      row({ ruleId: 'r2', status: 'saved' }),
      row({ ruleId: 'r3', status: { label: 'rejected' } }),
    ]
    const { eligible, skip } = planAcceptAll(rows)
    expect(eligible.map(r => r.ruleId)).toEqual(['r1'])
    expect(skip.notSubmitted).toBe(2)
  })

  it('skips read-only rows and says so', () => {
    const { eligible, skipLines } = planAcceptAll([
      row({ ruleId: 'r1', status: 'submitted', access: 'rw' }),
      row({ ruleId: 'r2', status: 'submitted', access: 'r' }),
    ])
    expect(eligible.map(r => r.ruleId)).toEqual(['r1'])
    expect(skipLines).toEqual([{ label: 'read only', count: 1 }])
  })

  it('counts a rule in two STIGs once', () => {
    const { eligible } = planAcceptAll([
      row({ ruleId: 'r1', benchmarkId: 'STIG_A', status: 'submitted' }),
      row({ ruleId: 'r1', benchmarkId: 'STIG_B', status: 'submitted' }),
    ])
    expect(eligible).toHaveLength(1)
  })

  it('does not also skip a rule as read only when another STIG makes it writable', () => {
    const { eligible, skipLines } = planAcceptAll([
      row({ ruleId: 'r1', benchmarkId: 'STIG_A', status: 'submitted', access: 'rw' }),
      row({ ruleId: 'r1', benchmarkId: 'STIG_B', status: 'submitted', access: 'r' }),
    ])
    expect(eligible).toHaveLength(1)
    expect(skipLines).toEqual([])
  })

  it('exposes a not-submitted skip line', () => {
    const { skipLines } = planAcceptAll([row({ ruleId: 'r1', status: 'submitted' }), row({ ruleId: 'r2', status: 'saved' })])
    expect(skipLines).toEqual([{ label: 'not submitted', count: 1 }])
  })
})

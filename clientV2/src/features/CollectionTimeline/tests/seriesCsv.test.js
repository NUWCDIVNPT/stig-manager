import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SRC_ROOT } from '../../../testUtils/sourceFiles.js'
import { seriesFields, seriesToCsv } from '../lib/seriesCsv.js'

const stigRow = {
  snapshotAt: '2026-06-01T04:00:00.000Z',
  benchmarkId: 'VPN_SRG_TEST',
  revisionStr: 'V1R1',
  assetCount: 3,
  ruleCount: 81,
  assessedCount: 40,
  saved: 5,
  submitted: 10,
  accepted: 20,
  rejected: 1,
  highCount: 2,
  mediumCount: 4,
  lowCount: 1,
  assignedHighCount: 30,
}

describe('seriesFields', () => {
  it('identifies stig rows by Benchmark and Revision, collection rows by inventory counts', () => {
    const stig = seriesFields('stig').map(f => f.header)
    expect(stig).toContain('Benchmark')
    expect(stig).toContain('Revision')
    const collection = seriesFields('collection').map(f => f.header)
    expect(collection).toContain('STIGs')
    expect(collection).not.toContain('Benchmark')
  })

  it('starts every dimension with the snapshot date and live-state flag', () => {
    for (const dim of ['collection', 'stig', 'stigAsset']) {
      const headers = seriesFields(dim).map(f => f.header)
      expect(headers.slice(0, 2)).toEqual(['Snapshot Date', 'Current State'])
    }
  })
})

describe('seriesToCsv', () => {
  it('emits ISO dates, row values under the right headers, and empty cells for absent fields', () => {
    const csv = seriesToCsv([stigRow], 'stig')
    const [header, row] = csv.split('\n')
    const cols = header.split(',')
    const vals = row.split(',')
    const get = h => vals[cols.indexOf(h)]
    expect(get('Snapshot Date')).toBe('2026-06-01T04:00:00Z')
    expect(get('Benchmark')).toBe('VPN_SRG_TEST')
    expect(get('Checks')).toBe('81')
    expect(get('CAT 1 Findings')).toBe('2')
    expect(get('Assigned CAT 1')).toBe('30')
    // Snapshot row, not the appended live point.
    expect(get('Current State')).toBe('')
    // Counter absent on a row -> empty cell, not undefined.
    expect(get('Assessed CAT 1')).toBe('')
  })

  it('marks the appended live current-state point', () => {
    const csv = seriesToCsv([{ ...stigRow, isCurrent: true }], 'stig')
    const [header, row] = csv.split('\n')
    const idx = header.split(',').indexOf('Current State')
    expect(row.split(',')[idx]).toBe('true')
  })

  it('escapes delimiter-bearing values via the shared csv helper', () => {
    const csv = seriesToCsv(
      [{ snapshotAt: '2026-06-01T04:00:00.000Z', benchmarkId: 'A, B', assetCount: 2 }],
      'stig',
    )
    expect(csv.split('\n')[1]).toContain('"A, B"')
  })

  it('names the charted Asset in the third column of an Asset view export', () => {
    const csv = seriesToCsv([stigRow], 'stigAsset', { assetName: 'host-01' })
    const [header, row] = csv.split('\n')
    expect(header.split(',').slice(0, 4)).toEqual(['Snapshot Date', 'Current State', 'Asset', 'Benchmark'])
    expect(row.split(',')[2]).toBe('host-01')
  })

  it('leads with the Marking column when a marking is given, and has none otherwise', () => {
    const [header, row] = seriesToCsv([stigRow], 'stig', { marking: '(U)' }).split('\n')
    expect(header.split(',').slice(0, 2)).toEqual(['Marking', 'Snapshot Date'])
    expect(row.split(',')[0]).toBe('(U)')
    expect(seriesToCsv([stigRow], 'stig').split('\n')[0].split(',')[0]).toBe('Snapshot Date')
  })

  it('has no Asset column outside the Asset view', () => {
    expect(seriesFields('stig').map(f => f.header)).not.toContain('Asset')
    expect(seriesFields('collection').map(f => f.header)).not.toContain('Asset')
  })

  it('exports every captured count and the review-age timestamps', () => {
    const row = { ...stigRow, notchecked: 7, notselected: 1, informational: 2, error: 3, unknown: 4, fixed: 5, minTs: '2026-01-02T03:04:05.000Z', maxTs: '2026-05-06T07:08:09.000Z', maxTouchTs: null }
    const [header, line] = seriesToCsv([row], 'stig').split('\n')
    const cols = header.split(',')
    const get = h => line.split(',')[cols.indexOf(h)]
    expect(get('Not Reviewed')).toBe('7')
    expect(get('Not Selected')).toBe('1')
    expect(get('Informational')).toBe('2')
    expect(get('Error')).toBe('3')
    expect(get('Unknown')).toBe('4')
    expect(get('Fixed')).toBe('5')
    expect(get('Oldest Review')).toBe('2026-01-02T03:04:05Z')
    expect(get('Newest Review')).toBe('2026-05-06T07:08:09Z')
    expect(get('Last Updated')).toBe('')
  })

  // Guards the "CSV has everything we capture" rule: a field added to the
  // snapshot row schema must be given a column here (or listed as identity).
  it('has a column for every field of the series row schemas', () => {
    const spec = readFileSync(join(SRC_ROOT, '../../api/source/specification/stig-manager.yaml'), 'utf8')
    const identity = new Set(['collectionId', 'collectionName', 'assetId'])
    for (const [schema, dimension] of [['MetricsSnapshotCollectionRow', 'collection'], ['MetricsSnapshotStigRow', 'stig']]) {
      const body = spec.match(new RegExp(`\\n    ${schema}:\\n([\\s\\S]*?)(?=\\n    \\w+:\\n)`))[1]
      const fields = [...body.matchAll(/^ {8}(\w+):/gm)].map(m => m[1]).filter(f => !identity.has(f))
      expect(fields.length).toBeGreaterThan(20)
      const exported = new Set(seriesFields(dimension).map(f => f.apiProperty))
      expect(fields.filter(f => !exported.has(f))).toEqual([])
    }
  })

  it('produces only the header row for an empty series', () => {
    const csv = seriesToCsv([], 'collection')
    expect(csv.split('\n')).toHaveLength(1)
  })
})

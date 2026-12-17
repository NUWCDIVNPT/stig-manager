import { describe, expect, it, vi } from 'vitest'
import { apiCall } from '../../../shared/api/apiClient.js'
import { fetchAssetChecklists } from '../api/assetReviewApi.js'

vi.mock('../../../shared/api/apiClient.js', () => ({
  apiCall: vi.fn(),
}))

describe('fetchAssetChecklists', () => {
  it('flattens the checklist of each STIG into rows that carry its STIG, revision and access', async () => {
    apiCall.mockResolvedValue([
      { benchmarkId: 'STIG_A', revisionStr: 'V1R1', access: 'rw', checklist: [{ ruleId: 'SV-1', result: 'pass' }, { ruleId: 'SV-2', result: null }] },
      { benchmarkId: 'STIG_B', revisionStr: 'V2R3', access: 'r', checklist: [{ ruleId: 'SV-1', result: 'pass' }] },
    ])

    const opts = { signal: new AbortController().signal }
    const rows = await fetchAssetChecklists('1', ['comment', 'detail'], opts)

    expect(apiCall).toHaveBeenCalledWith('getChecklistByAsset', { assetId: '1', format: 'json-access', projection: ['comment', 'detail'] }, undefined, opts)
    expect(rows).toEqual([
      { ruleId: 'SV-1', result: 'pass', benchmarkId: 'STIG_A', revisionStr: 'V1R1', access: 'rw' },
      { ruleId: 'SV-2', result: null, benchmarkId: 'STIG_A', revisionStr: 'V1R1', access: 'rw' },
      { ruleId: 'SV-1', result: 'pass', benchmarkId: 'STIG_B', revisionStr: 'V2R3', access: 'r' },
    ])
  })

  it('returns no rows for an asset with no STIGs', async () => {
    apiCall.mockResolvedValue([])
    expect(await fetchAssetChecklists('1')).toEqual([])
  })
})

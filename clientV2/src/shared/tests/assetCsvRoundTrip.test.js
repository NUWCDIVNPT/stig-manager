import { AssetParser } from '@nuwcdivnpt/stig-manager-client-modules'
import { describe, expect, it } from 'vitest'
import { ASSET_FIELDS, formatAssetsForCsv, generateCsv, mapAssetToLabel } from '../csv.js'

// Uses the real parser (unmocked): an asset CSV export must import again, Marking column and all
const assets = [{
  name: 'srv1',
  description: 'a server',
  ip: '1.2.3.4',
  fqdn: 'srv1.example',
  mac: 'aa:bb:cc:dd:ee:ff',
  noncomputing: true,
  stigs: [{ benchmarkId: 'B1' }, { benchmarkId: 'B2' }],
  labelIds: ['l1'],
  metadata: { env: 'prod' },
}]
const labels = [{ labelId: 'l1', name: 'prod' }]
const exported = marking => generateCsv(formatAssetsForCsv(mapAssetToLabel(assets, labels)), ASSET_FIELDS, { listDelimiter: '\n', marking })

describe('asset CSV export to import', () => {
  it('imports a marked export, ignoring the Marking column', async () => {
    const csv = exported('(U)')
    expect(csv.split('\n')[0]).toBe('Marking,Name,Description,IP,FQDN,MAC,Non-Computing,STIGs,Labels,Metadata')

    const { assets: parsed, errors } = await new AssetParser().parse(csv)
    expect(errors).toEqual({})
    expect(parsed).toHaveLength(1)
    expect(parsed[0]).toMatchObject({
      name: 'srv1',
      description: 'a server',
      ip: '1.2.3.4',
      fqdn: 'srv1.example',
      mac: 'aa:bb:cc:dd:ee:ff',
      noncomputing: true,
      stigs: ['B1', 'B2'],
      labelNames: ['prod'],
      metadata: { env: 'prod' },
    })
    expect(parsed[0]).not.toHaveProperty('marking')
  })

  it('still imports an unmarked export', async () => {
    const { assets: parsed, errors } = await new AssetParser().parse(exported(undefined))
    expect(errors).toEqual({})
    expect(parsed.map(a => a.name)).toEqual(['srv1'])
  })
})

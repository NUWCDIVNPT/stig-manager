import { describe, expect, it } from 'vitest'
import { assetReviewSearchKey } from '../lib/assetReviewSearchKey.js'

describe('assetReviewSearchKey', () => {
  it('is the same for an asset\'s STIGs and revisions', () => {
    const key = assetReviewSearchKey({ collectionId: 'c1', assetId: 'a1', benchmarkId: 'RHEL_9', revisionStr: 'V2R1' })

    expect(assetReviewSearchKey({ collectionId: 'c1', assetId: 'a1', benchmarkId: 'WIN_11', revisionStr: 'V1R3' })).toBe(key)
  })

  it('differs by asset and by collection', () => {
    const key = assetReviewSearchKey({ collectionId: 'c1', assetId: 'a1' })

    expect(assetReviewSearchKey({ collectionId: 'c1', assetId: 'a2' })).not.toBe(key)
    expect(assetReviewSearchKey({ collectionId: 'c2', assetId: 'a1' })).not.toBe(key)
  })

  it('differs for All STIGs', () => {
    const key = assetReviewSearchKey({ collectionId: 'c1', assetId: 'a1' })

    expect(assetReviewSearchKey({ collectionId: 'c1', assetId: 'a1', allStigs: true })).not.toBe(key)
  })

  it('is null without a collection or asset, so nothing is remembered', () => {
    expect(assetReviewSearchKey({ collectionId: 'c1' })).toBeNull()
    expect(assetReviewSearchKey({ assetId: 'a1' })).toBeNull()
    expect(assetReviewSearchKey()).toBeNull()
  })
})

// useGridSearch stateKey for Asset Review's checklist: one remembered filter and sort per asset in a
// collection, kept across that asset's STIGs. All STIGs has its own, since it adds a STIG column.
export function assetReviewSearchKey({ collectionId, assetId, allStigs = false } = {}) {
  return collectionId && assetId ? `asset-review:${collectionId}:${assetId}:${allStigs ? 'all-stigs' : 'checklist'}` : null
}

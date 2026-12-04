// useGridSearch stateKey for Asset Review's checklist: one remembered filter and sort per asset in a
// collection, kept across that asset's STIGs
export function assetReviewSearchKey({ collectionId, assetId } = {}) {
  return collectionId && assetId ? `asset-review:${collectionId}:${assetId}:checklist` : null
}

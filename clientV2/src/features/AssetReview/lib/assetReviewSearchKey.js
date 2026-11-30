// useGridSearch stateKey for Asset Review's checklist: one remembered filter per STIG in a collection
export function assetReviewSearchKey({ collectionId, benchmarkId } = {}) {
  return collectionId && benchmarkId ? `asset-review:${collectionId}:${benchmarkId}:checklist` : null
}

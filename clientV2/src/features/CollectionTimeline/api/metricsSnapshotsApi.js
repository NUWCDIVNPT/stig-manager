import { apiCall } from '../../../shared/api/apiClient.js'

function requireCollection(collectionId) {
  if (!collectionId) {
    throw new Error('collectionId is required')
  }
}

export function fetchSnapshotIndex(collectionId) {
  requireCollection(collectionId)
  return apiCall('getMetricsSnapshotsIndex', { collectionId })
}

export function fetchCollectionSeries(collectionId, params = {}) {
  requireCollection(collectionId)
  return apiCall('getMetricsSnapshotsCollection', { collectionId, ...params })
}

export function fetchStigSeries(collectionId, params = {}) {
  requireCollection(collectionId)
  return apiCall('getMetricsSnapshotsStig', { collectionId, ...params })
}

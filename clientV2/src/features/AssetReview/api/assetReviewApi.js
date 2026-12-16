import { apiCall } from '../../../shared/api/apiClient.js'
import { filenameFromContentDisposition } from '../../../shared/lib/contentDisposition.js'

export { fetchAsset, fetchAssetStigs } from '../../../shared/api/assetsApi.js'
export { fetchCollection, fetchCollectionLabels } from '../../../shared/api/collectionsApi.js'
export {
  deleteReviewMetadataKey,
  fetchOtherReviews,
  fetchReview,
  fetchReviewMetadata,
  patchReview,
  postReviewBatch,
  putReview,
  putReviewMetadataValue,
} from '../../../shared/api/reviewsApi.js'
export { fetchRule } from '../../../shared/api/stigsApi.js'

export function fetchChecklist(assetId, benchmarkId, revisionStr, projection) {
  return apiCall('getChecklistByAssetStig', {
    assetId,
    benchmarkId,
    revisionStr,
    format: 'json-access',
    projection,
  })
}

// Every STIG on the asset at its Collection default revision. The API groups rules by STIG;
// the grid needs flat rows, so each row gets its STIG's benchmarkId, revisionStr and access.
export async function fetchAssetChecklists(assetId, projection) {
  const stigs = await apiCall('getChecklistByAsset', { assetId, format: 'json-access', projection })
  return stigs.flatMap(({ benchmarkId, revisionStr, access, checklist }) =>
    checklist.map(row => ({ ...row, benchmarkId, revisionStr, access })),
  )
}

export const CHECKLIST_EXPORT_FORMATS = Object.freeze({
  CKL: 'ckl',
  CKLB: 'cklb',
  XCCDF: 'xccdf',
})

const ALLOWED_EXPORT_FORMATS = new Set(Object.values(CHECKLIST_EXPORT_FORMATS))

export async function exportAssetStigChecklist({ assetId, benchmarkId, revisionStr, format }) {
  if (!assetId || !benchmarkId || !revisionStr) {
    throw new Error('Missing required parameters: assetId, benchmarkId, revisionStr')
  }
  if (!ALLOWED_EXPORT_FORMATS.has(format)) {
    throw new Error(`Unknown export format: ${format}`)
  }
  return downloadChecklist('getChecklistByAssetStig', { assetId, benchmarkId, revisionStr, format })
}

// One CKL or CKLB holding every STIG on the asset; the API has no multi-STIG XCCDF
export function exportAssetChecklists({ assetId, format }) {
  return downloadChecklist('getChecklistByAsset', { assetId, format })
}

async function downloadChecklist(operationId, params) {
  const response = await apiCall(operationId, params, undefined, { responseType: 'response' })
  if (response.status === 204) {
    throw new Error('This asset has no STIGs to export.')
  }

  const filename = filenameFromContentDisposition(response.headers.get('content-disposition'))
  if (!filename) {
    throw new Error('Could not parse export filename')
  }
  const blob = await response.blob()

  return {
    blob,
    filename,
    contentType: response.headers.get('content-type'),
  }
}

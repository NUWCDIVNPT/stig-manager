/**
 * Security Regression Tests: upload error responses
 *
 * A multipart request with an unexpected file field name used to reach the error
 * handler as an error with no status, which returned HTTP 500 with the error's
 * stack trace in the body, even to a caller with no token.
 *
 * CORRECT BEHAVIOUR
 * -----------------
 * A request with no token is refused with 401 whatever its body contains. For a
 * caller who may upload, upload errors describe the request and are returned as
 * 400 with the multer message as detail. No response body carries a stack trace.
 */

import { config } from '../testConfig.js'
import { expect } from 'chai'

function multipart(field) {
  const form = new FormData()
  form.append(field, new Blob(['<CHECKLIST/>']), 'test.ckl')
  return form
}

describe('Upload error responses', () => {
  for (const field of ['notImportFile', 'importFile']) {
    it(`requires a token when the upload field is ${field}`, async () => {
      const res = await fetch(`${config.baseUrl}/collections/1/reviews`, {
        method: 'POST',
        body: multipart(field)
      })
      const body = await res.json()
      expect(res.status).to.equal(401)
      expect(body).to.not.have.property('stack')
    })
  }

  it('returns 400 without a stack for an unexpected upload field', async () => {
    const res = await fetch(`${config.baseUrl}/stigs?elevate=true`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${config.adminToken}` },
      body: multipart('notImportFile')
    })
    const body = await res.json()
    expect(res.status).to.equal(400)
    // The detail is multer's message plus the field name; multer's wording varies by version
    expect(body).to.have.all.keys('error', 'detail')
    expect(body.error).to.equal('Incorrect request.')
    expect(body.detail).to.match(/: notImportFile$/)
  })
})

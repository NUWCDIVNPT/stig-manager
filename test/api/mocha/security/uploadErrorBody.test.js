/**
 * Security Regression Tests: error responses before authentication
 *
 * The multipart upload middleware (multer) runs before the request logger and
 * before token validation. A multipart request with an unexpected file field
 * name, sent with no token, used to reach the error handler as an error with no
 * status, which returned HTTP 500 with the error's stack trace in the body.
 *
 * CORRECT BEHAVIOUR
 * -----------------
 * Upload errors describe the caller's request and are returned as 400 with the
 * multer message as detail. No response body carries a stack trace.
 */

import { config } from '../testConfig.js'
import { expect } from 'chai'

function multipart(field) {
  const form = new FormData()
  form.append(field, new Blob(['<CHECKLIST/>']), 'test.ckl')
  return form
}

describe('Error responses before authentication', () => {
  it('returns 400 without a stack for an unexpected upload field, with no token', async () => {
    const res = await fetch(`${config.baseUrl}/collections/1/reviews`, {
      method: 'POST',
      body: multipart('notImportFile')
    })
    const body = await res.json()
    expect(res.status).to.equal(400)
    // The detail is multer's message plus the field name; multer's wording varies by version
    expect(body).to.have.all.keys('error', 'detail')
    expect(body.error).to.equal('Incorrect request.')
    expect(body.detail).to.match(/: notImportFile$/)
  })

  it('still requires a token when the upload field is correct', async () => {
    const res = await fetch(`${config.baseUrl}/collections/1/reviews`, {
      method: 'POST',
      body: multipart('importFile')
    })
    const body = await res.json()
    expect(res.status).to.equal(401)
    expect(body).to.not.have.property('stack')
  })
})

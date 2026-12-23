import { expect } from 'chai'
import auth from '../../../api/source/utils/auth.js'

const { getClaimByPath } = auth
const path = 'realm_access.roles'

describe('getClaimByPath', function () {
  it('returns an array claim', function () {
    expect(getClaimByPath({ realm_access: { roles: ['admin'] } }, path)).to.deep.equal(['admin'])
  })

  for (const value of ['admin', 'non-admin', '', 42, true, null, { admin: true }]) {
    it(`returns an empty array for the claim value ${JSON.stringify(value)}`, function () {
      expect(getClaimByPath({ realm_access: { roles: value } }, path)).to.deep.equal([])
    })
  }

  it('returns an empty array when any part of the path is absent', function () {
    expect(getClaimByPath({}, path)).to.deep.equal([])
    expect(getClaimByPath({ realm_access: {} }, path)).to.deep.equal([])
    expect(getClaimByPath(undefined, path)).to.deep.equal([])
  })
})

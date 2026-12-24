/**
 * Security regression tests for the operation statistics of refused requests
 *
 * The logger keeps statistics for each projection value of an operation, and
 * App Info reports them. A refused request can carry any projection value.
 *
 * CORRECT BEHAVIOUR
 * -----------------
 * - No projection value changes how the API handles later requests.
 * - The projection values of a refused request are not kept.
 * - The projections of an accepted request are counted.
 *
 * If the first behaviour regresses, the API refuses every later request that
 * has a body until it restarts, so later test files fail as well.
 */

import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import { expect } from 'chai'

const savePreferences = () => utils.executeRequest(`${config.baseUrl}/user/web-preferences`, 'PATCH', config.adminToken, { darkMode: true })

async function getUsersProjections() {
  const res = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', config.adminToken)
  expect(res.status).to.equal(200)
  return Object.keys(res.body.requests.operationIds.getUsers?.projections ?? {})
}

describe('Security Regression: projection values of refused requests', () => {
  before(async function () {
    await utils.loadAppData()
  })

  it('are not kept in the operation statistics, with no token', async () => {
    const res = await fetch(`${config.baseUrl}/users?projection=notKept1&projection=notKept2`)
    expect(res.status).to.equal(401)
    expect(await getUsersProjections()).to.not.include('notKept1')
  })

  it('are not kept in the operation statistics, when not valid for the operation', async () => {
    const res = await utils.executeRequest(`${config.baseUrl}/users?projection=notKept3&projection=notKept4`, 'GET', config.adminToken)
    expect(res.status).to.equal(400)
    expect(await getUsersProjections()).to.not.include('notKept3')
  })

  it('counts the projections of an accepted request', async () => {
    const res = await utils.executeRequest(`${config.baseUrl}/users?elevate=true&projection=statistics`, 'GET', config.adminToken)
    expect(res.status).to.equal(200)
    expect(await getUsersProjections()).to.include('statistics')
  })

  it('do not affect later requests when the value is __proto__', async () => {
    expect((await savePreferences()).status).to.equal(200)
    const res = await fetch(`${config.baseUrl}/users?projection=__proto__&projection=x`)
    expect(res.status).to.equal(401)
    expect((await savePreferences()).status).to.equal(200)
    const resAppInfo = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', config.adminToken)
    expect(resAppInfo.status).to.equal(200)
  })
})

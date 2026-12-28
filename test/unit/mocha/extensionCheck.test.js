import { expect } from 'chai'
import { EventEmitter } from 'node:events'
import extensionCheck from '../../../api/source/bootstrap/extensionCheck.js'
import eventBus from '../../../api/source/utils/eventBus.js'
import config from '../../../api/source/utils/config.js'

// on-finished recognizes a response as finished when it is a stream that has
// emitted 'finish', or when res.finished/writableEnded is already true. A
// minimal EventEmitter with the right shape is enough to drive it.
//
// finish() is async because on-finished does not invoke its callback during
// the 'finish' emit — it defers so the response is fully settled first. A
// synchronous assertion after finish() would always see zero events, so tests
// await it and let the pending callback run.
function makeRes (statusCode = 200) {
  const res = new EventEmitter()
  res.statusCode = statusCode
  res.finished = false
  res.writableEnded = false
  res.socket = new EventEmitter()
  res.finish = async function () {
    res.finished = true
    res.writableEnded = true
    res.emit('finish')
    await new Promise(resolve => setImmediate(resolve))
  }
  return res
}

// xEvent is synthetic — no published operation carries one in this iteration.
function makeReq (xEvent) {
  const schema = { operationId: 'replaceCollection' }
  if (xEvent) schema['x-event'] = xEvent
  return {
    requestId: 'req-1',
    userObject: { userId: '42', username: 'lvasquez' },
    access_token: { azp: 'stig-manager' },
    openapi: { pathParams: { collectionId: '5' }, schema },
    query: {},
    body: { name: 'NCCM' }
  }
}

// A stand-in operation handler; extensionCheck is invoked bound to it.
function controller (req, res, next) { res.controllerRan = true }

describe('extensionCheck event hook registration', function () {
  let received = []
  const handler = env => received.push(env)

  beforeEach(function () {
    received = []
    eventBus.on(handler)
  })
  afterEach(function () {
    eventBus.off(handler)
    config.events.enabled = true
  })

  it('emits an event for an annotated operation when the response finishes', async function () {
    const req = makeReq({ resource: 'collection', action: 'update' })
    const res = makeRes(200)
    extensionCheck.call(controller, req, res, () => {})
    expect(res.controllerRan).to.equal(true)
    expect(received).to.have.lengthOf(0) // nothing until the response finishes
    await res.finish()
    expect(received).to.have.lengthOf(1)
    expect(received[0].resource).to.equal('collection')
    expect(received[0].action).to.equal('update')
  })

  it('registers no hook for an unannotated operation', async function () {
    const res = makeRes(200)
    extensionCheck.call(controller, makeReq(null), res, () => {})
    expect(res.controllerRan).to.equal(true)
    await res.finish()
    expect(received).to.have.lengthOf(0)
  })

  it('registers no hook when events are disabled', async function () {
    config.events.enabled = false
    const res = makeRes(200)
    extensionCheck.call(controller, makeReq({ resource: 'collection', action: 'update' }), res, () => {})
    expect(res.controllerRan).to.equal(true)
    await res.finish()
    expect(received).to.have.lengthOf(0)
  })

  it('does not emit for a failed annotated request', async function () {
    const res = makeRes(403)
    extensionCheck.call(controller, makeReq({ resource: 'collection', action: 'update' }), res, () => {})
    await res.finish()
    expect(received).to.have.lengthOf(0)
  })
})

describe('extensionCheck elevation', function () {
  // query is the one the OpenAPI middleware hands to the operation handler: elevate is a
  // boolean, whatever form of the parameter the request used. elevateRequested is what
  // setupUser recorded from the query as it arrived.
  const admin = { userId: '1', username: 'admin', privileges: { admin: true, create_collection: true } }
  const nonAdmin = { userId: '42', username: 'lvasquez', privileges: { admin: false, create_collection: true } }

  // userObject and elevateRequested have no defaults: cases leave them out on purpose.
  function run ({ userObject, query, elevateRequested, elevationRequired }) {
    const req = makeReq(null)
    req.userObject = userObject
    req.query = query
    if (elevateRequested !== undefined) req.elevateRequested = elevateRequested
    if (elevationRequired) req.openapi.schema['x-elevation-required'] = true
    const res = makeRes()
    let err
    extensionCheck.call(controller, req, res, e => { err = e })
    return { err, handlerRan: res.controllerRan === true }
  }

  it('refuses elevate from a user without the admin privilege', function () {
    for (const elevateRequested of [true, false]) {
      const { err, handlerRan } = run({ userObject: nonAdmin, query: { elevate: true }, elevateRequested })
      expect(err.name).to.equal('InvalidElevationError')
      expect(err.status).to.equal(403)
      expect(handlerRan).to.equal(false)
    }
  })

  it('refuses elevate that the request did not arrive with, from a user with the admin privilege', function () {
    for (const elevateRequested of [false, undefined]) {
      const { err, handlerRan } = run({ userObject: admin, query: { elevate: true }, elevateRequested })
      expect(err.name).to.equal('InvalidElevationError')
      expect(err.status).to.equal(403)
      expect(handlerRan).to.equal(false)
    }
  })

  it('refuses elevate on an elevation-required operation from a user without the admin privilege', function () {
    const { err, handlerRan } = run({ userObject: nonAdmin, query: { elevate: true }, elevateRequested: true, elevationRequired: true })
    expect(err.name).to.equal('InvalidElevationError')
    expect(handlerRan).to.equal(false)
  })

  it('refuses elevate when the request has no user or the user has no privileges', function () {
    for (const userObject of [undefined, { userId: '42', username: 'lvasquez' }]) {
      const { err, handlerRan } = run({ userObject, query: { elevate: true }, elevateRequested: true })
      expect(err.name).to.equal('InvalidElevationError')
      expect(handlerRan).to.equal(false)
    }
  })

  it('invokes the handler for elevate from a user with the admin privilege', function () {
    const { err, handlerRan } = run({ userObject: admin, query: { elevate: true }, elevateRequested: true })
    expect(err).to.equal(undefined)
    expect(handlerRan).to.equal(true)
  })

  it('invokes the handler for a user without the admin privilege when elevate is false or absent', function () {
    for (const query of [{ elevate: false }, {}]) {
      const { err, handlerRan } = run({ userObject: nonAdmin, query, elevateRequested: false })
      expect(err).to.equal(undefined)
      expect(handlerRan).to.equal(true)
    }
  })

  it('rejects an elevation-required operation without elevate', function () {
    const { err, handlerRan } = run({ userObject: nonAdmin, query: { elevate: false }, elevateRequested: false, elevationRequired: true })
    expect(err.name).to.equal('ElevationError')
    expect(handlerRan).to.equal(false)
  })

  it('invokes the handler for an elevation-required operation with elevate', function () {
    const { err, handlerRan } = run({ userObject: admin, query: { elevate: true }, elevateRequested: true, elevationRequired: true })
    expect(err).to.equal(undefined)
    expect(handlerRan).to.equal(true)
  })

  it('does not register an event hook when elevation is rejected', async function () {
    const received = []
    const handler = env => received.push(env)
    eventBus.on(handler)
    const req = makeReq({ resource: 'job', action: 'create' })
    req.openapi.schema['x-elevation-required'] = true
    req.query = { elevate: false }
    const res = makeRes(403)
    extensionCheck.call(controller, req, res, () => {})
    await res.finish()
    eventBus.off(handler)
    expect(received).to.have.lengthOf(0)
  })
})

describe('extensionCheck without an operation', function () {
  it('refuses a request the OpenAPI middleware did not match to an operation', function () {
    const req = makeReq(null)
    delete req.openapi
    const res = makeRes()
    let err
    extensionCheck.call(controller, req, res, e => { err = e })
    expect(err?.name).to.equal('NotFoundError')
    expect(err?.status).to.equal(404)
    expect(res.controllerRan).to.equal(undefined)
  })
})

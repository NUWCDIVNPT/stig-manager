import { config } from '../testConfig.js'
import * as utils from '../utils/testUtils.js'
import { expect } from 'chai'
import { readFileSync } from 'node:fs'

const user = {
  name: "admin",
  grant: "Owner",
  token:
    "eyJhbGciOiJSUzI1NiIsInR5cCIgOiAiSldUIiwia2lkIiA6ICJGSjg2R2NGM2pUYk5MT2NvNE52WmtVQ0lVbWZZQ3FvcXRPUWVNZmJoTmxFIn0.eyJleHAiOjE4NjQ2ODEwMzUsImlhdCI6MTY3MDU0MDIzNiwiYXV0aF90aW1lIjoxNjcwNTQwMjM1LCJqdGkiOiI0N2Y5YWE3ZC1iYWM0LTQwOTgtOWJlOC1hY2U3NTUxM2FhN2YiLCJpc3MiOiJodHRwOi8vbG9jYWxob3N0OjgwODAvYXV0aC9yZWFsbXMvc3RpZ21hbiIsImF1ZCI6WyJyZWFsbS1tYW5hZ2VtZW50IiwiYWNjb3VudCJdLCJzdWIiOiJiN2M3OGE2Mi1iODRmLTQ1NzgtYTk4My0yZWJjNjZmZDllZmUiLCJ0eXAiOiJCZWFyZXIiLCJhenAiOiJzdGlnLW1hbmFnZXIiLCJub25jZSI6IjMzNzhkYWZmLTA0MDQtNDNiMy1iNGFiLWVlMzFmZjczNDBhYyIsInNlc3Npb25fc3RhdGUiOiI4NzM2NWIzMy0yYzc2LTRiM2MtODQ4NS1mYmE1ZGJmZjRiOWYiLCJhY3IiOiIwIiwicmVhbG1fYWNjZXNzIjp7InJvbGVzIjpbImNyZWF0ZV9jb2xsZWN0aW9uIiwiZGVmYXVsdC1yb2xlcy1zdGlnbWFuIiwiYWRtaW4iXX0sInJlc291cmNlX2FjY2VzcyI6eyJyZWFsbS1tYW5hZ2VtZW50Ijp7InJvbGVzIjpbInZpZXctdXNlcnMiLCJxdWVyeS1ncm91cHMiLCJxdWVyeS11c2VycyJdfSwiYWNjb3VudCI6eyJyb2xlcyI6WyJtYW5hZ2UtYWNjb3VudCIsIm1hbmFnZS1hY2NvdW50LWxpbmtzIiwidmlldy1wcm9maWxlIl19fSwic2NvcGUiOiJvcGVuaWQgc3RpZy1tYW5hZ2VyOmNvbGxlY3Rpb24gc3RpZy1tYW5hZ2VyOnN0aWc6cmVhZCBzdGlnLW1hbmFnZXI6dXNlcjpyZWFkIHN0aWctbWFuYWdlcjpvcCBzdGlnLW1hbmFnZXI6Y29sbGVjdGlvbjpyZWFkIHN0aWctbWFuYWdlcjpvcDpyZWFkIHN0aWctbWFuYWdlcjp1c2VyIHN0aWctbWFuYWdlciBzdGlnLW1hbmFnZXI6c3RpZyIsInNpZCI6Ijg3MzY1YjMzLTJjNzYtNGIzYy04NDg1LWZiYTVkYmZmNGI5ZiIsIm5hbWUiOiJTVElHTUFOIEFkbWluIiwicHJlZmVycmVkX3VzZXJuYW1lIjoic3RpZ21hbmFkbWluIiwiZ2l2ZW5fbmFtZSI6IlNUSUdNQU4iLCJmYW1pbHlfbmFtZSI6IkFkbWluIn0.a1XwJZw_FIzwMXKo-Dr-n11me5ut-SF9ni7ylX-7t7AVrH1eAqyBxX9DXaxFK0xs6YOhoPsh9NyW8UFVaYgtF68Ps6yzoiqFEeiRXkpN5ygICN3H3z6r-YwanLlEeaYR3P2EtHRcrBtCnt0VEKKbGPWOfeiNCVe3etlp9-NQo44",
}

describe('GET - getAllTasks - /jobs/tasks', function () {

  before(async function () {
    await utils.loadAppData()
  })

  after(async function () {
    // Clean up any jobs created during tests
    const res = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'GET', user.token)
    for (let job of res.body) {
      if (job.name.startsWith('Test Job')) {
        await utils.executeRequest(`${config.baseUrl}/jobs/${job.jobId}?elevate=true`, 'DELETE', user.token)
      }
    }
  })

  it('should get all tasks', async function () {
    const res = await utils.executeRequest(`${config.baseUrl}/jobs/tasks?elevate=true`, 'GET', user.token)
    expect(res.status).to.eql(200)
    expect(res.body).to.be.an('array')
    expect(res.body.length).to.be.greaterThan(0)
    for (const task of res.body) {
      expect(task).to.have.property('collectionConfig')
    }
  })

  it('should filter to tasks with collectionConfig when hasCollectionConfig=true', async function () {
    const res = await utils.executeRequest(`${config.baseUrl}/jobs/tasks?elevate=true&hasCollectionConfig=true`, 'GET', user.token)
    expect(res.status).to.eql(200)
    expect(res.body).to.be.an('array')
    expect(res.body.length).to.be.greaterThan(0)
    for (const task of res.body) {
      expect(task.collectionConfig).to.not.be.null
    }
    expect(res.body.some(t => t.name === 'ReviewAging')).to.be.true
  })
})

describe('Job endpoint tests', function () {
  beforeEach(async function () {
      await utils.loadAppData()
  })

  afterEach(deleteTestJobs)

  describe('GET - getJobs - /jobs', function () { 
    it('should get all jobs', async function () {
      const res = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'GET', user.token)
      expect(res.status).to.eql(200)
      expect(res.body).to.be.an('array')
      expect(res.body.length).to.be.greaterThan(0)
    })
  })

  describe('POST - createJob - /jobs', function () {
    it('should create a job without event', async function () {
      const res = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job With No Event",
        tasks: ["1"],
      })
      expect(res.status).to.eql(201)
      expect(res.body).to.be.an('object')
      expect(res.body).to.have.property('jobId')
      expect(res.body).to.have.property('name', 'Test Job With No Event')
      expect(res.body).to.have.property('tasks').that.is.an('array').with.length(1)
    })

    it('should create a job with one-time event', async function () {
      const res = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job with Once Event",
        tasks: ["1"],
        event: {
          type: "once",
          starts: '2035-01-01T00:00:00Z',
        }
      })
      expect(res.status).to.eql(201)
      expect(res.body).to.be.an('object')
      expect(res.body).to.have.property('jobId')
      expect(res.body).to.have.property('name', 'Test Job with Once Event')
      expect(res.body).to.have.property('tasks').that.is.an('array').with.length(1)
      expect(res.body).to.have.property('event').that.is.an('object')
      expect(res.body.event).to.have.property('type', 'once')
      expect(res.body.event).to.have.property('starts')
    })

    it('should create a job with recurring event enabled', async function () {

      const res = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job with Recurring Event",
        tasks: ["1"],
        event: {
          type: "recurring",
          interval: {
            value: "1",
            field: "day"
          },
          starts: '2035-01-01T00:00:00Z',
        }
      })
      expect(res.status).to.eql(201)
      expect(res.body).to.be.an('object')
      expect(res.body).to.have.property('jobId')
      expect(res.body).to.have.property('name', 'Test Job with Recurring Event')
      expect(res.body).to.have.property('tasks').that.is.an('array').with.length(1)
      expect(res.body).to.have.property('event').that.is.an('object')
      expect(res.body.event).to.have.property('type', 'recurring')
      expect(res.body.event).to.have.property('interval').that.is.an('object')
      expect(res.body.event.interval).to.have.property('value', '1')
      expect(res.body.event.interval).to.have.property('field', 'day')
      expect(res.body.event).to.have.property('starts')
      expect(res.body.event).to.have.property('enabled', true)
    })
    it('should fail to create a job with non-existent task', async function () {
      const res = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job with Non-Existent Task",
        tasks: ["999999"],
      })
      expect(res.status).to.eql(422)
      expect(res.body).to.be.an('object')
      expect(res.body).to.have.property('detail', 'Unknown taskId in list')
    })
    it('should fail to create a job with duplicate name', async function () {
      const res1 = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job with Duplicate Name",
        tasks: ["1"],
      })
      expect(res1.status).to.eql(201)

      const res2 = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job with Duplicate Name",
        tasks: ["1"],
      })
      expect(res2.status).to.eql(422)
      expect(res2.body).to.be.an('object')
      expect(res2.body).to.have.property('detail', 'Job name already exists')
    })
  })

  describe('GET - getJob - /jobs/{jobId}', function () {
    it('should get a job by ID', async function () {
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Get",
        tasks: ["1"]
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const getRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}?elevate=true`, 'GET', user.token)
      expect(getRes.status).to.eql(200)
      expect(getRes.body).to.be.an('object')
      expect(getRes.body).to.have.property('jobId', jobId)
    })
    it('should return 404 for a non-existent job ID', async function () {
      const getRes = await utils.executeRequest(`${config.baseUrl}/jobs/999999?elevate=true`, 'GET', user.token)
      expect(getRes.status).to.eql(404)
    })
  })

  describe('PATCH - patchJob - /jobs/{jobId}', function () {
    it('should patch a job to enable/disable event', async function () {
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Patch",
        tasks: ["1"],
        event: {
          type: "recurring",
          interval: {
            value: "1",
            field: "day"
          },
          starts: '2035-01-01T00:00:00Z',
          enabled: true
        }
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId
      expect(createJobRes.body.event).to.have.property('enabled', true)

      // Now patch the job to disable the event
      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}?elevate=true`, 'PATCH', user.token, {
        event: {
          type: "recurring",
          interval: {
            value: "1",
            field: "day"
          },
          starts: '2035-01-01T00:00:00Z',
          enabled: false
        }
      })
      expect(patchRes.status).to.eql(200)
      expect(patchRes.body.event).to.have.property('enabled', false)
    })
    it('should patch a job to change name and tasks', async function () {
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Patch",
        tasks: ["1"],
        event: {
          type: "recurring",
          interval: {
            value: "1",
            field: "day"
          },
          starts: '2035-01-01T00:00:00Z',
          enabled: true
        }
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}?elevate=true`, 'PATCH', user.token, {
        name: "Test Job Updated Name",
        tasks: ["2"]
      })
      expect(patchRes.status).to.eql(200)
      expect(patchRes.body).to.have.property('name', "Test Job Updated Name")
      expect(patchRes.body).to.have.property('tasks').that.is.an('array').with.length(1)
      expect(patchRes.body.tasks[0]).to.have.property('taskId', '2')
    })
    it('should fail to patch tasks for a system job', async function () {
      // Attempt to patch the system job with jobId 1
      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/1?elevate=true`, 'PATCH', user.token, {
        tasks: ["2"]
      })
      expect(patchRes.status).to.eql(422)
    })
    it('should fail to patch name for a system job', async function () {
      // Attempt to patch the system job with jobId 1
      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/1?elevate=true`, 'PATCH', user.token, {
        name: "Test Job Updated System Job Name"
      })
      expect(patchRes.status).to.eql(422)
    })
    it('should fail to patch description for a system job', async function () {
      // Attempt to patch the system job with jobId 1
      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/1?elevate=true`, 'PATCH', user.token, {
        description: "Updated System Job Description"
      })
      expect(patchRes.status).to.eql(422)
    })
    it('should succeed to patch event for a system job', async function () {
      // Attempt to patch the system job with jobId 2
      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/2?elevate=true`, 'PATCH', user.token, {
        event: null
      })
      expect(patchRes.status).to.eql(200)
      expect(patchRes.body.event).to.be.null
    })
    it('should fail to patch a non-existent job', async function () {
      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/999999?elevate=true`, 'PATCH', user.token, {
        name: "Test Job Updated Non-Existent Job Name"
      })
      expect(patchRes.status).to.eql(404)
    })
    it('should fail to patch a job to a duplicate name', async function () {
      let createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job for Name Collision",
        tasks: ["1"],
        event: {
          type: "recurring",
          interval: {
            value: "1",
            field: "day"
          },
          starts: '2035-01-01T00:00:00Z',
          enabled: true
        }
      })
      expect(createJobRes.status).to.eql(201)

      createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Patch",
        tasks: ["1"],
        event: {
          type: "recurring",
          interval: {
            value: "1",
            field: "day"
          },
          starts: '2035-01-01T00:00:00Z',
          enabled: true
        }
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}?elevate=true`, 'PATCH', user.token, {
        name: "Test Job for Name Collision",
        tasks: ["2"]
      })
      expect(patchRes.status).to.eql(422)
      expect(patchRes.body).to.be.an('object')
      expect(patchRes.body).to.have.property('detail', 'Job name already exists')
    })
    it('should fail to patch a job with non-existent task', async function () {
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Patch Non-Existent Task",
        tasks: ["1"],
        event: {
          type: "recurring",
          interval: {
            value: "1",
            field: "day"
          },
          starts: '2035-01-01T00:00:00Z',
          enabled: true
        }
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const patchRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}?elevate=true`, 'PATCH', user.token, {
        tasks: ["999999"]
      })
      expect(patchRes.status).to.eql(422)
      expect(patchRes.body).to.be.an('object')
      expect(patchRes.body).to.have.property('detail', 'Unknown taskId in list')
    })
  })

  describe('DELETE - deleteJob - /jobs/{jobId}', function () {
    it('should delete a job', async function () {
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Delete",
        tasks: ["1"],
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const deleteRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}?elevate=true`, 'DELETE', user.token)
      expect(deleteRes.status).to.eql(204)

      // Verify job is deleted
      const getRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}?elevate=true`, 'GET', user.token)
      expect(getRes.status).to.eql(404)
    })
    it('should fail to delete a system job', async function () {
      // Attempt to delete the system job with jobId 1
      const deleteRes = await utils.executeRequest(`${config.baseUrl}/jobs/1?elevate=true`, 'DELETE', user.token)
      expect(deleteRes.status).to.eql(422)
    })
    it('should fail to delete a non-existent job', async function () {
      const deleteRes = await utils.executeRequest(`${config.baseUrl}/jobs/999999?elevate=true`, 'DELETE', user.token)
      expect(deleteRes.status).to.eql(404)
    })
  })

  describe('POST - runJob - /jobs/{jobId}/run', function () {
    it('should run a job immediately', async function () {
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Run",
        tasks: ["1"],
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const runRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}/runs?elevate=true`, 'POST', user.token)
      expect(runRes.status).to.eql(200)
      expect(runRes.body).to.have.property('runId')
    })
    it('should fail to run a non-existent job', async function () {
      const runRes = await utils.executeRequest(`${config.baseUrl}/jobs/999999/runs?elevate=true`, 'POST', user.token)
      expect(runRes.status).to.eql(404)
    })
  })

  describe('GET - getRunsByJob - /jobs/{jobId}/runs', function () {
    it('should get runs for a job', async function () {
      this.timeout(120_000) // increase timeout for this test
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Get Runs",
        tasks: ["1"],
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      // Run the job twice
      await runImmediateJob(jobId)
      await new Promise(resolve => setTimeout(resolve, 1000)) // wait 1 second between runs to ensure different timestamps
      await runImmediateJob(jobId)

      const runsRes = await pollUntil(`${config.baseUrl}/jobs/${jobId}/runs?elevate=true`, res => res.body.length >= 2)
      expect(runsRes.status).to.eql(200)
      expect(runsRes.body).to.be.an('array')
      expect(runsRes.body.length).to.be.at.least(2)
      for (let run of runsRes.body) {
        expect(run).to.have.property('runId')
        expect(run).to.have.property('state')
        expect(run).to.have.property('created')
        expect(run).to.have.property('jobId', jobId)
      }
    })
    it('should return 404 for runs of a non-existent job', async function () {
      const runsRes = await utils.executeRequest(`${config.baseUrl}/jobs/999999/runs?elevate=true`, 'GET', user.token)
      expect(runsRes.status).to.eql(404)
    })
  })

  describe('GET - getRunById - /jobs/runs/{runId}', function () {
    it('should get a specific run by ID', async function () {
      this.timeout(60_000)
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Get Specific Run",
        tasks: ["1"],
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const runId = await runImmediateJob(jobId)

      const runRes = await pollUntil(`${config.baseUrl}/jobs/runs/${runId}?elevate=true`, res => res.status === 200)
      expect(runRes.status).to.eql(200)
      expect(runRes.body).to.be.an('object')
      expect(runRes.body).to.have.property('runId', runId)
      expect(runRes.body).to.have.property('state')
      expect(runRes.body).to.have.property('created')
      expect(runRes.body).to.have.property('jobId', jobId)
    })
    it('should return 404 for a non-existent run ID', async function () {
      const runRes = await utils.executeRequest(`${config.baseUrl}/jobs/runs/00000000-0000-0000-0000-000000000000?elevate=true`, 'GET', user.token)
      expect(runRes.status).to.eql(404)
    })
  })

  describe('DELETE - deleteRunById - /jobs/runs/{runId}', function () {
    it('should delete a specific run by ID', async function () {
      this.timeout(60_000)
      const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
        name: "Test Job to Delete Specific Run",
        tasks: ["1"],
      })
      expect(createJobRes.status).to.eql(201)
      const jobId = createJobRes.body.jobId

      const runId = await runImmediateJob(jobId)
      // wait for the run to finish so the delete does not race the still-executing run_job procedure
      await waitForRunFinish(runId)

      // Now delete the run
      const deleteRes = await utils.executeRequest(`${config.baseUrl}/jobs/runs/${runId}?elevate=true`, 'DELETE', user.token)
      expect(deleteRes.status).to.eql(204)

      // Verify run is deleted
      const getRes = await utils.executeRequest(`${config.baseUrl}/jobs/runs/${runId}?elevate=true`, 'GET', user.token)
      expect(getRes.status).to.eql(404)
    })
    it('should return 404 when deleting a non-existent run ID', async function () {
      const deleteRes = await utils.executeRequest(`${config.baseUrl}/jobs/runs/00000000-0000-0000-0000-000000000000?elevate=true`, 'DELETE', user.token)
      expect(deleteRes.status).to.eql(404)
    })
  })

}) 

describe('Task tests', function () {
  this.timeout(60_000)
  beforeEach(async function () {
      await utils.loadAppData()
  })
  afterEach(deleteTestJobs)
  describe('Task - WipeDeletedObjects', function () {

    before(async function () {
      await utils.loadAppData()
    })

    after(deleteTestJobs)

    it('should wipe deleted objects', async function () {
      const deleteRes = await utils.executeRequest(`${config.baseUrl}/assets/62`, 'DELETE', user.token)
      expect(deleteRes.status).to.eql(200)
      const appInfoRes = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', user.token)
      expect(appInfoRes.status).to.eql(200)
      expect(appInfoRes.body).to.have.nested.property('collections.21.assetsDisabled', 2)
      expect(appInfoRes.body).to.have.nested.property('collections.21.reviewsDisabled', 4)
      expect(appInfoRes.body).to.have.nested.property('collections.93.state', 'disabled')

      const runId = await runImmediateTask("WipeDeletedObjects")
      const state = await waitForRunFinish(runId, 30)
      expect(state).to.eql('completed')

      const finalAppInfoRes = await utils.executeRequest(`${config.baseUrl}/op/appinfo?elevate=true`, 'GET', user.token)
      expect(finalAppInfoRes.status).to.eql(200)
      expect(finalAppInfoRes.body).to.have.nested.property('collections.21.assetsDisabled', 0)
      expect(finalAppInfoRes.body).to.have.nested.property('collections.21.reviewsDisabled', 0)
      expect(finalAppInfoRes.body).to.not.have.nested.property('collections.93')
    })

  })

  describe('Task - DeleteUnmappedReviews', function () {

    before(async function () {
      await utils.loadAppData()
    })

    after(deleteTestJobs)

    it('should delete unmapped reviews in system context', async function () {
      const removeRes = await utils.executeRequest(`${config.baseUrl}/stigs/VPN_SRG_TEST?elevate=true&force=true`, 'DELETE', user.token)
      expect(removeRes.status).to.eql(200)
      const reviewsRes = await utils.executeRequest(`${config.baseUrl}/collections/21/reviews?rules=not-default-mapped`, 'GET', user.token)
      expect(reviewsRes.status).to.eql(200)
      expect(reviewsRes.body).to.be.an('array')
      expect(reviewsRes.body.length).to.eql(14)

      const runId = await runImmediateTask("DeleteUnmappedReviews")
      const state = await waitForRunFinish(runId, 30)
      expect(state).to.eql('completed')

      const finalReviewsRes = await utils.executeRequest(`${config.baseUrl}/collections/21/reviews?rules=not-default-mapped`, 'GET', user.token)
      expect(finalReviewsRes.status).to.eql(200)
      expect(finalReviewsRes.body).to.be.an('array')
      expect(finalReviewsRes.body.length).to.eql(0)
    })
  })

  describe('Task - DeleteUnmappedAssetReviews', function () {

    before(async function () {
      await utils.loadAppData()
    })

    after(deleteTestJobs)

    it('should delete unmapped reviews in asset context', async function () {
      const removeRes = await utils.executeRequest(`${config.baseUrl}/assets/62`, 'PATCH', user.token, {
        stigs: []
      })
      expect(removeRes.status).to.eql(200)
      const reviewsRes = await utils.executeRequest(`${config.baseUrl}/collections/21/reviews/62?rules=not-mapped`, 'GET', user.token)
      expect(reviewsRes.status).to.eql(200)
      expect(reviewsRes.body).to.be.an('array')
      expect(reviewsRes.body.length).to.eql(3)

      const runId = await runImmediateTask("DeleteUnmappedAssetReviews")
      const state = await waitForRunFinish(runId, 30)
      expect(state).to.eql('completed')

      const finalReviewsRes = await utils.executeRequest(`${config.baseUrl}/collections/21/reviews/62?rules=not-mapped`, 'GET', user.token)
      expect(finalReviewsRes.status).to.eql(200)
      expect(finalReviewsRes.body).to.be.an('array')
      expect(finalReviewsRes.body.length).to.eql(0)
    })
  })

  describe('Task - ReviewAging', function () {
    const collectionId = '21'
    const configUrl = `${config.baseUrl}/collections/${collectionId}/tasks/review-aging/config`
    const outputUrl = `${config.baseUrl}/collections/${collectionId}/tasks/review-aging/output`

    // Helper: set ReviewAging config and run the task, then return runId
    async function runAgingWithConfig(agingConfig) {
      const putRes = await utils.executeRequest(configUrl, 'PUT', user.token, agingConfig)
      expect(putRes.status).to.eql(200)
      const runId = await runImmediateTask('ReviewAging')
      const state = await waitForRunFinish(runId, 30)
      expect(state).to.eql('completed')
      return runId
    }

    before(async function () {
      await utils.loadAppData()
    })

    afterEach(async function () {
      // Remove config after each test
      await utils.executeRequest(configUrl, 'DELETE', user.token)
    })

    after(deleteTestJobs)

    it('should report in getAllTasks', async function () {
      const res = await utils.executeRequest(`${config.baseUrl}/jobs/tasks?elevate=true`, 'GET', user.token)
      expect(res.status).to.eql(200)
      const agingTask = res.body.find(t => t.name === 'ReviewAging')
      expect(agingTask).to.exist
      expect(agingTask).to.have.property('taskId', '5')
      expect(agingTask).to.have.property('collectionConfig', '#/components/schemas/ReviewAgingConfig')
    })

    it('should complete with no effect when enabled:false', async function () {
      const reviewsBefore = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      const countBefore = reviewsBefore.body.length

      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        enabled: false
      }])

      const reviewsAfter = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      expect(reviewsAfter.body.length).to.eql(countBefore)
    })

    it('should not affect reviews when triggerInterval is very large', async function () {
      this.timeout(60_000)
      const reviewsBefore = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      const statusesBefore = reviewsBefore.body.map(r => ({ assetId: r.assetId, ruleId: r.ruleId, status: r.status.label }))

      // triggerInterval of INT max (~68 years) means cutoff predates all test reviews
      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 2147483647,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        enabled: true
      }])

      const reviewsAfter = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      const statusesAfter = reviewsAfter.body.map(r => ({ assetId: r.assetId, ruleId: r.ruleId, status: r.status.label }))
      expect(statusesAfter).to.deep.equal(statusesBefore)
    })

    it('should produce per-collection task output', async function () {
      this.timeout(60_000)
      // Large triggerInterval means cutoff predates all test reviews — task runs but changes nothing
      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 2147483647,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        enabled: true
      }])

      const outputRes = await utils.executeRequest(outputUrl, 'GET', user.token)
      expect(outputRes.status).to.eql(200)
      expect(outputRes.body).to.be.an('array')
      expect(outputRes.body.length).to.be.greaterThan(0)
      for (const item of outputRes.body) {
        expect(item).to.have.property('seq')
        expect(item).to.have.property('ts')
        expect(item).to.have.property('type')
        expect(item).to.have.property('message')
        expect(item).to.have.property('collectionId', parseInt(collectionId))
      }
    })

    it('should refresh metrics for every checklist when a review maps to more than one STIG', async function () {
      this.timeout(60_000)
      // VPN_SRG_SHARED carries the same rule versions and check content as VPN_SRG_TEST under
      // different rule IDs, so once both are assigned to asset 42 each VPN review belongs to two checklists
      const assetId = '42'
      const sharedBenchmarkId = 'VPN_SRG_SHARED'
      const metricsUrl = `${config.baseUrl}/collections/${collectionId}/metrics/detail?assetId=${assetId}`

      await utils.uploadTestStig('U_VPN_SRG-SHARED_V1R1_Manual-xccdf.xml')
      const assetRes = await utils.executeRequest(`${config.baseUrl}/assets/${assetId}?projection=stigs`, 'GET', user.token)
      expect(assetRes.status).to.eql(200)
      const patchRes = await utils.executeRequest(`${config.baseUrl}/assets/${assetId}`, 'PATCH', user.token, {
        stigs: [...assetRes.body.stigs.map(s => s.benchmarkId), sharedBenchmarkId]
      })
      expect(patchRes.status).to.eql(200)

      const beforeRes = await utils.executeRequest(metricsUrl, 'GET', user.token)
      expect(beforeRes.status).to.eql(200)
      const before = Object.fromEntries(beforeRes.body.map(r => [r.benchmarkId, r.metrics.statuses]))
      expect(before).to.have.property('VPN_SRG_TEST')
      expect(before[sharedBenchmarkId].submitted.total).to.be.greaterThan(0)

      const runId = await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        enabled: true
      }])

      const outputRes = await utils.executeRequest(`${config.baseUrl}/jobs/runs/${runId}/output?elevate=true`, 'GET', user.token)
      expect(outputRes.status).to.eql(200)
      const errors = outputRes.body.filter(o => o.type === 'error').map(o => o.message)
      expect(errors, 'run output errors').to.eql([])

      const afterRes = await utils.executeRequest(metricsUrl, 'GET', user.token)
      expect(afterRes.status).to.eql(200)
      expect(afterRes.body.length).to.eql(beforeRes.body.length)
      for (const row of afterRes.body) {
        const b = before[row.benchmarkId]
        const s = row.metrics.statuses
        const reviewed = b.saved.total + b.submitted.total + b.accepted.total + b.rejected.total
        expect(
          { saved: s.saved.total, submitted: s.submitted.total, accepted: s.accepted.total, rejected: s.rejected.total },
          row.benchmarkId
        ).to.eql({ saved: reviewed, submitted: 0, accepted: 0, rejected: 0 })
      }
    })

    it('should delete matching reviews (triggerAction:delete, triggerInterval:3600)', async function () {
      this.timeout(60_000)
      const reviewsBefore = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      expect(reviewsBefore.body.length).to.be.greaterThan(0)

      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'delete',
        enabled: true
      }])

      const reviewsAfter = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      expect(reviewsAfter.body.length).to.eql(0)
    })

    it('should restrict affected reviews using target.assetId', async function () {
      this.timeout(60_000)
      // Asset 42 has reviews; assets 62 and 154 also have reviews in collection 21
      const targetAssetId = "42"
      const otherAssetId = "62"
      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        target: { assetId: targetAssetId },
        enabled: true
      }])

      // Reviews for the targeted asset should all be saved
      const targetReviews = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${targetAssetId}`,
        'GET', user.token
      )
      expect(targetReviews.status).to.eql(200)
      expect(targetReviews.body.length).to.be.greaterThan(0)
      for (const review of targetReviews.body) {
        expect(review.status.label).to.eql('saved')
      }

      // Reviews for a non-targeted asset should be unchanged (not all saved)
      const otherReviews = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${otherAssetId}`,
        'GET', user.token
      )
      expect(otherReviews.status).to.eql(200)
      expect(otherReviews.body.length).to.be.greaterThan(0)
      const savedCount = otherReviews.body.filter(r => r.status.label === 'saved').length
      expect(savedCount).to.be.lessThan(otherReviews.body.length)
    })

    it('should restrict affected reviews using target.labelId', async function () {
      this.timeout(60_000)
      // Label 'test-label-full' (labelId 755b8a28-...) is applied to assets 42 and 62
      // Asset 154 does not have this label
      const labelId = '755b8a28-9a68-11ec-b1bc-0242ac110002'
      const untargetedAssetId = "154"
      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        target: { labelId },
        enabled: true
      }])

      // Reviews on asset 154 (not labeled) should be unchanged (not all saved)
      const untargetedReviews = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${untargetedAssetId}`,
        'GET', user.token
      )
      expect(untargetedReviews.status).to.eql(200)
      expect(untargetedReviews.body.length).to.be.greaterThan(0)
      const savedCount = untargetedReviews.body.filter(r => r.status.label === 'saved').length
      expect(savedCount).to.be.lessThan(untargetedReviews.body.length)

      // Reviews on asset 42 (labeled) should all be saved
      const labeledReviews = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/42`,
        'GET', user.token
      )
      expect(labeledReviews.status).to.eql(200)
      expect(labeledReviews.body.length).to.be.greaterThan(0)
      for (const review of labeledReviews.body) {
        expect(review.status.label).to.eql('saved')
      }
    })

    it('should restrict affected reviews using target.benchmarkId', async function () {
      this.timeout(60_000)
      // VPN_SRG_TEST rules on asset 42: SV-106179r1_rule through SV-106189r1_rule
      // Windows_10_STIG_TEST rules on asset 42: SV-77809r3_rule, SV-77811r1_rule, SV-77813r6_rule
      // Targeting VPN_SRG_TEST should update VPN reviews but leave Win10 reviews unchanged
      const benchmarkId = 'VPN_SRG_TEST'
      const assetWithBothStigs = "42"

      // Get baseline statuses for Windows_10 reviews on asset 42 before the task runs
      const beforeRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${assetWithBothStigs}`,
        'GET', user.token
      )
      const win10RuleIds = ['SV-77809r3_rule', 'SV-77811r1_rule', 'SV-77813r6_rule']
      const win10Before = beforeRes.body
        .filter(r => win10RuleIds.includes(r.ruleId))
        .map(r => ({ ruleId: r.ruleId, status: r.status.label }))
      expect(win10Before.length).to.be.greaterThan(0)

      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        target: { benchmarkId },
        enabled: true
      }])

      const afterRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${assetWithBothStigs}`,
        'GET', user.token
      )

      // VPN reviews should be saved
      const vpnRuleIds = ['SV-106179r1_rule', 'SV-106181r1_rule', 'SV-106183r1_rule', 'SV-106185r1_rule', 'SV-106187r1_rule']
      const vpnAfter = afterRes.body.filter(r => vpnRuleIds.includes(r.ruleId))
      expect(vpnAfter.length).to.be.greaterThan(0)
      for (const review of vpnAfter) {
        expect(review.status.label).to.eql('saved')
      }

      // Windows_10 reviews should be unchanged
      const win10After = afterRes.body
        .filter(r => win10RuleIds.includes(r.ruleId))
        .map(r => ({ ruleId: r.ruleId, status: r.status.label }))
      expect(win10After).to.deep.equal(win10Before)
    })
    it('should not affect reviews on assets not assigned the targeted STIG when the rule is shared with another STIG', async function () {
      this.timeout(60_000)
      // VPN_SRG_SHARED carries the same rule versions and check content as VPN_SRG_TEST, so asset 42's
      // VPN reviews also match its rules by content. Asset 42 is assigned VPN_SRG_TEST only; assigning
      // VPN_SRG_SHARED to asset 62 makes it a STIG of the collection without putting it on asset 42.
      // A rule targeting VPN_SRG_SHARED must leave asset 42's VPN reviews alone.
      const unassignedAssetId = '42'
      const assignedAssetId = '62'
      const sharedBenchmarkId = 'VPN_SRG_SHARED'
      const vpnRuleIds = ['SV-106179r1_rule', 'SV-106181r1_rule', 'SV-106183r1_rule', 'SV-106185r1_rule', 'SV-106187r1_rule']

      await utils.uploadTestStig('U_VPN_SRG-SHARED_V1R1_Manual-xccdf.xml')
      const assetRes = await utils.executeRequest(`${config.baseUrl}/assets/${assignedAssetId}?projection=stigs`, 'GET', user.token)
      expect(assetRes.status).to.eql(200)
      const patchRes = await utils.executeRequest(`${config.baseUrl}/assets/${assignedAssetId}`, 'PATCH', user.token, {
        stigs: [...assetRes.body.stigs.map(s => s.benchmarkId), sharedBenchmarkId]
      })
      expect(patchRes.status).to.eql(200)

      const beforeRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${unassignedAssetId}`,
        'GET', user.token
      )
      expect(beforeRes.status).to.eql(200)
      const vpnBefore = beforeRes.body
        .filter(r => vpnRuleIds.includes(r.ruleId))
        .map(r => ({ ruleId: r.ruleId, status: r.status.label }))
      expect(vpnBefore.length).to.be.greaterThan(0)
      expect(vpnBefore.some(r => r.status !== 'saved'), 'baseline has reviews the rule would change').to.be.true

      const runId = await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        target: { benchmarkId: sharedBenchmarkId },
        enabled: true
      }])

      const outputRes = await utils.executeRequest(`${config.baseUrl}/jobs/runs/${runId}/output?elevate=true`, 'GET', user.token)
      expect(outputRes.status).to.eql(200)
      const errors = outputRes.body.filter(o => o.type === 'error').map(o => o.message)
      expect(errors, 'run output errors').to.eql([])

      const afterRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${unassignedAssetId}`,
        'GET', user.token
      )
      expect(afterRes.status).to.eql(200)
      const vpnAfter = afterRes.body
        .filter(r => vpnRuleIds.includes(r.ruleId))
        .map(r => ({ ruleId: r.ruleId, status: r.status.label }))
      expect(vpnAfter).to.deep.equal(vpnBefore)
    })


    it('should restrict to a specific asset+benchmark combination using target', async function () {
      this.timeout(60_000)
      // target: { assetId: '42', benchmarkId: 'VPN_SRG_TEST' }
      // Should affect only VPN reviews on asset 42, not Windows_10 reviews on asset 42,
      // and not any reviews on asset 62 or 154
      const targetAssetId = "42"
      const win10RuleIds = ['SV-77809r3_rule', 'SV-77811r1_rule', 'SV-77813r6_rule']

      const beforeRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${targetAssetId}`,
        'GET', user.token
      )
      const win10Before = beforeRes.body
        .filter(r => win10RuleIds.includes(r.ruleId))
        .map(r => ({ ruleId: r.ruleId, status: r.status.label }))

      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        target: { assetId: targetAssetId, benchmarkId: 'VPN_SRG_TEST' },
        enabled: true
      }])

      const afterRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/${targetAssetId}`,
        'GET', user.token
      )

      // VPN reviews on asset 42 should be saved
      const vpnRuleIds = ['SV-106179r1_rule', 'SV-106181r1_rule', 'SV-106183r1_rule', 'SV-106185r1_rule', 'SV-106187r1_rule']
      const vpnAfter = afterRes.body.filter(r => vpnRuleIds.includes(r.ruleId))
      expect(vpnAfter.length).to.be.greaterThan(0)
      for (const review of vpnAfter) {
        expect(review.status.label).to.eql('saved')
      }

      // Windows_10 reviews on asset 42 should be unchanged
      const win10After = afterRes.body
        .filter(r => win10RuleIds.includes(r.ruleId))
        .map(r => ({ ruleId: r.ruleId, status: r.status.label }))
      expect(win10After).to.deep.equal(win10Before)

      // Reviews on asset 62 should be unchanged
      const asset62Res = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews/62`,
        'GET', user.token
      )
      const savedOn62 = asset62Res.body.filter(r => r.status.label === 'saved').length
      expect(savedOn62).to.be.lessThan(asset62Res.body.length)
    })

    it('should update review status to saved for all reviews (triggerInterval:3600)', async function () {
      this.timeout(60_000)
      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'status',
        updateValue: 'saved',
        enabled: true
      }])

      const reviewsRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      expect(reviewsRes.status).to.eql(200)
      for (const review of reviewsRes.body) {
        expect(review.status.label).to.eql('saved')
      }
    })

    it('should update review result to notchecked for all reviews (triggerInterval:3600, updateField:result)', async function () {
      this.timeout(60_000)
      await runAgingWithConfig([{
        triggerField: 'ts',
        triggerInterval: 3600,
        triggerAction: 'update',
        updateField: 'result',
        updateValue: 'notchecked',
        enabled: true
      }])

      const reviewsRes = await utils.executeRequest(
        `${config.baseUrl}/collections/${collectionId}/reviews`,
        'GET', user.token
      )
      expect(reviewsRes.status).to.eql(200)
      for (const review of reviewsRes.body) {
        expect(review.result).to.eql('notchecked')
      }
    })

    describe('STIGs whose benchmarkId contains SQL syntax', function () {
      const otherCollectionId = '83'
      const targetAssetId = '42'
      const labelId = '755b8a28-9a68-11ec-b1bc-0242ac110002' // applied to assets 42 and 62
      const conditionId = "X' OR 1=1 #"
      const backslashId = "X\\' OR 1=1 #"
      const noQuoteId = 'OR 1=1 #\\' // the backslash escapes a closing quote
      const errorId = "X' OR GTID_SUBSET((SELECT name FROM collection LIMIT 1),1)#"
      const apostropheId = "O'Brien_STIG"

      // Imports a copy of the VPN SRG test STIG with the given benchmarkId
      async function importStigAs(benchmarkId) {
        const xml = readFileSync(new URL('../../form-data-files/U_VPN_SRG_V1R1_Manual-xccdf.xml', import.meta.url), 'utf-8')
          .replace('id="VPN_SRG_TEST"', () => `id="${benchmarkId}"`)
        const formData = new FormData()
        formData.append('importFile', new Blob([xml], { type: 'text/xml' }), 'test-xccdf.xml')
        const res = await fetch(`${config.baseUrl}/stigs?elevate=true&clobber=true`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${user.token}` },
          body: formData
        })
        expect(res.status).to.eql(200)
        expect((await res.json()).benchmarkId).to.eql(benchmarkId)
      }

      async function getReviewStates(id) {
        const res = await utils.executeRequest(`${config.baseUrl}/collections/${id}/reviews`, 'GET', user.token)
        expect(res.status).to.eql(200)
        return res.body
          .map(r => `${r.assetId} ${r.ruleId} ${r.status.label}`)
          .sort((a, b) => a.localeCompare(b))
      }

      async function getOutput() {
        const res = await utils.executeRequest(outputUrl, 'GET', user.token)
        expect(res.status).to.eql(200)
        return res.body
      }

      for (const [shape, target] of [
        ['benchmarkId', {}],
        ['assetId and benchmarkId', { assetId: targetAssetId }],
        ['labelId and benchmarkId', { labelId }]
      ]) {
        for (const benchmarkId of [conditionId, backslashId, noQuoteId, errorId]) {
          it(`should change no reviews when no asset has the STIG ${benchmarkId} (target ${shape})`, async function () {
            await importStigAs(benchmarkId)
            const before = [await getReviewStates(collectionId), await getReviewStates(otherCollectionId)]
            const seqsBefore = (await getOutput()).map(o => o.seq)
            await runAgingWithConfig([{
              triggerField: 'ts',
              triggerInterval: 3600,
              triggerAction: 'delete',
              target: { ...target, benchmarkId },
              enabled: true
            }])
            expect([await getReviewStates(collectionId), await getReviewStates(otherCollectionId)]).to.eql(before)
            const output = (await getOutput()).filter(o => !seqsBefore.includes(o.seq))
            expect(output.filter(o => o.type === 'error').map(o => o.message)).to.eql([])
            expect(output.map(o => o.message)).to.include('rule ordinal 0: found 0 reviews to delete')
          })
        }
      }

      it('should update only the reviews of the asset that has the STIG', async function () {
        await importStigAs(apostropheId)
        const patchRes = await utils.executeRequest(`${config.baseUrl}/assets/${targetAssetId}`, 'PATCH', user.token, {
          stigs: ['VPN_SRG_TEST', 'Windows_10_STIG_TEST', apostropheId]
        })
        expect(patchRes.status).to.eql(200)
        // only the VPN rules of the asset are in the STIG
        const isTarget = state => state.startsWith(`${targetAssetId} SV-106`)
        const before = await getReviewStates(collectionId)
        expect(before.filter(isTarget).some(s => !s.endsWith(' saved'))).to.eql(true)

        await runAgingWithConfig([{
          triggerField: 'ts',
          triggerInterval: 3600,
          triggerAction: 'update',
          updateField: 'status',
          updateValue: 'saved',
          target: { benchmarkId: apostropheId },
          enabled: true
        }])

        const after = await getReviewStates(collectionId)
        expect(after.filter(isTarget).every(s => s.endsWith(' saved'))).to.eql(true)
        expect(after.filter(s => !isTarget(s))).to.eql(before.filter(s => !isTarget(s)))
      })
    })
  })
})

async function runImmediateJob(jobId) {
  const runRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}/runs?elevate=true`, 'POST', user.token)
  expect(runRes.status).to.eql(200)
  expect(runRes.body).to.have.property('runId')
  return runRes.body.runId
}

async function runImmediateTask(taskname) {
  const taskRes = await utils.executeRequest(`${config.baseUrl}/jobs/tasks?elevate=true`, 'GET', user.token)
  const task = taskRes.body.find(t => t.name === taskname)
  expect(task).to.exist
  const taskId = task.taskId
  const createJobRes = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'POST', user.token, {
    name: "Test Job to Run " + taskname,
    tasks: [taskId]
  })
  const jobId = createJobRes.body.jobId

  const runRes = await utils.executeRequest(`${config.baseUrl}/jobs/${jobId}/runs?elevate=true`, 'POST', user.token)
  expect(runRes.status).to.eql(200)
  expect(runRes.body).to.have.property('runId')
  return runRes.body.runId
}

async function deleteTestJobs() {
  // return // comment out unless keeping test jobs for inspection after tests
  const res = await utils.executeRequest(`${config.baseUrl}/jobs?elevate=true`, 'GET', user.token)
  for (let job of res.body) {
    if (job.name.startsWith('Test Job')) {
      await utils.executeRequest(`${config.baseUrl}/jobs/${job.jobId}?elevate=true`, 'DELETE', user.token)
    }
  }
}

// Job runs are created and advanced asynchronously by the MySQL event scheduler.
// Polls `url` once per second until `done(res)` is truthy and returns that response.
// Throws if timeoutSeconds elapses first, reporting the last response.
async function pollUntil(url, done, timeoutSeconds = 30) {
  const deadline = Date.now() + timeoutSeconds * 1000
  for (;;) {
    const res = await utils.executeRequest(url, 'GET', user.token)
    if (done(res)) return res
    if (Date.now() >= deadline) {
      throw new Error(`Timed out after ${timeoutSeconds}s polling ${url}; last response ${res.status} ${JSON.stringify(res.body)}`)
    }
    await utils.wait(1000)
  }
}

async function waitForRunFinish(runId, timeoutSeconds = 30) {
  const isFinished = res => res.status === 200 && ['completed', 'failed'].includes(res.body.state)
  const runRes = await pollUntil(`${config.baseUrl}/jobs/runs/${runId}?elevate=true`, isFinished, timeoutSeconds)
  return runRes.body.state
}

import * as utils from '../utils/testUtils.js'
import { expect } from 'chai'

const { runTask, getRunOutputMessages, deleteTestJobs } = utils

// ============================================================================
// Service Jobs — metrics snapshot tasks
// ============================================================================
describe('Service Jobs metricsSnapshots', function () {
  this.timeout(60_000)

  before(async function () {
    this.timeout(120_000)
    await utils.loadAppData()
  })

  afterEach(deleteTestJobs)

  describe('Task CaptureMetricsSnapshot via Service Jobs API', function () {
    it('run completes successfully and output contains expected lines', async function () {
      const runId = await runTask('CaptureMetricsSnapshot')
      const messages = await getRunOutputMessages(runId)

      const hasStartLine = messages.some(m => /capture_metrics_snapshot starting/.test(m))
      const hasSummaryLine = messages.some(
        m => /captured.*Collection rows.*Asset by STIG rows/.test(m)
      )
      expect(hasStartLine, 'output should contain "capture_metrics_snapshot starting"').to.be.true
      expect(hasSummaryLine, 'output should contain capture summary with Collection and Asset by STIG row counts').to.be.true
    })
  })

  describe('Task RetainMetricsSnapshots via Service Jobs API', function () {
    it('run completes successfully', async function () {
      await runTask('RetainMetricsSnapshots')
    })
  })
})

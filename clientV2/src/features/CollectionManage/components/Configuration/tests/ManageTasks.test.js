import { userEvent } from '@testing-library/user-event'
import { screen } from '@testing-library/vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { renderWithProviders } from '../../../../../testUtils/utils.js'
import { fetchReviewAgingConfig, fetchTasks } from '../../../api/tasksManageApi.js'
import { useCollectionSettingsSave } from '../../../composables/useCollectionSettingsSave.js'
import ManageTasks from '../ManageTasks.vue'

vi.mock('../../../api/tasksManageApi.js', () => ({
  fetchTasks: vi.fn(),
  fetchReviewAgingConfig: vi.fn(),
  saveReviewAgingConfig: vi.fn(),
}))
vi.mock('../../../composables/useCollectionSettingsSave.js', () => ({
  useCollectionSettingsSave: vi.fn(),
}))
vi.mock('../../../../../shared/composables/useCurrentUser.js', () => ({
  useCurrentUser: () => ({ getCollectionRoleId: () => 4 }),
}))

vi.mock('../SnapshotRetentionForm.vue', () => ({
  default: {
    name: 'SnapshotRetentionForm',
    props: ['retention', 'saving'],
    emits: ['save'],
    template: '<button @click="$emit(\'save\', { dailyDays: 30, weeklyDays: 90, totalDays: 180 })">save retention</button>',
  },
}))

function stub(name) {
  return { default: { name, template: `<div class="${name}" />` } }
}
vi.mock('../ReviewAgingRulesTable.vue', () => stub('ReviewAgingRulesTable'))
vi.mock('../ReviewAgingRuleEditModal.vue', () => stub('ReviewAgingRuleEditModal'))
vi.mock('../TaskOutput.vue', () => stub('TaskOutput'))
vi.mock('../../../../../components/common/DeleteModal.vue', () => stub('DeleteModal'))

const REVIEW_AGING = {
  taskId: '5',
  name: 'ReviewAging',
  description: 'Age reviews based on per-collection rules',
  events: [{ type: 'recurring', interval: { value: '1', field: 'day' }, enabled: true }],
}
const CAPTURE = {
  taskId: '7',
  name: 'CaptureMetricsSnapshot',
  description: 'Capture a snapshot of metrics for all eligible Collections',
  events: [{ type: 'recurring', interval: { value: '1', field: 'day' }, enabled: true }],
}

// The task list is ordered by name server-side and the panel selects the first
// task, so the first fixture task is the one whose body renders.
function renderTasks(tasks, { settings = { metricsSnapshotsEnabled: true } } = {}) {
  fetchTasks.mockResolvedValue(tasks)
  fetchReviewAgingConfig.mockResolvedValue([])
  const performSave = vi.fn()
  useCollectionSettingsSave.mockReturnValue({
    state: ref(settings),
    isLoading: ref(false),
    performSave,
    saveStatus: ref('saved'),
  })
  const utils = renderWithProviders(ManageTasks, { props: { collectionId: 'c1' } })
  return { ...utils, performSave }
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('manageTasks', () => {
  it('shows the Review Aging rules and output button for the Review Aging task', async () => {
    const { container } = renderTasks([REVIEW_AGING])
    expect(await screen.findByText('Task Output...')).toBeInTheDocument()
    expect(container.querySelector('.ReviewAgingRulesTable')).not.toBeNull()
    expect(screen.queryByRole('switch')).toBeNull()
  })

  it('shows the capture switch, not the rules, for the CaptureMetricsSnapshot task', async () => {
    const { container } = renderTasks([CAPTURE, REVIEW_AGING])
    const toggle = await screen.findByRole('switch')
    expect(toggle).toBeChecked()
    expect(screen.getByText('Capture metrics snapshots for this Collection')).toBeInTheDocument()
    expect(screen.getByText('Every 1 day (enabled)')).toBeInTheDocument()
    // The entry holds both Tasks' settings, so it is named for both.
    expect(screen.getByText('CaptureMetricsSnapshot / RetainMetricsSnapshots')).toBeInTheDocument()
    // The application-wide task description reads wrong at Collection scope.
    expect(screen.getByText(/snapshot of this Collection/)).toBeInTheDocument()
    expect(screen.queryByText(CAPTURE.description)).toBeNull()
    expect(container.querySelector('.ReviewAgingRulesTable')).toBeNull()
    expect(screen.queryByText('Task Output...')).toBeNull()
  })

  it('saves the Collection setting when the capture switch changes', async () => {
    const user = userEvent.setup()
    const { performSave } = renderTasks([CAPTURE])
    await user.click(await screen.findByRole('switch'))
    expect(performSave).toHaveBeenCalled()
  })

  it('saves the retention with the switch setting, and sends none when none is set', async () => {
    const user = userEvent.setup()
    const { performSave } = renderTasks([CAPTURE])
    await user.click(await screen.findByText('save retention'))
    expect(performSave).toHaveBeenCalled()
    const { buildPayload } = useCollectionSettingsSave.mock.calls[0][0]
    const state = useCollectionSettingsSave.mock.results[0].value.state.value
    const retention = { dailyDays: 30, weeklyDays: 90, totalDays: 180 }
    expect(buildPayload(state)).toEqual({ metricsSnapshotsEnabled: true, metricsSnapshotsRetention: retention })
    expect(buildPayload({ metricsSnapshotsEnabled: false })).toEqual({ metricsSnapshotsEnabled: false })
  })

  it('seeds the switch as on when the setting is absent', async () => {
    renderTasks([CAPTURE])
    await screen.findByRole('switch')
    const { normalizeSettings } = useCollectionSettingsSave.mock.calls[0][0]
    expect(normalizeSettings({}).metricsSnapshotsEnabled).toBe(true)
    expect(normalizeSettings({ metricsSnapshotsEnabled: false }).metricsSnapshotsEnabled).toBe(false)
  })
})

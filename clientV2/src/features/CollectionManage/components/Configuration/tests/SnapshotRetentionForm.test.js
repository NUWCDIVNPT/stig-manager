import { userEvent } from '@testing-library/user-event'
import { screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '../../../../../testUtils/utils.js'
import SnapshotRetentionForm from '../SnapshotRetentionForm.vue'

const DEFAULT_LABEL = 'Daily 30 days, Weekly 180 days, Monthly 366 days (default)'

function renderForm(retention) {
  const user = userEvent.setup()
  const utils = renderWithProviders(SnapshotRetentionForm, { props: { retention } })
  const pick = async (label) => {
    await user.click(screen.getByRole('combobox', { name: 'Retention' }))
    await user.click(await screen.findByRole('option', { name: label }))
  }
  return { ...utils, user, pick }
}
const select = () => screen.getByRole('combobox', { name: 'Retention' })
const saveButton = () => screen.getByRole('button', { name: 'Save retention' })

describe('snapshotRetentionForm', () => {
  it('shows the default preset when the Collection has no setting', () => {
    renderForm(undefined)
    expect(select()).toHaveTextContent(DEFAULT_LABEL)
    expect(saveButton()).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Use defaults' })).toBeNull()
  })

  it('offers the four presets in order', async () => {
    const { user } = renderForm(undefined)
    await user.click(select())
    const options = await screen.findAllByRole('option')
    expect(options.map(o => o.textContent)).toEqual([
      'Daily 30 days, Weekly 60 days, Monthly 180 days',
      'Daily 30 days, Weekly 90 days, Monthly 180 days',
      DEFAULT_LABEL,
      'Daily 60 days, Weekly 180 days, Monthly 366 days',
    ])
  })

  it('saves longer retention without asking', async () => {
    const { user, pick, emitted } = renderForm(undefined)
    await pick('Daily 60 days, Weekly 180 days, Monthly 366 days')
    await user.click(saveButton())
    expect(emitted().save).toEqual([[{ dailyDays: 60, weeklyDays: 180, totalDays: 366 }]])
  })

  it('confirms before saving shorter retention', async () => {
    const { user, pick, emitted } = renderForm(undefined)
    await pick('Daily 30 days, Weekly 90 days, Monthly 180 days')
    await user.click(saveButton())
    expect(emitted().save).toBeUndefined()
    expect(await screen.findByText(/permanently delete/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Shorten retention' }))
    expect(emitted().save).toEqual([[{ dailyDays: 30, weeklyDays: 90, totalDays: 180 }]])
  })

  it('shows a stored value that is not a preset as Custom until a preset is picked', async () => {
    const { user, pick, emitted } = renderForm({ dailyDays: 45, weeklyDays: 120, totalDays: 300 })
    expect(select()).toHaveTextContent('Custom: Daily 45 days, Weekly 120 days, Monthly 300 days')
    expect(saveButton()).toBeDisabled()
    // Daily drops from 45 to 30, so this is shorter and asks first.
    await pick(DEFAULT_LABEL)
    await user.click(saveButton())
    await user.click(await screen.findByRole('button', { name: 'Shorten retention' }))
    expect(emitted().save).toEqual([[{ dailyDays: 30, weeklyDays: 180, totalDays: 366 }]])
  })

  it('keeps a picked preset when another setting is saved, and follows a changed value', async () => {
    const retention = { dailyDays: 30, weeklyDays: 90, totalDays: 180 }
    const { pick, rerender } = renderForm(retention)
    await pick('Daily 30 days, Weekly 60 days, Monthly 180 days')
    await rerender({ retention: { ...retention } })
    expect(select()).toHaveTextContent('Daily 30 days, Weekly 60 days, Monthly 180 days')
    await rerender({ retention: { dailyDays: 60, weeklyDays: 180, totalDays: 366 } })
    expect(select()).toHaveTextContent('Daily 60 days, Weekly 180 days, Monthly 366 days')
  })
})

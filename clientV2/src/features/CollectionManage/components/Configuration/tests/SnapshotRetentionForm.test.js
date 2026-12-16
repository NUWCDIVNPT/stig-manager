import { userEvent } from '@testing-library/user-event'
import { screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'

import { renderWithProviders } from '../../../../../testUtils/utils.js'
import SnapshotRetentionForm from '../SnapshotRetentionForm.vue'

const DAILY = 'Daily'
const WEEKLY = 'Weekly'
const MONTHLY = 'Monthly'

function renderForm(retention) {
  const user = userEvent.setup()
  const utils = renderWithProviders(SnapshotRetentionForm, { props: { retention } })
  const setDays = async (label, days) => {
    const input = screen.getByLabelText(label)
    await user.tripleClick(input)
    await user.keyboard(`${days}{Tab}`)
  }
  return { ...utils, user, setDays }
}
const saveButton = () => screen.getByRole('button', { name: 'Save retention' })

describe('snapshotRetentionForm', () => {
  it('shows the defaults when the Collection has no setting', () => {
    renderForm(undefined)
    expect(screen.getByLabelText(DAILY)).toHaveValue('30 days')
    expect(screen.getByLabelText(WEEKLY)).toHaveValue('180 days')
    expect(screen.getByLabelText(MONTHLY)).toHaveValue('366 days')
    expect(saveButton()).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Use defaults' })).toBeDisabled()
  })

  it('saves longer retention without asking', async () => {
    const { user, setDays, emitted } = renderForm(undefined)
    await setDays(MONTHLY, 730)
    await user.click(saveButton())
    expect(emitted().save).toEqual([[{ dailyDays: 30, weeklyDays: 180, totalDays: 730 }]])
  })

  it('confirms before saving shorter retention', async () => {
    const { user, setDays, emitted } = renderForm(undefined)
    await setDays(DAILY, 20)
    await user.click(saveButton())
    expect(emitted().save).toBeUndefined()
    expect(await screen.findByText(/permanently delete/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Shorten retention' }))
    expect(emitted().save).toEqual([[{ dailyDays: 20, weeklyDays: 180, totalDays: 366 }]])
  })

  it('blocks ages that are out of order', async () => {
    const { setDays } = renderForm(undefined)
    await setDays(WEEKLY, 25)
    expect(screen.getByRole('alert')).toHaveTextContent('Weekly must be at least as many days as Daily')
    expect(saveButton()).toBeDisabled()
  })

  it('keeps edits when another setting is saved, and follows a changed value', async () => {
    const retention = { dailyDays: 30, weeklyDays: 90, totalDays: 180 }
    const { setDays, rerender } = renderForm(retention)
    await setDays(DAILY, 40)
    await rerender({ retention: { ...retention } })
    expect(screen.getByLabelText(DAILY)).toHaveValue('40 days')
    await rerender({ retention: { ...retention, dailyDays: 50 } })
    expect(screen.getByLabelText(DAILY)).toHaveValue('50 days')
  })
})

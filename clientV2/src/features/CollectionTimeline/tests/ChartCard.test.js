import { screen } from '@testing-library/vue'
import { describe, expect, it } from 'vitest'
import { h } from 'vue'
import { renderWithProviders } from '../../../testUtils/utils'
import ChartCard from '../components/ChartCard.vue'
import ChartStack from '../components/ChartStack.vue'

const legend = [
  { key: 'a', label: 'CAT 1', color: '#ff0000', count: 3 },
  { key: 'b', label: 'CAT 2', color: '#00ff00', count: 1200 },
]

function renderCard(props) {
  return renderWithProviders(ChartStack, {
    slots: { default: () => h(ChartCard, { title: 'Findings', ...props }, () => 'chart') },
  })
}

// The layout itself is CSS jsdom cannot compute; these pin the structure it
// relies on: the canvas and the legend are the card's own grid items.
describe('chartCard', () => {
  it('places the chart and its legend side by side as items of the card', () => {
    const { container } = renderCard({ legend })
    const card = container.querySelector('.chart-stack-grid > .chart-card')
    expect([...card.children].map(el => el.classList[0])).toEqual(['metric-header', 'chart-canvas', 'legend-list'])
    expect(screen.getByText('CAT 1')).toBeInTheDocument()
    expect(screen.getByText('1,200')).toBeInTheDocument()
  })

  it('ends with the chart when there is no legend, so the chart spans the card', () => {
    const { container } = renderCard()
    expect(container.querySelector('.legend-list')).toBeNull()
    expect(container.querySelector('.chart-card').lastElementChild).toHaveClass('chart-canvas')
  })

  it('marks the stack for legends below the charts only when asked', () => {
    const { container, unmount } = renderWithProviders(ChartStack)
    expect(container.querySelector('.chart-stack')).not.toHaveClass('chart-stack--legends-below')
    unmount()
    const below = renderWithProviders(ChartStack, { props: { legendsBelow: true } })
    expect(below.container.querySelector('.chart-stack')).toHaveClass('chart-stack--legends-below')
  })
})

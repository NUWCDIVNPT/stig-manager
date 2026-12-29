import { describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import { renderWithProviders } from '../../../../testUtils/utils.js'
import TransactionGrid from '../components/TransactionGrid.vue'

// jsdom has no layout, so the scroller is a stand-in with a settable scroll position
const el = vi.hoisted(() => ({ scrollTop: 0, scrollHeight: 0, clientHeight: 300, listeners: {} }))
const table = vi.hoisted(() => ({ values: [] }))

vi.mock('../../../../shared/lib/rowHeights.js', () => ({ rowHeightPx: () => 30 }))

vi.mock('primevue/datatable', () => ({
  default: {
    name: 'DataTable',
    props: ['value', 'virtualScrollerOptions'],
    methods: {
      getVirtualScrollerRef() {
        return { $el: el, items: this.value }
      },
    },
    watch: {
      value: { immediate: true, handler: value => table.values.push(value) },
    },
    template: '<div />',
  },
}))

vi.mock('primevue/column', () => ({ default: { template: '<div />' } }))

const row = i => ({ requestId: `r${i}`, timestamp: '2026-12-29T00:00:00.000Z', url: `GET /${i}` })

async function mountGrid(count) {
  table.values = []
  Object.assign(el, {
    listeners: {},
    scrollTop: 0,
    scrollHeight: count * 30,
    addEventListener: (name, fn) => { el.listeners[name] = fn },
    removeEventListener: () => {},
  })
  const transactions = reactive(Array.from({ length: count }, (_, i) => row(i)))
  renderWithProviders(TransactionGrid, { props: { transactions } })
  await nextTick() // the scroll listener attaches after mount
  return transactions
}

function scrollTo(top) {
  el.scrollTop = top
  el.listeners.scroll({ target: el })
}

async function settle() {
  await nextTick()
  await nextTick()
}

describe('transactionGrid', () => {
  it('gives the table a new array when the store appends in place', async () => {
    const transactions = await mountGrid(3)
    transactions.push(row(3))
    await settle()
    expect(table.values).toHaveLength(2)
    expect(table.values[0]).toHaveLength(3)
    expect(table.values[1]).toHaveLength(4)
  })

  it('follows the newest row while at the bottom', async () => {
    const transactions = await mountGrid(100)
    scrollTo(100 * 30 - 300)
    el.scrollHeight = 101 * 30
    transactions.push(row(100))
    await settle()
    expect(el.scrollTop).toBe(101 * 30)
  })

  it('stays put when rows are added below the ones being read', async () => {
    const transactions = await mountGrid(100)
    scrollTo(1500)
    transactions.push(row(100))
    await settle()
    expect(el.scrollTop).toBe(1500)
  })

  it('keeps the row being read in place when the oldest rows are dropped', async () => {
    const transactions = await mountGrid(100)
    scrollTo(1510)
    transactions.push(row(100), row(101))
    transactions.splice(0, 2)
    await settle()
    expect(el.scrollTop).toBe(1450)
  })
})

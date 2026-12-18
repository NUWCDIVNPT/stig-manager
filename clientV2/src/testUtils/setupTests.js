import webStreams from 'node:stream/web'
import { cleanup } from '@testing-library/vue'
import { afterEach } from 'vitest'
import { forgetGridSearches } from '../shared/composables/useGridSearch.js'
import { forgetGridSorts } from '../shared/composables/useGridSort.js'
import '@testing-library/jest-dom'

// Browsers have web streams, but the VM pool's jsdom sandbox leaves out Node's
Object.assign(globalThis, webStreams)

// Mock browser APIs that jsdom does not implement but PrimeVue requires
globalThis.matchMedia = query => ({
  matches: false,
  media: query,
  onchange: null,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => false,
})

globalThis.ResizeObserver = class ResizeObserver {
  constructor(callback) {
    this.callback = callback
  }

  observe() {}

  unobserve() {}

  disconnect() {}
}

afterEach(() => {
  cleanup()
  // Grids remember their search and sort for the session; each test starts clean
  forgetGridSearches()
  forgetGridSorts()
})

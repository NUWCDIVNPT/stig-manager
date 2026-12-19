import { Chart } from 'chart.js'
import { resetRootFontSizeCache } from './remToPx.js'
import { textSizePx } from './textScale.js'
import { bodyFontFamily } from './textWidth.js'
import 'chartjs-adapter-date-fns'

// Chart.js draws to canvas and needs px, so every chart's text is sized here,
// once, from the md token and the body font instead of per chart. Chart
// components call this at module scope, which keeps chart.js and the date
// adapter out of the entry bundle (the routes that render charts are lazy) and
// runs after the root stylesheet is applied: the root size is memoized on
// first read. Chart.defaults is shared with the chart.js/auto instance that
// PrimeVue Chart loads, so the defaults apply to every chart.
export function applyChartDefaults() {
  Chart.defaults.font.size = textSizePx('md')
  Chart.defaults.font.family = bodyFontFamily()
}

// A hot-swapped stylesheet can change the root size; re-read after each update.
if (import.meta.hot) {
  import.meta.hot.on('vite:afterUpdate', () => {
    resetRootFontSizeCache()
    applyChartDefaults()
  })
}

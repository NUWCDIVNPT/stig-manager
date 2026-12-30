import { ref, watch } from 'vue'
import { rootFontSizePx } from '../lib/remToPx.js'

// Kept between the box and the sides of the viewport
const GUTTER = 12
// Kept clear above or below the box: the viewport edge, the arrow and the border
const EDGE = 20
// A shorter box is not usable, so let it overrun a cramped side
const MIN_HEIGHT = 200

/**
 * Places a fixed box above or below a clicked grid row, with its arrow on the click. It sets
 * the box's top and left, and these for the stylesheet: --sm-popover-max-width,
 * --sm-popover-max-height and --sm-popover-arrow-left (the arrow is 20px wide).
 *
 * @param {import('vue').Ref<HTMLElement>} boxEl the box, null while closed
 * @param {object} options
 * @param {number} options.minWidthRem narrowest a narrow grid squeezes the box to
 */
export function useRowPlacement(boxEl, { minWidthRem }) {
  // Whether the box sits above its row
  const flippedAbove = ref(false)
  // The row's edges and the click are kept as numbers, because a virtual-scrolled grid can replace the row
  let anchor = { top: 0, bottom: 0, clickX: 0, grid: null }

  function anchorToRow(event) {
    const row = event.target?.closest?.('tr')
    const { top, bottom } = row?.getBoundingClientRect() ?? { top: 0, bottom: 0 }
    anchor = { top, bottom, clickX: event.clientX ?? 0, grid: row?.closest('.p-datatable') ?? null }
  }

  /**
   * Picks the side and sets the limits. The side allows for the height the box can still grow to,
   * so growing never moves it across the row. A box too tall for either side takes the roomier one.
   * @param {number} growthPx height the box may gain while open
   */
  function place(growthPx) {
    const el = boxEl.value
    if (!el) {
      return
    }

    // The box stays left of the grid's right edge when it fits, so it does not cover the panel
    // beside the grid. A grid narrower than minWidthRem is overrun on its left. Set before
    // measuring, since a narrower box can be a taller one.
    const gridRect = anchor.grid?.getBoundingClientRect()
    const grid = gridRect?.width ? gridRect : { left: 0, right: Infinity }
    const maxRight = Math.min(document.documentElement.clientWidth - GUTTER, grid.right)
    const minLeft = Math.max(GUTTER, grid.left)
    el.style.setProperty('--sm-popover-max-width', `${Math.max(maxRight - minLeft, minWidthRem * rootFontSizePx())}px`)

    // Measure without the limit left by the last placement
    el.style.removeProperty('--sm-popover-max-height')
    const reachable = el.offsetHeight + growthPx
    const roomBelow = window.innerHeight - anchor.bottom - EDGE
    const roomAbove = anchor.top - EDGE
    flippedAbove.value = reachable > roomBelow && roomAbove > roomBelow
    const room = flippedAbove.value ? roomAbove : roomBelow
    el.style.setProperty('--sm-popover-max-height', `${Math.max(room, MIN_HEIGHT)}px`)
    pinToRow()

    // Centre on the click
    const width = el.offsetWidth
    const left = Math.max(GUTTER, Math.min(anchor.clickX - width / 2, maxRight - width))
    el.style.left = `${left}px`
    el.style.setProperty('--sm-popover-arrow-left', `${anchor.clickX - left - 10}px`)
  }

  // Keeps the box on its side of the row as its height changes: a flipped box grows upward
  function pinToRow() {
    const el = boxEl.value
    if (el) {
      el.style.top = `${flippedAbove.value ? Math.max(0, anchor.top - el.offsetHeight) : anchor.bottom}px`
    }
  }

  watch(boxEl, (el, _previous, onCleanup) => {
    if (el) {
      const observer = new ResizeObserver(pinToRow)
      observer.observe(el)
      onCleanup(() => observer.disconnect())
    }
  }, { flush: 'post' })

  // Whether scrolling `target` moves the row's whole grid
  const movesGrid = target => target.contains(anchor.grid)

  return { flippedAbove, anchorToRow, place, movesGrid }
}

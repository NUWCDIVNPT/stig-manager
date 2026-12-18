import { onBeforeUnmount, onMounted } from 'vue'

const OUTSIDE_EVENTS = ['pointerdown', 'scroll']

/**
 * Closes open PrimeVue Popovers on any press or scroll outside them and their trigger. Set
 * :dismissable="false" on them: PrimeVue's own closing waits for a click to reach the document, which
 * the checklist grid stops, and misses a grid's scrolling.
 *
 * @param {...import('vue').Ref} popovers template refs of the Popovers
 */
export function useDismissPopovers(...popovers) {
  function onOutside({ target }) {
    for (const { value: popover } of popovers) {
      if (popover?.visible && !popover.container?.contains(target) && !popover.target?.contains(target)) {
        popover.hide()
      }
    }
  }

  // Capture, so a stopped event is still seen
  onMounted(() => OUTSIDE_EVENTS.forEach(type => document.addEventListener(type, onOutside, true)))
  onBeforeUnmount(() => OUTSIDE_EVENTS.forEach(type => document.removeEventListener(type, onOutside, true)))
}

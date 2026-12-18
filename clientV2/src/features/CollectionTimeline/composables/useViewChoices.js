import { computed, inject, provide, ref, toValue } from 'vue'

// The choices a user makes in a Timeline view: the charts added with
// "+ Add a chart", each chart's Count / % mode, and the STIG view's panel
// selection. The tab holds them (provideViewChoices) because the views unmount
// for the loading skeleton on every series reload, and state of their own
// would not survive it. Held per Collection and per view: each view draws from
// its own metric catalog, and a choice stays with the Collection it was made in.
const VIEW_CHOICES = Symbol('timelineViewChoices')
const NO_KEYS = Object.freeze([])
const NO_MODES = Object.freeze({})

// `collectionId` is a value or getter, read on every access (the tab outlives
// a switch to another Collection).
export function provideViewChoices(collectionId) {
  const byScope = ref({})
  function choice(view, field, empty) {
    const scope = () => `${toValue(collectionId)}:${view}`
    return computed({
      get: () => byScope.value[scope()]?.[field] ?? empty,
      set: (value) => {
        byScope.value = { ...byScope.value, [scope()]: { ...byScope.value[scope()], [field]: value } }
      },
    })
  }
  provide(VIEW_CHOICES, view => ({
    addedKeys: choice(view, 'addedKeys', NO_KEYS),
    chartMode: choice(view, 'chartMode', NO_MODES),
    shownKeys: choice(view, 'shownKeys', NO_KEYS),
    hiddenKeys: choice(view, 'hiddenKeys', NO_KEYS),
  }))
}

// The refs to hand to useCustomCharts (addedKeys), useChartMode (chartMode)
// and useGroupSelection (shownKeys and hiddenKeys: the STIGs the user checked
// and unchecked in the panel). `view` names the calling view. Without a provider (a view mounted on its own) the
// choices are local to the caller.
export function useViewChoices(view) {
  const provided = inject(VIEW_CHOICES, null)
  return provided ? provided(view) : { addedKeys: ref([]), chartMode: ref({}), shownKeys: ref([]), hiddenKeys: ref([]) }
}

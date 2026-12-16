import { ref, watch } from 'vue'
import { useAsyncState } from '../../../shared/composables/useAsyncState.js'
import { fetchRule } from '../api/assetReviewApi.js'

// selectedRuleId: optional ref to hold the selection (Asset Review passes one kept in ?ruleId)
export function useRuleDetail({ benchmarkId, revisionStr, selectedRuleId = ref(null) }) {
  const {
    state: ruleContent,
    isLoading: isRuleLoading,
    error: ruleContentError,
    execute: loadRuleContent,
  } = useAsyncState(
    ruleId => (ruleId && benchmarkId?.value && revisionStr?.value)
      ? fetchRule(benchmarkId.value, revisionStr.value, ruleId)
      : null,
    { immediate: false, initialState: null, onError: null },
  )

  // Content depends on the STIG and revision too, so the same rule id on another revision reloads;
  // immediate so a rule restored from the URL loads without having to "change".
  // Loads even with nothing to fetch, which drops a rule still on its way for the last selection.
  watch([selectedRuleId, () => benchmarkId?.value, () => revisionStr?.value], ([ruleId]) => {
    ruleContent.value = null
    loadRuleContent(ruleId)
  }, { immediate: true })

  function reloadRule() {
    loadRuleContent(selectedRuleId.value)
  }

  function clearSelectedRule() {
    selectedRuleId.value = null
  }

  return {
    selectedRuleId,
    ruleContent,
    isRuleLoading,
    ruleContentError,
    reloadRule,
    clearSelectedRule,
  }
}

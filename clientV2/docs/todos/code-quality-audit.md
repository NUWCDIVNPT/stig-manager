# Client V2 Code Quality & Architecture Audit — Findings & Action Items

Audit of `clientV2/` (~102k LOC across 726 `.js`/`.vue` files) focusing on code quality, architecture, correctness, and maintainability.

## Decided: 4.3 keeps the legacy behavior

The toolbar and the row editor on Collection Review follow different rules for rejected reviews, as they did in the legacy client. 4.3 keeps those differences and only puts the rules in one place. See 4.3 for the list.

## Order of work

| Phase | What | When |
| --- | --- | --- |
| 1 | Deletes and small bugs | Now, from `main` |
| 2 | Fetching and error handling | Now, from `main` |
| 3 | Tooling and guard rails | Now, from `main` |
| 4 | Review editing | Now, from `main` |
| 5 | Modals and duplicates | After Phase 2 |
| 6 | Module boundaries and big pages | After New Year |
| 7 | Repo-wide sweeps and nice-to-haves | After New Year |

- **Goal for New Year:** Phases 1 to 4. Phase 5 is a stretch.
- **Which fix to use:** where an item lists a Root cause or Deeper fix, follow that over its Refactor line. Moving tangled code from a `.vue` file into a `.js` composable only hides the mess unless the underlying modeling flaw is fixed.
- **Where the complexity is:** only 32 functions score over 10 for cognitive complexity, and the highest is 26. The harder problems are rules and state spread across several files, plus about 10 large files.

---

## Phase 1: Deletes and small bugs

Start from `main` now. Each item is small and stands alone.

- [x] **1.1** **Delete dead code and duplicated utilities**
  - **Done:** #2392.
  - **Order:** First, so nothing below gets fixed or linted and then deleted.
  - **Dead/unused stores:**
    - `clientV2/src/shared/stores/globalAuthStore.js` (exports `useGlobalStateStore`, 0 usages)
    - `clientV2/src/shared/stores/selectedCollection.js` (exports `useSelectedCollectionStore`, 0 usages)
  - **Dead files (nothing imports them, safe to delete):**
    - `clientV2/src/components/common/gridFilter/GridFilterBar.vue` (empty file)
    - `clientV2/src/components/common/gridFilter/filterIndicatorMode.js` (empty file)
    - `clientV2/src/components/common/CloseButton.vue`
    - `clientV2/src/components/global/ApiStateBootstrap.vue`
    - `clientV2/src/auth/AuthBootstrapError.vue`
    - `clientV2/src/features/ImportWizard/components/ImportBatchWarningStep2.vue`
    - `clientV2/src/features/AppManagement/Users/lib/usersPt.js`
    - `clientV2/src/shared/composables/useDebouncedRef.js` and `useDebouncedRef.test.js` (only the test imports it)
  - **Duplicated utility in same file:** `formatBytes()` (line 205) and `formatSize()` (line 237) in `clientV2/src/shared/lib.js`.

- [x] **1.2** **Speed up Vitest environment setup (45% of test CPU time is recreating `jsdom`)**
  - **Done:** #2393, using `pool: 'vmForks'`.
  - **Order:** Early, because it speeds up every test run after it.
  - **File:** `clientV2/vitest.config.js`
  - **Issue:** Vitest creates 232 separate `jsdom` instances per run (`~178s` total CPU time / 45% of tracked runtime).
  - **Fix:** Evaluate `pool: 'vmThreads'` (preserves per-file isolation while reusing environment setup) or `happy-dom`.

- [x] **1.3** **`filenameEscaped()` emits decimal code points inside hex `&#x` entities**
  - **Skipped:** not worth fixing. It only affects names with invisible characters, and the API and legacy client do the same thing.
  - **File:** `clientV2/src/shared/lib.js` (line 201)
  - **Issue:** `` `&#x${match.charCodeAt(0).toString().padStart(2, '0')};` `` omits radix `16` (`.toString(16)`), producing invalid hex entity codes for control characters `>= 10`.
  - **Fix:** Change `.toString()` to `.toString(16)`.

- [x] **1.4** **`getUserObject()` in `init.js` does not check `response.ok`**
  - **Done:** #2394. The request moved to `clientV2/src/auth/startupUser.js`.
  - **File:** `clientV2/src/init.js` (lines 375–395)
  - **Issue:** Calls `response.json()` and `user.collectionGrants.sort(...)` directly without checking `if (!response.ok)`, producing confusing `TypeError` failures on 401/500 responses instead of a clear HTTP error.
  - **Fix:** Check `if (!response.ok)` and throw an error including the status code before parsing/sorting.

- [x] **1.5** **`highlightText()` matches against already HTML-escaped text**
  - **Done:** #2395.
  - **Order:** Same PR as the next item.
  - **File:** `clientV2/src/shared/lib/searchUtils.js` (lines 15–26)
  - **Issue:** `escapeHtml(text)` runs *before* the regex match (`escaped.replace(regex, '<mark ...>$1</mark>')`). Searching for `amp`, `lt`, `gt`, or `quot` matches inside HTML entities (`&amp;` → `&<mark>amp</mark>;`), corrupting the rendered markup, while searching for `&` fails to match `&amp;`.
  - **Fix:** Find match ranges on the raw `text`, then slice and `escapeHtml()` each segment around `<mark>` tags.

- [x] **1.6** **Memoize search `RegExp` compilation in `HighlightText` / `highlightText()`**
  - **Skipped:** not worth fixing. Measured at about 1 ms saved per 5,000 cells.
  - **Files:** `clientV2/src/components/common/HighlightText.vue` (line 21), `clientV2/src/shared/lib/searchUtils.js` (lines 15–26)
  - **Issue:** Compiles a brand-new `new RegExp(...)` on every rendered cell on every keystroke.
  - **Fix:** Cache/memoize the compiled `RegExp` by normalized search term (can be done alongside fixing the `escapeHtml`-before-match bug in `highlightText`).

- [x] **1.7** **`OpenApiOps.getUrl` silently drops unknown params and skips `encodeURIComponent` on path params**
  - **Done:** #2402. Unknown params now throw.
  - **File:** `clientV2/src/shared/api/openApiOps.js` (lines 73–87)
  - **Issues:**
    1. Lines 73–77: `if (!op.params[param]) { delete params[param] }` silently discards unrecognized parameters — a typo in a query parameter name silently drops the filter instead of warning/throwing.
    2. Line 86: `return inParams[key]` interpolates path parameters raw without `encodeURIComponent`, which breaks if a path param contains `/`, `?`, `#`, or spaces.
  - **Fix:** Encode path parameters with `encodeURIComponent(String(inParams[key]))` and warn (in dev) or throw on unrecognized params.

- [x] **1.8** **Fix prop mutation, `:key="i"`, and missing `type="button"` in `MetadataEditor.vue`**
  - **Done:** #2403. The index key was causing edits and deletes to land on the wrong Collection metadata key. Skipped the prop mutation (works today) and `type="button"` (the app has no `<form>`).
  - **File:** `clientV2/src/components/common/MetadataEditor.vue` (lines 57–68)
  - **Issues:** `v-model="row.key"` and `v-model="row.value"` mutate objects inside `props.modelValue` directly; `:key="i"` on a deletable list shifts component/DOM state on removal (10 total `v-for :key="index"` instances across `src/`); `<button>` elements omit `type="button"` and can accidentally submit wrapping `<form>`s.

- [x] **1.9** **Collection Review toolbar enables Unsubmit when the selection has an incomplete saved review**
  - **Done:** `clientv2-unsubmit-incomplete`.
  - **File:** `clientV2/src/features/CollectionReview/composables/useReviewActionAvailability.js` (line 138)
  - **Issue:** With two or more rows selected, the legacy client turns Unsubmit off if any row is saved but incomplete. clientV2 only checks for rows with no review.
  - **Fix:** Add `c.savedIncomplete === 0` to the multi-row `unsubmit` rule.

---

## Phase 2: Fetching and error handling

Start from `main` now. `useAsyncState` goes first because the other fixes here, and the modals in Phase 5, build on it.

- [ ] **2.1** **`useAsyncState` has no unmount cleanup (`onScopeDispose`), no `reset()`, and a positional `signal` footgun**
  - **File:** `clientV2/src/shared/composables/useAsyncState.js` (lines 44–96)
  - **Issues:**
    1. Unmounting a component with an in-flight request never calls `abortController.abort()`. A late rejection can still trigger the global error modal after the user navigated away.
    2. `{ signal: abortController.signal }` is appended positionally after `...args` (`promiseFactory(...args, { signal })`). If a factory has optional parameters or callers later add an argument to `execute(...)`, `signal` silently shifts into the wrong parameter or drops cancellation (also tracked in `docs/todos/use-async-state.md`).
    3. No `reset()` method: manual `state.value = ...` clears bypass the generation counter and abort controller.
  - **Fix:** Add `onScopeDispose(() => { generation++; abortController?.abort() })`, add `reset()`, and pass `signal` via a non-positional contract.

- [ ] **2.2** **Support `shallow: true` (`shallowRef`) in `useAsyncState` for large read-mostly tables**
  - **Order:** Same file and same PR as the item above.
  - **File:** `clientV2/src/shared/composables/useAsyncState.js` (line 32)
  - **Issue:** Always wraps fetched payloads in deep `ref(initialState)`, recursively proxying thousands of nested row objects on large checklists (All STIGs: 1,000–2,000+ rows), findings, users, and STIG rules.
  - **Fix:** Add an optional `{ shallow: true }` flag using `shallowRef` for large list queries.

- [x] **2.3** **`ImportWizard` leaves the modal stuck on the `parseProgress` spinner if pre-parse fetches fail**
  - **Done:** #2406. The error modal already showed; the real bug was the wizard stuck behind it.
  - **Files:** `clientV2/src/features/ImportWizard/composables/useImportWizard.js` (lines 58–81), `clientV2/src/features/ImportWizard/composables/useFileParsing.js` (lines 33–37)
  - **Issue:** `advanceFromFileQueue()` sets `step.value = 'parseProgress'` and awaits `parser.startParsing()` (`Promise.all([fetchCollectionAssetsWithStigs, fetchInstalledStigs, fetchScapMap])`) with no `try/catch` or `useAsyncState`. A failed request falls through to `window.onunhandledrejection` and leaves the wizard permanently stuck on `parseProgress` after dismissing the modal.
  - **Fix:** Wrap `runParsing()` with `useAsyncState` (or `try/catch` calling `triggerError(err)` and resetting `step.value = 'fileQueue'`).

- [x] **2.4** **`CollectionReview.vue` bulk actions rely on unhandled rejections & ignore `failedValidation`**
  - **Done:** #2404. Reports how many reviews were not saved and why, by comparing the saved count with the selection: the API leaves Assets with no review out of `failedValidation` when no result is sent.
  - **File:** `clientV2/src/features/CollectionReview/components/CollectionReview.vue` (lines 323–338, 372–386)
  - **Issue:** `runBulkAction` and `onBatchEditConfirm` wrap `postReviewBatch(...)` in `try { ... } finally { isBulkSaving.value = false }` with no `catch` / `useAsyncState` (relying accidentally on global unhandled rejection capture), and unlike `useBulkReviewStatus.js:24-26`, never check `response?.failedValidation > 0` to call `triggerError(...)`.
  - **Fix:** Move both onto `useAsyncState` (or explicit `catch (err) { triggerError(err) }`) and report `response?.failedValidation > 0`.

- [x] **2.5** **`CollectionReview.vue` `handleRouteError` swallows 500 / network errors on `fetchCollection`**
  - **Done:** #2404.
  - **File:** `clientV2/src/features/CollectionReview/components/CollectionReview.vue` (lines 50–72)
  - **Issue:** Same bug as `AssetReview.vue` — `handleRouteError` only checks `400`/`403`/`404` and silently drops 500/network failures on `fetchCollection`, leaving `fieldSettings` and `canAccept` silently wrong with zero UI error.
  - **Fix:** Add `else { triggerError(err) }` inside `handleRouteError`.

- [x] **2.6** **`StigLibrary.vue` `loadRevisions` suppresses global error modal and never reads `error`**
  - **Skipped:** not a real gap. The breadcrumb fetches the same revisions at the same time and reports a failure.
  - **File:** `clientV2/src/features/STIGLibrary/components/StigLibrary.vue` (lines 60–67)
  - **Issue:** `useAsyncState(bm => fetchStigRevisions(bm), { immediate: false, initialState: [], onError: null })` opts out of the global error modal without destructuring or displaying `error`. A 500/network failure leaves the revisions picker silently empty.
  - **Fix:** Remove `onError: null` (use the global error modal) or destructure `error` and render an inline error + retry.

- [x] **2.7** **`Findings.vue` `loadLabels` suppresses global error modal and never reads `error`**
  - **Done:** #2404. Findings mounts its tab later than the label picker, so its own failure could go unreported.
  - **File:** `clientV2/src/features/Findings/components/Findings.vue` (lines 92–95)
  - **Issue:** `fetchCollectionLabels` passes `onError: null` without destructuring `error`. A 500/network failure silently strips label pills from every finding row with zero indication.
  - **Fix:** Remove `onError: null` or surface an inline warning.

- [x] **2.8** **Logout failure is completely silent in production**
  - **Done:** `clientv2-silent-auth-errors`. `logout()` throws, and MenuBar reports it with `triggerError`.
  - **Files:** `clientV2/src/init.js` (lines 227–240), `clientV2/src/features/MenuBar/components/MenuBar.vue` (lines 70–72)
  - **Issue:** `oidcWorker.logout()` only logs `console.error('[init] Logout failed:', response.error)` — and `init.js:12` silences `console.error` to a no-op in production. Clicking Sign Out when logout fails silently does nothing.
  - **Fix:** Surface the failure via `triggerError(...)` in `MenuBar.vue` (or reject/return the failure from `oidcWorker.logout()`).

- [x] **2.9** **`navigationGuards.js` + `useCurrentUser.refreshUser()` turns API 500s into 404s**
  - **Done:** `clientv2-silent-auth-errors`. The guard uses a new `loadUser()` that throws, and `router.onError` reports it, so the navigation is cancelled instead of showing a 404. `refreshUser()` after saves now reports failures without throwing. A refresh slower than 2 seconds still shows the 404.
  - **Files:** `clientV2/src/shared/composables/useCurrentUser.js` (lines 37–44), `clientV2/src/router/navigationGuards.js` (lines 36–40)
  - **Issue:** `refreshUser()` catches and only calls `console.error` (no-op in prod). During a server outage, `navigationGuards` refreshes grants before denying access, swallows the 500, and sends the user to the 404 page instead of showing an API error.

- [ ] **2.10** **Standardize async error handling & clean up silent catches / deep clones**
  - Files like `clientV2/src/components/common/grants/GrantsPanel.vue` (lines 88–145) bypass `useAsyncState` with manual `try { await ... } catch (error) { triggerError(error) }` boilerplate (no race guard, no abort, no shared loading state).
  - Audit **12 empty `catch {}` blocks** silently swallowing errors (e.g., `GridCopyMenu.vue:21`, `LogStreamViewer.vue:167`, `useFileDropZone.js:82`).
  - Replace `JSON.parse(JSON.stringify(...))` deep clones (e.g., `useCollectionSettingsSave.js:31`, `useImportOptions.js:55`) with `structuredClone()`.

---

## Phase 3: Tooling and guard rails

Can start now: #2388 and #2389 are merged.

- [ ] **3.1** **Fix 256 ESLint errors / 14 warnings and enforce `npm run lint` in CI**
  - **Order:** Before the refactors in Phases 4 and 5, so their diffs show only real changes.
  - **File:** `clientV2/eslint.config.js`
  - **Top rule failures:**
    - `style/max-statements-per-line`: 116
    - `no-undef`: 43 (mostly `STIGMAN` and SharedWorker `onconnect` not declared in `languageOptions.globals`)
    - `curly`: 14
    - `unused-imports/no-unused-vars` + `no-unused-vars`: 12
    - `perfectionist/sort-imports` / `sort-named-imports`: 11
    - `style/no-tabs`: 6, `no-restricted-globals`: 6, `test/prefer-lowercase-title`: 5, `style/quote-props`: 5
  - **Fix:** Declare `STIGMAN` (and worker globals in worker overrides) in `eslint.config.js`, run `npm run lint:fix`, resolve remaining errors, and gate PRs on `npm run lint`.

- [x] **3.2** **Configure the `@/` path alias in `vite.config.js` (currently broken vs `vitest.config.js` & docs)**
  - **Done:** `clientv2-theme-and-alias`. Config only (`vite.config.js` and `jsconfig.json`); existing imports were not moved.
  - **Order:** Only the config goes here. Move imports over as you touch each file.
  - **Files:** `clientV2/vite.config.js` (missing alias) vs `clientV2/vitest.config.js` (line 8 defines `@`) and `docs/architecture/` / `docs/components/LogicExtraction.md` (document `@/`).
  - **Impact:** `0` `@/` imports in source and **429 deep relative imports** (`../../../../...`).
  - **Fix:** Add `resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } }` to `vite.config.js` (and `jsconfig.json`) and migrate deep relative imports incrementally.

- [x] **3.3** **Consolidate duplicate PrimeVue theme packages**
  - **Done:** `clientv2-theme-and-alias`. `@primevue/themes` is deprecated and removed. `@primeuix/themes` stays on 1.x.
  - **Files:** `clientV2/package.json` (lines 18–19), `clientV2/src/primevueTheme.js` (lines 1–2)
  - **Issue:** Both `@primeuix/themes` (`^1.2.3`) and `@primevue/themes` (`^4.4.1`) are installed and mixed (`Material` imported from `@primeuix/themes/material`, `definePreset` imported from `@primevue/themes`).
  - **Fix:** Standardize on `@primeuix/themes` (PrimeVue 4's canonical theme package) and remove `@primevue/themes`.

- [x] **3.4** **Fix 8 non-existent CSS custom properties used in 33 places**
  - **Done:** `clientv2-code-cleanup`. The splitter gutters are now explicitly `transparent`, which is the intended look and how they already rendered. `cssTokenConventions.test.js` fails on any undefined token.
  - None of the following exist in `clientV2/src/style.css` (splitters/borders using them silently resolve to transparent, or only "work" because of banned literal hex fallbacks):
    - `--color-border-dark` (**20 uses** — `CollectionView.vue`, `AssetReview.vue`, `AppData.vue`, `CollectionsTab.vue`, `MysqlTab.vue`, etc.)
    - `--color-text-default` (4 uses — `ActionButton.vue:35`, `GrantsPanel.vue:436`, `StigList.vue:432`, etc.)
    - `--color-warning` (3 uses — `ReviewEditPopover.vue:942-945`, masked by `#f39c12` / `#f1c40f` fallbacks)
    - `--color-background-soft` (2 uses — `AssetChecklistGridTable.vue:570`, `ImportAssetsCsvButton.vue:175`)
    - `--color-background-primary` (1 — `ExportTreeView.vue:260`), `--color-bg-elevated` (1 — `pillsPicker.css:27`), `--color-text-secondary` (1 — `RemoveStigModal.vue:192`), `--color-text-warning` (1 — `TransferAssetButton.vue:191`)
  - **Fix:** Map each to its real `style.css` token (or add missing tokens intentionally) and enforce token existence in convention tests.

- [ ] **3.5** **Eliminate noisy Vue warnings in test output**
  - **Example:** `clientV2/src/features/AssetReview/tests/AssetChecklistGridHeader.test.js` logs repeated `[Vue warn]: injection "Symbol(route location)" not found` warnings on stderr without failing tests, masking real regression warnings.
  - **Fix:** Provide a default router stub in `renderWithProviders` (`src/testUtils/utils.js`) and fail or surface unexpected Vue warnings in test setup.

---

## Phase 4: Review editing

Can start now: #2388 and #2389 are merged. This is the most important refactor because it protects reviewers' unsaved text and decides what they can accept or reject.

- [x] **4.1** **`AssetReview.vue` `handleRouteError` swallows 500 / network errors on `fetchCollection` & `fetchAsset`**
  - **Done:** #2404.
  - **File:** `clientV2/src/features/AssetReview/components/AssetReview.vue` (lines 51–65)
  - **Issue:** `handleRouteError` only redirects on `[400, 403, 404]` with no `else { triggerError(err) }` (unlike `CollectionView.vue:55-63`). A 500 or network error on `fetchCollection` is completely swallowed — no modal, no inline error, and the page silently runs with wrong `defaultFieldSettings` and `canAccept = false`. On `fetchAsset`, a 500 never opens the global error modal (only renders raw `{{ error }}` text without the diagnostic report).
  - **Fix:** Add `else { triggerError(err) }` inside `handleRouteError`.

- [ ] **4.2** **Normalize API data once instead of checking its shape everywhere**
  - **Order:** Do `status`, `canAccept` and the role constants here, because the next item needs them. The `String(...)` ID cleanup can wait until after New Year.
  - **Issues:**
    1. Review `status` can be a string or an object with `label`, and 9 places handle both (`useReviewActionAvailability.js:37,80`, `RuleTableGrid.vue:451`, `useFindingReviews.js:54`, `IndividualFindingsGrid.vue:85`, `bulkReviewStatus.js:4`, `AssetChecklistGridTable.vue:371`, `checklistUtils.js:77`, `gridSorts.js:23`).
    2. IDs are wrapped in `String(...)` on about 70 lines, and 15 ID props accept `[String, Number]`.
    3. `canAccept` is computed separately in `AssetReview.vue:95`, `CollectionReview.vue:78` and `useImportCollection.js:11`.
    4. `roleId >= 3` is hardcoded in `CollectionView.vue:47`, `useAssetTransfer.js:30` and `exportResultsLogic.js:56`. `grantsUsers.js:102,106` compares with `4` although `OWNER_ROLE_ID` exists in `roleOptions.js`.
  - **Fix:** Convert status and IDs to one shape in the API functions, then delete the checks. Add named role constants and one shared `canAccept` helper.

- [ ] **4.3** **Keep review status rules in one place**
  - **Files:** `clientV2/src/features/CollectionReview/composables/useReviewActionAvailability.js`, `clientV2/src/features/AssetReview/lib/bulkReviewStatus.js`, `clientV2/src/shared/lib/reviewButtonStates.js`
  - **Decided:** keep the legacy behavior. The toolbar copies the legacy Collection Review toolbar (`setReviewsGridButtonStates` in `client/src/js/collectionReview.js`). The row editor copies the legacy Asset Review form (`setReviewFormItemStates` in `client/src/js/SM/Review.js`). The API lets a user who can accept set any status on a complete review, so both paths work.
  - **Intended differences, do not change:**
    1. For a rejected review, the toolbar enables Accept, but the row editor needs the review edited and resubmitted first.
    2. The toolbar can reject one already rejected row, but not two or more.
    3. For an unchanged rejected review, the toolbar enables Submit, but the editor's Save and Resubmit stays off until the review is edited.
  - **Fix:** Define one table of status to allowed actions in `src/shared/lib/`, with separate columns for the toolbar with one row, the toolbar with several rows, and the editor. Have the toolbar, the row editor and the bulk actions read from it. Add tests for the current behavior first, so the move changes nothing.

- [ ] **4.4** **Give unsaved-edit protection one owner**
  - **Order:** Before the popover rewrite, so the new panel is built around one `mode`.
  - **Files:** `clientV2/src/components/common/ReviewEditPopover.vue` (lines 79-82), `clientV2/src/features/AssetReview/components/AssetChecklistGrid.vue`, `clientV2/src/features/AssetReview/components/AssetReview.vue`, `clientV2/src/features/CollectionReview/components/RuleTableGrid.vue`, `clientV2/src/features/CollectionReview/components/CollectionReview.vue`
  - **Issues:**
    1. `blockIfUnsaved()` is called by hand in 13 places across 4 files. Any new way to leave a row that forgets the call loses the user's text.
    2. The popover tracks one lifecycle in 4 separate refs (`closing`, `awaitingSave`, `showUnsavedWarning`, `saveFailure`), so contradictory combinations are possible. Commit `a55061b9` fixed real text loss caused by `closing` staying set.
  - **Fix:** Replace the 4 refs with one `mode` value (`closed`, `editing`, `warning`, `saving`, `saveFailed`), and send every row change, refresh, scroll and bulk action through one function that decides whether the editor may close.

- [ ] **4.5** **`ReviewEditPopover.vue` — 1,103 lines (473 script / 195 template / 430 CSS, 17 DOM ops)**
  - **File:** `clientV2/src/components/common/ReviewEditPopover.vue`
  - **Why it's tangled:** Mixes 4 concerns in one SFC: review form UI, a 4-flag close/save state machine (`closing`, `awaitingSave`, `showUnsavedWarning`, `saveFailure`) fighting PrimeVue's hide lifecycle, ~160 lines of manual viewport-flip DOM math + private `pv.unbindContentResizeListener?.()`, and a `setTimeout(..., 0)` `pointerdown` outside-click handler with hardcoded `.p-multiselect-*` selectors.
  - **Refactor:** Extract `usePopoverPlacement()` (DOM geometry/ResizeObserver/flip logic) and `useGuardedPopover()` (outside-click + dirty-close guard).
  - **Root cause:** Fighting PrimeVue's `<Popover>` instead of owning the floating container. PrimeVue `<Popover>` is built for lightweight dismiss-on-outside-click popups, not stateful, resizable, dirty-guarded editors. That mismatch is why ~250 lines exist purely to fight PrimeVue: calling private `pv.unbindContentResizeListener?.()`, positioning a fake invisible `anchorEl`, re-showing inside `nextTick` in `onPopoverHide` because close isn't cancellable, and running a `setTimeout(..., 0)` `pointerdown` handler with hardcoded `.p-multiselect-*` class allowlists.
  - **Deeper fix:** Replace PrimeVue `<Popover>` here with a `<Teleport to="body">` floating panel you control directly — half the complexity disappears instead of moving to a composable.

- [ ] **4.6** **`AssetChecklistGrid.vue` (500 lines / 414 script) & `RuleTableGrid.vue` (709 lines / 372 script)**
  - **Files:** `clientV2/src/features/AssetReview/components/AssetChecklistGrid.vue`, `clientV2/src/features/CollectionReview/components/RuleTableGrid.vue`
  - **Why it's tangled:** Both independently duplicate `ReviewEditPopover` wiring, `putReview`/`patchReview` `useAsyncState` wrappers, `openRowEditor`, `blockIfUnsaved`, `onPopoverSave`, and `onStatusAction` alongside column config, search, and selection logic.
  - **Refactor:** Extract a shared `useReviewRowEditor()` composable used by both grids.

- [ ] **4.7** **`CollectionReview.vue` — 495 lines (387 script, 5 watchers, 17 computeds)**
  - **File:** `clientV2/src/features/CollectionReview/components/CollectionReview.vue`
  - **Why it's tangled:** God orchestrator juggling 6+ `useAsyncState` calls (checklist, assets, rule detail, reviews, batch save, collection), review merging, reject modal, archive export, and route-leave guards in one `<script setup>` (whereas `AssetReview` already split out `useChecklistData` and `useRuleDetail`).
  - **Refactor:** Extract `useCollectionChecklist()` and `useRuleReviews()`.
  - **Root cause:** `CollectionReview.vue` chains 3 interlocking watchers (`stigKey` → `gridData` → `selectedRuleId`) with a manual `let ruleLoadedFor = null` deduplication hack to patch over unchanged-selection edge cases. Drive rule/review fetches from a single composite key instead.

---

## Phase 5: Modals and duplicates

Can start from `main` once Phase 2 is merged.

- [ ] **5.1** **Untangle `confirmRemove()` in `useStigRemoval.js`**
  - **File:** `clientV2/src/features/AppManagement/STIGManage/composables/useStigRemoval.js` (line 75)
  - **Issues:**
    1. It scores 25 for cognitive complexity and nests 5 levels deep, because it handles whole-STIG removal, revision removal, the 422 "in use" retry and the 404 refetch in one function.
    2. The `finally` block checks `removeModalVisible` to work out whether a retry was requested, so the modal's visibility controls the cleanup.
  - **Fix:** Split it into one function for STIGs and one for a revision. Have each return `done` or `needsForce`, and let `confirmRemove()` open or clear the modal from that result.

- [ ] **5.2** **Heavy form modals: `ReviewAgingRuleEditModal.vue` (659 lines, 6 watchers), `AssetFormModal.vue` (644 lines), `StigAssignmentModal.vue` (572 lines)**
  - **Order:** Needs the `useAsyncState` unmount cleanup from Phase 2, or closing a modal will not cancel its requests. Try the `v-if` change on `StigAssignmentModal.vue` first.
  - **Files:** `clientV2/src/features/CollectionManage/components/Configuration/ReviewAgingRuleEditModal.vue`, `clientV2/src/features/CollectionManage/components/Asset/AssetFormModal.vue`, `clientV2/src/features/CollectionManage/components/Stig/StigAssignmentModal.vue`
  - **Why it's tangled:** Cascading watchers + multiple dependent async pickers (`allAssets`, `allLabels`, `collectionStigs`, `assetStigs`, `labelStigs`) + scope-reset logic packed inline in the modal SFC.
  - **Refactor:** Extract target-picker / form-state composables (e.g., `useAgingRuleTargetPicker()`).
  - **Root causes:**
    - `ReviewAgingRuleEditModal.vue` stores the target twice (`form.target` AND 4 refs `targetScope`/`selectedAsset`/`selectedLabel`/`selectedStigId`) and runs 6 watchers to sync them bidirectionally. Derive `target` once via `computed` (or on save) instead.
    - `StigAssignmentModal.vue` mirrors `useAsyncState`'s own state into 4 duplicate refs (`stigs`, `assets`, `stigAssets`, `labelMap`) and adds a manual `let openGeneration = 0` counter on top of `useAsyncState`'s built-in race guard.
    - "Keep-mounted + manual reset" modals instead of mount-on-open (`v-if`): `ImportStigModal.vue`, `ReviewAgingRuleEditModal.vue`, `StigAssignmentModal.vue`, and `AssetFormModal.vue` stay mounted while closed and write 40–80 lines of `watch(() => props.visible, ...)` reset logic + generation counters to simulate a fresh mount.
  - **Deeper fix:** Mount modal body content with `v-if="visible"` so Vue's mount/unmount lifecycle resets form state and cancels in-flight async work automatically.

- [ ] **5.3** **`ImportStigModal.vue` — 903 lines (268 script / 278 template / 352 CSS, 7 watchers)**
  - **Order:** After the form modals, using the same `v-if` approach.
  - **File:** `clientV2/src/features/AppManagement/STIGManage/components/ImportStigModal.vue`
  - **Why it's tangled:** 7 `watch()` blocks coordinated through mutable flags (`closeAction`, `let reopeningForResults = false`) branching `props.visible` between reset, minimize, stop, and reopen, combined with drag-and-drop, virtual-scroll frontier following, and grid search.
  - **Refactor:** Move open/minimize/reopen/stop transitions into explicit methods on `stigImportStore` instead of inferring intent inside `watch(() => props.visible)`.
  - **Root cause:** `ImportStigModal.vue` multiplexes 4 different lifecycle intents (fresh open, reopen live, reopen results, minimize vs stop) through one boolean `props.visible`, forcing sentinel flags (`closeAction`, `let reopeningForResults = false`) and 7 watchers to guess *why* it changed. Use explicit store transition methods + a discriminated `mode` enum instead.

- [ ] **5.4** **Merge copy-pasted component pairs**
  - Line counts below are identical lines in runs of 4 or more.
  - `ReviewHistoryTab.vue` and `ReviewOtherAssetsTab.vue` (`components/common/ReviewResources/`): 87 of about 135 script lines and 92 of about 107 CSS lines.
  - `CollectionQuickCreateModal.vue` (`features/NavRail/`) and `CollectionCreateModal.vue` (`features/AppManagement/Collections/`): 65 of the quick modal's 85 script lines and 53 of its 56 CSS lines.
  - `CreateUserGroupModal.vue` and `PreRegisterUserModal.vue` (`features/AppManagement/`): 88 of about 94 CSS lines.
  - **Fix:** Build each pair from one shared component and pass in only what differs. For the third pair, share the stylesheet.

---

# After New Year

## Phase 6: Module boundaries and big pages

Move the shared code first, so the page refactors have somewhere to import from.

- [ ] **6.1** **Break bidirectional cross-feature dependency cycles**
  - **`MetaCollectionView` ↔ `CollectionMetrics` (6 imports):**
    - `MetaCollectionView/components/CollectionFilterPills.vue:4` → `CollectionMetrics/components/MetaMetricsFilter.vue`
    - `MetaCollectionView/components/MetaCollectionView.vue:12` → `CollectionMetrics/components/MetaCollectionMetrics.vue`
    - `MetaCollectionView/components/MetaCollectionView.vue:13` → `CollectionMetrics/components/MetaExportMetrics.vue`
    - `CollectionMetrics/components/MetaCollectionMetrics.vue:4` → `MetaCollectionView/api/metaApi.js` (`fetchMetaMetricsSummary`)
    - `CollectionMetrics/components/MetaMetricsFilter.vue:8` → `MetaCollectionView/api/metaApi.js` (`fetchMetaCollections`)
    - `CollectionMetrics/components/MetaMetricsFilter.vue:9` → `MetaCollectionView/composables/useMetaCollectionFilter.js` (`MAX_SENT_IDS`)
  - **`CollectionView` ↔ `Findings` (2 imports):**
    - `CollectionView/components/CollectionView.vue:26` → `Findings/components/Findings.vue`
    - `Findings/api/findingsApi.js:5` → `CollectionView/api/collectionApi.js` (`fetchCollectionStigSummary`)
  - **Fix:** Move shared API/composable primitives (`metaApi.js`, `MAX_SENT_IDS`, `fetchCollectionStigSummary`) into `src/shared/`.

- [ ] **6.2** **Lift shared helpers/APIs trapped inside one feature out of `src/features/`**
  - Remaining cross-feature imports (18 total; composition imports like `CollectionView` → tab views are acceptable, but the shared logic/API ones leak feature internals):
    - `AppManagement/Collections/components/CollectionCreateModal.vue:14` → `CollectionManage/components/Configuration/collectionValidation.js`
    - `NavRail/components/CollectionQuickCreateModal.vue:14` → `CollectionManage/components/Configuration/collectionValidation.js`
    - `AppManagement/Collections/components/CollectionCreateModal.vue:19` → `CollectionManage/lib/grantsUsers.js`
    - `CollectionReview/components/RuleTableGrid.vue:30` → `AssetReview/api/assetReviewApi.js` (`patchReview`, `putReview`)
    - `Findings/components/IndividualFindingsGrid.vue:35` → `AssetReview/lib/assetReviewSearchKey.js`
    - `AssetStigImport/components/AssetStigImportModal.vue:6-8` & `AssetStigImport/composables/useAssetStigImport.js:3-4` → `ImportWizard/*` (5 imports)
    - `AssetReview/components/AssetChecklistGridHeader.vue:19` → `AssetStigImport/components/AssetStigImportModal.vue`
    - `CollectionManage/components/Asset/ImportResultsButton.vue:5` → `ImportWizard/components/ImportResultsModal.vue`
    - `CollectionMetrics/components/CollectionImportResults.vue:6` → `ImportWizard/components/ImportResultsModal.vue`
    - `MenuBar/components/MenuBar.vue:12` → `MetaCollectionView/components/CollectionFilterPills.vue`
    - `CollectionView/components/CollectionView.vue:22-25` → `CollectionManage.vue`, `CollectionExportMetrics.vue`, `CollectionImportResults.vue`, `CollectionMetrics.vue`

- [ ] **6.3** **Fix inverted layer dependencies (`shared/` & `components/common/` importing up into `features/`)**
  - `clientV2/src/shared/stores/collectionCloneProgressStore.js:2` → `features/CollectionManage/components/CollectionCloneProgressNotification.vue`
  - `clientV2/src/shared/stores/collectionExportProgressStore.js:2` → `features/CollectionManage/ExportResults/components/CollectionExportProgressNotification.vue` *(lines 9–10 also keep copy-pasted `dstCollectionId` / `dstCollectionName` fields from the clone store)*
  - `clientV2/src/shared/stores/importProgressStore.js:2` → `features/ImportWizard/components/ImportProgressNotification.vue`
  - `clientV2/src/components/common/grants/GrantsPanel.vue:10` → `features/CollectionManage/lib/grantsUsers.js`
  - **Fix:** Move `grantsUsers.js` into `src/shared/lib/` (or `components/common/grants/`), and either colocate feature-specific progress stores inside their feature folders or inject the notification component when starting a job.

- [ ] **6.4** **Lazy-load heavy tabs in `CollectionView.vue` and remove dummy `EmptyComponent` route stub**
  - **Order:** Do the three `CollectionView.vue` items as one job.
  - **Files:** `clientV2/src/features/CollectionView/components/CollectionView.vue` (lines 22–30), `clientV2/src/router/index.js` (line 25, lines 70–111)
  - **Issue:** `CollectionView.vue` synchronously imports `CollectionManage`, `Findings`, `CollectionStigsTab`, `CollectionAssetsTab`, and `CollectionLabelsTab` (so even read-only users bundle `CollectionManage`), while `router/index.js` maps all child routes to `const EmptyComponent = { template: '<div><router-view></router-view></div>' }` (which also uses a string `template` incompatible with runtime-only Vue if ever mounted).
  - **Fix:** Use `defineAsyncComponent` for heavy tabs (especially `CollectionManage` and `Findings`), or render real lazy route children via `<router-view>` + `<KeepAlive>`.

- [ ] **6.5** **`CollectionView.vue` — 444 lines (5 watchers)**
  - **File:** `clientV2/src/features/CollectionView/components/CollectionView.vue`
  - **Why it's tangled:** Hand-rolls Vue Router nested tabs (`routeToTab`/`tabToRoute`, `visitedTabs`, `tabLabelNames` diffed via `JSON.stringify`), statically imports every tab feature, and mixes sidebar collapse `setTimeout`s + unguarded `localStorage.getItem`.
  - **Refactor:** Extract `CollectionDashboardSidebar.vue` and lazy-load tabs via `defineAsyncComponent` (or nested `<router-view>` + `<KeepAlive>`).
  - **Root cause:** `CollectionView.vue` hand-rolls `<router-view>` + `<KeepAlive>` (`routeToTab`/`tabToRoute`, `visitedTabs`, `tabLabelNames` diffed with `JSON.stringify`, dummy `EmptyComponent` routes) and uses `setTimeout(..., 300)` instead of `transitionend`.

- [ ] **6.6** **Fix small hygiene/lifecycle issues in `CollectionView.vue`**
  - **File:** `clientV2/src/features/CollectionView/components/CollectionView.vue`
  - **Issues:**
    - Lines 136 & 197: Uncleaned `setTimeout(..., 300)` calls (rapid toggling can flip animation flags prematurely; not cleared on unmount).
    - Line 185: `localStorage.getItem(DASHBOARD_STORAGE_KEY)` is unguarded while `setItem` (line 202) is in `try/catch`; should use `src/shared/lib/localStorage.js`.
    - Lines 387–391: Hardcoded `hsl(...)` colors on `.dot--*` classes instead of theme tokens from `style.css`.

- [ ] **6.7** **`MetricsSummaryGrid.vue` — 638 lines (449 script / 71 template)**
  - **File:** `clientV2/src/components/common/MetricsSummaryGrid.vue`
  - **Why it's tangled:** Polymorphic mega-grid sniffing row keys (`'assetId' in m[0] && 'benchmarkId' in m[0]`) to morph into 5 different grids (`collection`, `asset`, `stig`, `label`, `unagg`), with ~250 lines of inline column definitions and CORA math inside `<script setup>`.
  - **Refactor:** Move column schema definitions and row normalization into a pure `metricsGridColumns.js` module.
  - **Root cause:** Polymorphic "do-everything" grid with runtime shape-sniffing. Sniffs raw object keys (`'assetId' in m[0] && 'benchmarkId' in m[0]`) and branches through 4 separate `switch (aggregationType.value)` blocks (`columns`, `data`, `defaultSortField`, `columnSetKey`, `exportFilename`) plus boolean/string escape hatches (`parentAggType`, `collectionCount`), even though every caller already knows which entity it fetched.
  - **Deeper fix:** Invert control — make `MetricsSummaryGrid` a dumb base grid accepting `{ columns, rows, defaultSort, exportBasename, storageKey }` (or thin entity-specific wrappers) instead of a 5-way polymorphic switchboard.

- [ ] **6.8** **Findings grids: `AggregatedFindingsGrid.vue` (710 lines) & `IndividualFindingsGrid.vue` (603 lines)**
  - **Files:** `clientV2/src/features/Findings/components/AggregatedFindingsGrid.vue`, `clientV2/src/features/Findings/components/IndividualFindingsGrid.vue`
  - **Why it's tangled:** Heavy template, inline PrimeVue PT objects, and 330+ lines of CSS in `AggregatedFindingsGrid`.
  - **Refactor:** Extract shared findings DataTable PT/styles and `FindingsScopeTrigger.vue` (STIG scope button + popover).

- [ ] **6.9** **Pure-JS monoliths: `init.js` (402 lines, 28 DOM/global ops) & `useAssetStigImport.js` (418 lines, 13 refs)**
  - **Order:** Do `init.js` together with the next two items.
  - **Files:** `clientV2/src/init.js`, `clientV2/src/features/AssetStigImport/composables/useAssetStigImport.js`
  - **Why it's tangled:** `init.js` mixes raw `innerHTML` splash rendering, OIDC callback routing, `SharedWorker` creation, `BroadcastChannel`, service worker setup, and `STIGMAN.*` mutations in one file. `useAssetStigImport.js` packs 13 refs across file queuing, option management, and execution into one composable.
  - **Refactor:** Split `init.js` into `bootstrap/splashDom.js`, `bootstrap/oidcBootstrap.js`, `bootstrap/stateWorkerBootstrap.js`; split `useAssetStigImport.js` by stage.

- [ ] **6.10** **Deduplicate `BroadcastChannel` listeners on `STIGMAN.oidcWorker.channelName`**
  - **Files:** `clientV2/src/init.js:272` and `clientV2/src/auth/useOidcWorker.js:7`
  - **Issue:** Two separate `BroadcastChannel` instances listen to the same channel to react to `accessToken` / `noToken` independently.

- [ ] **6.11** **Remove implicit global `STIGMAN` coupling across app modules**
  - **Scope:** 52 references across 15 non-test files (including module-evaluation-time reads in `src/router/index.js:277`, `src/shared/api/apiClient.js`, `src/auth/*`, `src/features/Home/components/Home.vue`, `src/features/AppManagement/Appinfo/lib/appInfoSharing.js`, `src/features/AppManagement/Users/lib/userDisplay.js`).
  - **Fix:** Centralize runtime config/env behind a single bootstrapped config module (`useEnv` / `configureEnv`) initialized once in `init.js`/`main.js`.

- [ ] **6.12** **`TourHost.vue` — 430 lines (299 script, 10 DOM ops)**
  - **File:** `clientV2/src/components/global/TourHost.vue`
  - **Why it's tangled:** Custom `requestAnimationFrame` polling loop (`TRACK_MS`/`TRACK_MAX_MS`) querying `[data-tour="..."]`, spotlight/card geometry math, and synthetic `MouseEvent('click')` dispatching with a `let navigatedByClick` flag all live in the component.
  - **Refactor:** Extract `useSpotlightTarget()` for geometry + rAF tracking; keep `TourHost.vue` presentational.
  - **Root cause:** `TourHost.vue` polls the DOM at 60fps via `requestAnimationFrame` (`TRACK_MS`/`TRACK_MAX_MS`) and dispatches synthetic `MouseEvent('click')` with `let navigatedByClick = false` to drive UI transitions from outside. Replace rAF polling with `ResizeObserver`/`MutationObserver` and trigger router/actions directly instead of faking clicks.

---

## Phase 7: Repo-wide sweeps and nice-to-haves

Independent of each other, so pick these up in any order.

- [ ] **7.1** **Virtualize unbounded `<DataTable>` components (18 of 44 lack virtual scroll & pagination)**
  - **Key unbounded admin tables:**
    - `clientV2/src/features/AppManagement/Users/components/UserList.vue:159`
    - `clientV2/src/features/AppManagement/Collections/components/CollectionList.vue:93`
    - `clientV2/src/features/AppManagement/UserGroups/components/UserGroupList.vue:96`
    - `clientV2/src/features/AppManagement/LogStream/components/TransactionGrid.vue:138`
    - `clientV2/src/features/AppManagement/Appinfo/components/common/ReportTableBase.vue:120`
  - **Fix:** Add `virtual-scroller-options` (with `rowHeightPx`) to tables that scale with tenant size.

- [ ] **7.2** **Eliminate 205 KB `chart.js/auto` bundle chunk used for 1 doughnut chart**
  - **File:** `clientV2/src/features/CollectionMetrics/components/Progress.vue` (lines 2, 133)
  - **Issue:** `primevue/chart` pulls in all of `chart.js/auto` (bar, line, radar, scatter, scales, plugins) just to render one doughnut chart.
  - **Fix:** Register only `DoughnutController` + `ArcElement` + `Tooltip` via tree-shaken `chart.js`, or render a lightweight inline SVG doughnut.

- [ ] **7.3** **Clean up design-token violations & PrimeVue PT sprawl**
  - **Scope:** **149 literal hex/rgb/hsl colors** outside `style.css`, **58 `var(--token, fallback)`** declarations (banned by `ComponentStandards.md`), **102 `!important` overrides**, and **235 local `*Pt` objects across 124 files**.
  - **Fix:** Push repeated PrimeVue styling into `clientV2/src/primevueTheme.js` preset semantic/component tokens, remove fallback values from `var()`, and extend `typographyConventions.test.js` with a color-token + valid-CSS-var convention test so regressions fail CI.

- [ ] **7.4** **Modernize legacy-style `PercentageColumn.vue` and remove unscoped `<style>` blocks**
  - **File:** `clientV2/src/components/columns/PercentageColumn.vue`
  - **Issues:** Builds raw HTML string with `v-html="renderPct(...)"`, uses unscoped `<style>`, and hardcodes literal colors (`#425722`, `hsl(209deg 48% 26%)`, `hsl(5deg 56% 21%)`) violating `docs/components/ComponentStandards.md`.
  - **Other unscoped `<style>` blocks (6 more):**
    - `clientV2/src/features/AppManagement/STIGManage/components/StigList.vue:449`
    - `clientV2/src/features/AppManagement/Appinfo/components/collections/CollectionTableBase.vue:51`
    - `clientV2/src/features/AppManagement/ServiceJobs/components/JobsTable.vue:268`
    - `clientV2/src/components/common/LongTextPopover.vue:55`
    - `clientV2/src/components/global/GlobalNotifications.vue:38`
    - `clientV2/src/components/global/GlobalServiceOverlay.vue:61`

- [ ] **7.5** **Convert the last non-`<script setup>` SFC for consistency**
  - `clientV2/src/components/common/ActionToolbar.vue`

- [ ] **7.6** **Fragile reach-in to undocumented PrimeVue internals for row context menu**
  - **File:** `clientV2/src/primevueTheme.js` (lines 33–35)
  - **Issue:** `instance.$parentInstance?.$parentInstance` depends on PrimeVue's private internal component tree depth and can break silently on minor PrimeVue upgrades.
  - **Fix:** Replace with a documented PrimeVue DataTable event (`@row-contextmenu`) or a thin wrapper/composable.

- [ ] **7.7** **Cap unbounded module-level session caches**
  - **Files:** `clientV2/src/shared/composables/useGridSearch.js`, `clientV2/src/shared/composables/useGridSort.js`, `clientV2/src/router/lastViews.js`
  - **Issue:** Module-level `Map`s accumulate entries across every collection/asset/STIG visited in a session with no eviction cap.

- [ ] **7.8** **Avoid `JSON.stringify` inside reactive `computed`s**
  - **Files:** `clientV2/src/components/common/gridFilter/RuleBuilderFilter.vue` (line 106), `clientV2/src/components/common/GridFilterButton.vue` (line 70)
  - **Issue:** Re-serializes filter rule arrays on every reactive tick to check dirty/applied equality; replace with a lightweight structural comparator.

- [ ] **7.9** **Centralize repeated PrimeVue & router test stubs in `src/testUtils/`**
  - **Issue:** Dozens of view tests duplicate identical `vi.mock('primevue/splitter', ...)` / `vi.mock('vue-router', ...)` blocks.
  - **Fix:** Extract reusable stub helpers into `src/testUtils/` so view tests focus on behavior instead of mock boilerplate.

- [ ] **7.10** **Clean up directory drift**
  - **Directory inconsistencies:**
    - `clientV2/src/Home/Home.vue` (app shell) sits at root alongside `clientV2/src/features/Home/` — rename/move to `src/layouts/AppShell.vue` or `src/components/layout/`.
    - `clientV2/src/features/AssetReview/test/checklistUtils.test.js` sits in `test/` while the other 11 tests sit in `tests/`.
    - `clientV2/src/shared/lib.js` sits alongside `clientV2/src/shared/lib/`.
    - `clientV2/src/shared/tests/` coexists with colocated `*.test.js` files inside `src/shared/lib/` and `src/shared/composables/`.
    - Leftover `// to be edited` comments and commented-out code in `clientV2/src/shared/api/apiClient.js` (lines 151, 175, 238–245).

- [ ] **7.11** **No static type checking at ~102k LOC**
  - **File:** `clientV2/eslint.config.js` (`typescript: false`)
  - **Issue:** Pure JS across 726 files with no `tsc --noEmit` / `checkJs` verification.
  - **Fix:** Incrementally adopt TypeScript (or strict JSDoc + `tsc --noEmit --allowJs --checkJs`) starting with `src/shared/api/`, `src/shared/composables/`, `src/shared/lib/`, and `src/router/`.

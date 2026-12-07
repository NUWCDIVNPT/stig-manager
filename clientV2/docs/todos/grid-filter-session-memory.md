# Grid search and filters remembered for the session (#2350)

## TL;DR

**Feature.** A grid's search text, Filter rules and "search hidden columns" switch come back
when the user returns to it in the same session: back from a review by the crumb or Back, a
tab or panel left and reopened, a Recent view, another collection and back. Each collection keeps
its own. Collection Review keeps one filter per STIG in a collection, Asset Review one per asset. A reload or a new browser tab starts clean, and nothing goes in the URL.
Opening Asset Review from a Findings link clears its filter, so the linked rule shows. Only a collection's main grids and the Collections page remember (section 4); every other
grid is unchanged.

**Code.**

- `useGridSearch` takes a `stateKey` option. With a key, the grid's term, rules and switch live
  in that key's entry of a module-level reactive `Map`. Without one, nothing changes.
- Each grid in scope passes a key naming its view, collection and grid, e.g.
  `collection-stigs:12:stigs`. `MetricsSummaryGrid`, `LabelsTable` and the three review grids
  take it as a `stateKey` prop from their page; the rest build it from props they already have.
- `forgetGridSearch(key)` drops one grid. The Findings link and row double-click use it, with
  the key from `AssetReview/lib/assetReviewSearchKey.js`.
- `forgetGridSearches()` resets everything; `setupTests.js` runs it after every test.
- Asset Review's auto-select picks the first rule the filter shows. Other pages still pick the
  first row, filtered or not.
- `GridSearch` applies a term still being typed on unmount, so leaving the page keeps it, and
  drops it when the key changes, so it is never saved under another grid.
- No router, URL or API changes. Modals, wizards and import steps don't opt in.

**Status.** Built on branch `new-client-grid-filter-memory`, on top of `main` at `8da04792`
(#2353 and #2357 merged). Uncommitted. All 2,303 tests pass. What's left: section 5.

## 1. Goal

A grid's search term and Filter button rules come back when the grid is shown again in the
same session: after opening a review and returning by the crumb or Back, after leaving a page
and coming back, after reopening a Recent view.

Not covered, by decision: a reload, a new browser tab, a shared link or bookmark. These start
unfiltered.

Out of scope: any `api/` change, header filters on columns (#2349), grids in modals and
wizards.

## 2. Before this change

Confirmed in the browser on 2026-11-23 (collection 9 → 12, dev data).

| Case | Before | Why |
| --- | --- | --- |
| Switch collection tab and come back | **Kept** (the issue text says lost) | Visited tabs stay mounted and are hidden with `v-show` (`CollectionView.vue` `visitedTabs`, PrimeVue `Tabs` not `lazy`) |
| Open Asset/Collection Review, return by crumb or Back | Lost | `CollectionView` unmounts |
| Switch collection with the picker | Active tab's filter **leaked** into the new collection | Same route name, component reused, refs untouched |
| Open the Management tab and return | Management grids lost | `CollectionManage` is `v-if="isManagement"` |
| Switch Management panel (Assets ↔ STIGs) | Lost | Panels are swapped with `:key` |
| Leave the Collections page, STIG Library or an admin list and return | Lost | The page unmounts |
| Switch STIG or revision on a review page (crumb dropdown) | Kept | Same route name, component reused |

All of it came down to two refs in `useGridSearch.js` (`term`, `filters`) that lived and died
with the component.

## 3. Design

### 3.1 The idea

A module-level reactive `Map` in `useGridSearch.js`, the same approach as `lastViews.js` ("in
memory for the session"):

```js
const remembered = reactive(new Map()) // stateKey → { term, filters, searchHidden }
```

A grid opts in by passing a `stateKey`. With a key, the map entry *is* the grid's state: `term`,
`filters` and `searchHidden` read and write it directly, so there is nothing to copy back.
Without a key they use a local entry, as before.

Session memory was chosen over the URL. The URL would have needed a permanent rule format,
escaping, a length cap, every navigation helper carrying the keys, and two-way sync with the
other query writers. Shared links to a filtered grid are not a requirement. Section 9 says
what a later move to the URL would take.

### 3.2 The key

The caller builds it: a plain string naming the view, the collection and the grid.

```
collection-stigs:12:stigs
collection-findings:12:reviews
asset-review:12:345:checklist
```

- The collection id is part of the key, so each collection has its own filters, which fixed
  the leak in section 2.
- No router inside `useGridSearch`: the key comes from props the callers already have. The
  composable stays testable without a router.
- The key is reactive (a getter). When it changes while the grid is mounted (a collection
  switch reuses the tab component), the grid loads the new key's state and the old key keeps
  what it had. A `null` key remembers nothing.

### 3.3 Code

**`src/shared/composables/useGridSearch.js`**

- Option `stateKey` (string or getter, default `null`).
- `term`, `filters` and `searchHidden` are writable computeds over the current key's entry. Reads
  fall back to the defaults; the first write creates the entry. A key change points them at the
  other entry, and a write always lands under the key current at that moment.
- The "column went away" watch also runs at setup and on a key change, so a rule saved under one
  Findings grouping is dropped (and the drop kept) when restored under another.
- `forgetGridSearch(key)` drops one grid; `forgetGridSearches()` drops all (test reset).
- A cleared grid leaves an empty entry in the map; entries are tiny.
- Replaced a copy-in/copy-out version (two `flush: 'sync'` watchers, a restoring flag, clone and
  delete-when-empty) on 2026-11-30.

**`AssetChecklistGrid`** no longer clears the search when the route's asset, STIG or revision
changes. The key decides: same asset keeps it, another asset has its own.

**Grids that take the key as a prop:** `MetricsSummaryGrid` (used 2–3 times per tab, so the tab
names each grid), `LabelsTable` (no `collectionId`; `ManageLabels` passes it),
`AssetChecklistGrid`, `CollectionChecklistGrid`, `RuleTable` (their page knows the collection and STIG).

**Findings → Asset Review:** `IndividualFindingsGrid` calls `forgetGridSearch` when its shield
link or row double-click opens the review. The key comes from
`AssetReview/lib/assetReviewSearchKey.js` (`asset-review:<collectionId>:<assetId>:checklist`),
which `AssetReview.vue` also uses, so clearing it clears that asset's filter for all its STIGs. The
shield forgets only when RouterLink's `navigate()` cancelled the click, i.e. it navigates in this
tab; a Ctrl-click to a new tab keeps this tab's filter.

**Auto-select:** when a checklist loads (another asset, STIG or revision, or a refresh),
`AssetChecklistGrid` keeps the selected rule only if its search and filters show it, else picks the
first rule they show; if they hide every rule, any rule counts. So a search carried over from
the asset's other STIGs can't hide the selection. Saves don't reload the checklist, so they never move it.
Other pages pick the first row, filtered or not; the plumbing to ask their grids was built and
dropped (section 10, decision 8).

**`GridSearch` debounce:** on unmount it applies the term at once, so leaving the page keeps it.
`hiddenSearch` passes the `stateKey`; when it changes, `GridSearch` drops a term still being typed,
which would otherwise land under the new key. Blur does not apply it: on mousedown that re-filtered
the grid before the click, so a row clicked within 250 ms could select a different row
(2026-11-30).

**No change to:** the router, `lastViews.js`, `links.js`, `useQuerySelection.js`,
`useAppBreadcrumb.js`, or any URL.

### 3.4 Behaviour

| Event | Result |
| --- | --- |
| Type in the search box, apply or clear rules, flip the hidden-columns switch | Saved for that grid |
| Open a review, return by crumb or Back | The grid remounts with its filters |
| Switch tab and back | As before (tabs stay mounted) |
| Switch collection | The new collection shows its own filters, or none; the old one keeps its own |
| Reopen a Recent view in the same session | Filters restored |
| Open another revision on a review page | Filters kept (same key) |
| Collection Review: open another STIG | That STIG's own filters, or none |
| Asset Review: open another STIG for the asset | Filters kept (same key) |
| Asset Review: open another asset | That asset's own filters, or none |
| Open Asset Review from a Findings link | Unfiltered; that asset's Asset Review filter is cleared |
| Change Findings grouping | The search follows; rules on columns the new mode lacks are dropped, and the drop is saved |
| Hide a column | A rule on it keeps applying |
| Reload, new browser tab, shared link | No filters |
| Delete a collection | Its entries stay in the map; ids are not reused, so they are never read again |

## 4. Scope

### Collection dashboard

| Tab | Grid | Component | Key |
| --- | --- | --- | --- |
| STIGs | STIGs | `MetricsSummaryGrid` | `collection-stigs:<id>:stigs` |
| STIGs | Checklists | `MetricsSummaryGrid` | `collection-stigs:<id>:checklists` |
| Assets | Assets | `MetricsSummaryGrid` | `collection-assets:<id>:assets` |
| Assets | Checklists | `MetricsSummaryGrid` | `collection-assets:<id>:checklists` |
| Labels | Labels | `MetricsSummaryGrid` | `collection-labels:<id>:labels` |
| Labels | Assets | `MetricsSummaryGrid` | `collection-labels:<id>:assets` |
| Labels | Checklists | `MetricsSummaryGrid` | `collection-labels:<id>:checklists` |
| Findings | Findings | `AggregatedFindingsGrid` | `collection-findings:<id>:findings` |
| Findings | Reviews | `IndividualFindingsGrid` | `collection-findings:<id>:reviews` |

### Collection Management

| Panel | Component | Key |
| --- | --- | --- |
| Assets | `ManageAssetsTable` | `collection-manage:<id>:assets` |
| STIGs | `ManageStigsTable` | `collection-manage:<id>:stigs` |
| Labels | `LabelsTable` | `collection-manage:<id>:labels` |

### Collections page

| Tab | Grids | Component | Keys |
| --- | --- | --- | --- |
| Collections | Collections, STIGs, Assets | `MetricsSummaryGrid` | `collections:collections`, `:collection-stigs`, `:collection-checklists` |
| STIGs | STIGs, Collections, Assets | `MetricsSummaryGrid` | `collections:stigs`, `:stig-collections`, `:stig-checklists` |

### Review pages

| Page | Grid | Component | Key |
| --- | --- | --- | --- |
| Asset Review | Checklist | `AssetChecklistGrid` | `asset-review:<id>:<assetId>:checklist` |
| Collection Review | Checklist | `CollectionChecklistGrid` | `collection-review:<id>:<benchmarkId>:checklist` |
| Collection Review | Reviews | `RuleTable` | `collection-review:<id>:<benchmarkId>:reviews` |

Collection Review keeps one filter per STIG in a collection. Asset Review keeps one per asset, so
it follows the user across that asset's STIGs and another asset has its own. Nothing links to
Collection Review with `?ruleId`, so only Asset Review needs the Findings-link reset.

### Not opting in

- Kept out for simplicity (section 10, decision 6): STIG Library, App Management lists,
  Collection Management Users & Grants.
- Modals and wizards: Import wizard steps, `ImportAssetsCsvButton`, `AssetStigPreviewStep`,
  `ImportStigModal`, `EffectiveAclModal`, `GrantAclModal`, `EffectiveGrants`, `GrantsPanel`.
  A dialog that reopens with an old filter is a surprise.
- `ReviewAgingRulesTable`: a short configuration list.
- `ReportTableBase` (App Info): it clears the search whenever a report loads.
- `TransactionGrid` (Log Stream): live data.
- `ReviewHistoryTab`, `ReviewOtherAssetsTab`: sub-panels that follow the selected rule.

## 5. What's left

1. **Browser checks not done** (section 7 rows marked "not yet"): Findings grouping change,
   Checklists filter across a STIG change, Recent views, clearing then returning, the Findings
   Reviews grid's own memory, the hidden-columns switch on review pages (row 17).
2. **Deleted label in a rule.** A picked value that is no longer in `valueOptions` (a label
   deleted or renamed after the rule was made) shows as a chip but is missing from the value
   list, so it can't be unticked. Fix in `gridFilter/RuleBuilderFilter.vue` and
   `gridFilter/QuickFilter.vue`: add missing picked values to that column's options. The gap
   existed before this change; remembering filters makes it easier to reach. Can be its own PR.
3. **Commit and PR** to `main`, one PR for everything above. Decide whether this file goes in it.
4. **#2350 issue text:** correct the tab-switch bullet and note the session-memory decision.

## 6. Tests

**`useGridSearch.test.js`**

- A second instance with the same key starts with the first one's term and rules.
- Different keys don't share state; no key, or a `null` key, remembers nothing.
- Changing the key switches to the other key's state at once, and a write right after lands
  under the new key; changing back restores the first.
- The hidden-columns switch is remembered, with or without a search.
- `forgetGridSearch` drops one key and keeps the others.
- A cleared grid starts empty next time.
- A restored rule whose column is gone is dropped, and a rule dropped because its column went
  away is dropped from the saved state too.

**Auto-select:** `AssetChecklistGrid.test.js`: the first rule the remembered search shows is
selected; a selected rule the search hides is replaced on load, unless the search hides every rule.

**`IndividualFindingsGrid.test.js`:** the Asset Review link drops that STIG's Asset Review search;
Ctrl-click (new tab) doesn't.

**`GridSearch.test.js`:** unmount applies a term still being typed; a key change drops it; blur
doesn't apply it.

**`setupTests.js`:** clears the memory after every test, so component tests that mount
remembering grids don't leak a search into the next test.

## 7. Manual check

| # | Do | Expect | Checked |
| --- | --- | --- | --- |
| 1 | STIGs tab: search, add a Checklists rule, open a review, click the collection crumb | Same tab, same filters | Yes |
| 2 | Same, with browser Back | Same | Yes |
| 3 | Filter the Assets tab too, switch STIGs ↔ Assets | Each tab shows its own filter | Yes |
| 4 | Filter the Checklists grid, select another STIG | Checklists filter stays | Not yet |
| 5 | Switch collection with the picker | No filter in the new collection | Yes |
| 6 | Switch back to the first collection | Its filters are back | Yes |
| 7 | Go Home, reopen the collection from Recent | Filters restored | Not yet |
| 8 | Findings: rule on Rule, group by CCI, leave and return | Rule gone and stays gone | Not yet |
| 9 | Clear the filter, leave and return | Still clear | Not yet |
| 10 | Reload | No filters | Yes |
| 11 | URL after filtering | Unchanged | Yes |
| 12 | Management Assets, STIGs, Labels panels; Collections page | Kept after leaving and returning | Yes |
| 13 | Asset Review: filter, open another STIG for the same asset; then another asset | Follows; that asset's own | Not yet |
| 14 | Collection Review: filter both grids, open another STIG, come back | Clean; restored | Yes |
| 15 | Findings shield link and row double-click to a filtered review | Opens unfiltered | Yes |
| 16 | Then filter, leave, Back | Kept | Yes |
| 17 | Asset Review: turn the hidden-columns switch off, leave, Back; another STIG for the asset | Off; still off | Not yet |
| 18 | Collection Review: type a term and switch STIG within 250 ms (click or URL), come back | New STIG clean; the term is dropped | Yes |
| 18a | STIGs tab: type a term that re-filters and click a row within 250 ms | The clicked row is selected | Yes |
| 19 | Type a term and click the Collections crumb within 250 ms, then return | Term kept | Yes |

## 8. Risks

- **A forgotten filter hides rows.** A filter set an hour ago is still on when the user comes
  back. The Filter button count, the search text and the footer's "x of y" all show it, the
  same as for a tab left filtered before this change.
- **Selection and filter can disagree.** `?stig` / `?asset` / `?ruleId` come from the URL,
  filters from memory. A link with a selection the remembered filter hides (a tab's remembered
  query, Recent views) shows details for a row that isn't visible. The same state was reachable
  before by filtering after selecting. Asset Review moves the selection to a shown rule on load.
- **Auto-select ignores the filter** everywhere but Asset Review. With no selection in the URL,
  the page picks the first row even when a remembered filter hides it.
- **A key change within 250 ms of typing** (picking another STIG or collection) drops the term
  still being typed. Leaving the page keeps it.
- **Stale label values.** See section 5, item 2.

## 9. If filters ever move to the URL

- The `stateKey` on each grid stays; only what is behind it in `useGridSearch` changes.
- It would need a URL format for rules, a length limit, and navigation helpers that carry the
  keys. Best done after #2349 settles the rule model.

## 10. Decisions made

1. **Session memory, not the URL.** Shared links to a filtered grid are not needed.
2. **Reload** clears filters. No `sessionStorage`.
3. **Review pages:** Collection Review remembers one filter per STIG in a collection. Asset Review
   remembers one per asset, which follows the user across that asset's STIGs. Per review (like the
   old client's tabs) was used from 2026-11-25; per
   collection was tried and dropped because rule searches emptied other STIGs (2026-11-30).
4. **Findings links** always open Asset Review unfiltered. Chosen over clearing only when the
   filter hides the linked rule, which needed to tell a link from Back.
5. **The "search hidden columns" switch** is remembered with the search and rules
   (2026-11-30).
6. **Scope** is a collection's main grids and the Collections page (section 4). STIG Library,
   App Management lists and Users & Grants were built, then dropped for simplicity (2026-11-30).
7. **One key per Findings grid across groupings**, so the search follows the switch. Rules on
   columns the other grouping lacks are lost; per-mode keys were tried and reverted (2026-11-30).
8. **Auto-select follows the filter only in Asset Review**, where it is one line. Exposing the
   first visible row to the Collection STIGs/Assets tabs and Collection Review was built and
   dropped as an edge case not worth the plumbing (2026-11-30).

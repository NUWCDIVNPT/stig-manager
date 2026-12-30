# AssetReview Feature

The Asset Review page. The left pane is an asset's checklist grid, where clicking a row opens a popover to edit its review. The right pane shows the selected rule's content.

The page has two routes, both rendered by `AssetReview.vue`:

| Route name | Path | Rows |
|---|---|---|
| `collection-asset-review` | `/collection/:collectionId/asset/:assetId/stig/:benchmarkId/revision/:revisionStr` | One STIG revision |
| `collection-asset-review-all` | `/collection/:collectionId/asset/:assetId/stigs` | Every STIG on the asset |

The router reuses the component between them and between assets, so anything that depends on the route has to watch its params.

---

## Directory Structure

```
src/features/AssetReview/
├── api/
│   └── assetReviewApi.js              # Checklist fetches and export; re-exports the shared calls the feature uses
├── components/
│   ├── AssetReview.vue                # Page: route, data, selection
│   ├── AssetChecklistGrid.vue         # Left pane: search, filters, popover, saving
│   ├── AssetChecklistGridHeader.vue   # Toolbar above the grid
│   ├── AssetChecklistGridTable.vue    # PrimeVue DataTable and footer
│   ├── BulkStatusConfirmModal.vue     # Confirms Submit All / Accept All
│   ├── StigJumpMenu.vue               # All STIGs title and its list of STIGs to jump to
│   └── ReviewStatusTextTab.vue        # Unused; the live one is in components/common/ReviewResources/
├── composables/
│   ├── useChecklistData.js            # Loads the checklist and merges saved reviews into it
│   ├── useRuleDetail.js               # Loads the selected rule's content
│   └── useBulkReviewStatus.js         # Submit All / Accept All plans and batch write
├── lib/
│   ├── assetReviewSearchKey.js        # Key the grid's search, filters and sort are remembered under
│   ├── bulkReviewStatus.js            # Which rows a bulk action takes and why it skips the rest
│   ├── checklistRowKey.js             # A row's identity: benchmarkId:ruleId
│   └── headerPopoverPt.js             # Style of the grid header's popovers
├── test/                              # Tests for shared/lib/checklistUtils.js
└── tests/                             # Tests for this feature
```

Shared with Collection Review, so kept outside the feature:

- `components/common/ReviewEditPopover.vue` and its tabs in `components/common/ReviewResources/`
- `components/common/RuleInfo.vue`
- `shared/composables/useReviewEditForm.js`
- `shared/lib/reviewButtonStates.js`, `shared/lib/reviewFormUtils.js`, `shared/lib/checklistUtils.js`

---

## Who Owns What

State passes down as props and comes back up as events.

```
AssetReview.vue
├── AssetChecklistGrid.vue
│   ├── AssetChecklistGridHeader.vue
│   ├── AssetChecklistGridTable.vue
│   ├── ReviewEditPopover.vue
│   │   └── ReviewResources.vue
│   └── BulkStatusConfirmModal.vue
└── RuleInfo.vue
```

**`AssetReview.vue`** owns:

- the asset and Collection. A 400, 403 or 404 on either goes to the not-found page.
- field settings and `canAccept`, from the Collection's settings and the user's role
- the checklist rows (`useChecklistData`). A failed load leaves a message and Retry in place of the grid. It also opens the global error modal, except on a 400, 403 or 404 (e.g. a STIG no longer assigned to the asset).
- the selected row, kept in the URL
- the selected rule's content (`useRuleDetail`)

**`AssetChecklistGrid.vue`** owns:

- search, filters, column visibility and density
- the row being edited, and saving its review (`useReviewRowEditor`, shared with Collection Review)
- bulk actions (`useBulkReviewStatus`)

It emits:

| Event | When | The page |
|---|---|---|
| `review-saved` | A save succeeded | Merges the review into its rows |
| `review-loaded` | A reviewed row was opened for the first time and its full review fetched | Merges the review into its rows |
| `refresh` | Refresh was clicked, results were imported, or a bulk action finished | Reloads the checklist |

---

## Rows and Selection

A rule can be in more than one of an asset's STIGs, so a rule ID does not identify a row. Use `checklistRowKey(row)`, which is `benchmarkId:ruleId`. `useChecklistData` adds the route's `benchmarkId` to single-STIG rows so that both routes key the same way.

The selection is in the query string, so reload, Back and links restore it: `?ruleId`, plus `?stig` on the all-STIGs route. If the selected row is missing or hidden by the filters, the grid selects the first row shown.

---

## All STIGs

With no `benchmarkId` in the route, `useChecklistData` calls `getChecklistByAsset` instead of `getChecklistByAssetStig`. It returns one checklist per STIG, at the Collection's default revision. `fetchAssetChecklists` flattens them into rows, and every row carries its own `benchmarkId`, `revisionStr` and `access`.

Differences from a single STIG:

- **Title:** "All 7 assigned STIGs", counting every STIG loaded, whatever the search and filters. With one STIG, or while loading, it is "All assigned STIGs".
- **Jump menu:** the title opens a list of the STIGs left after search and filters. Picking one selects its first rule and scrolls to it, sorting by STIG if the grid isn't. Unsaved edits block it, with the usual warning. The list marks the STIG in view as it opens, and closes on any click or scroll outside it.
- **STIG column:** comes first, shows the revision, and can be filtered by STIG. The grid's CSV has the revision in its own column.
- **Line between STIGs:** while sorted by STIG, the last row of each STIG has a stronger line under it. The line takes its extra pixel from the row's padding, because the virtual scroller needs every row the same height.
- **Columns:** column choices are saved apart from the single-STIG ones.
- **Access is per row:** the popover gets the edited row's `access`. Read-only rows show an icon and are skipped by bulk actions, whose confirm box counts them. They are also dimmed, unless the whole asset is read only.
- **Header access badge:** describes the STIGs left after search and filters. When their access is mixed, it shows "Partly writable" with a list of them. With no rows to describe, there is no badge.
- **Shared reviews:** a review belongs to an asset and a check, not a STIG, so rows in different STIGs can share one, even under different rule IDs. The API lists them in the review's `ruleIds`. Saving updates all their rows, and each row keeps its own `ruleId`, `benchmarkId` and `access`.
- **Rule content:** loads from the selected row's STIG and revision.
- **Export:** CKL and CKLB put every STIG on the asset in one file, whatever the filters. The API has no multi-STIG XCCDF.
- **No import:** it needs one STIG and revision.
- **Recent views:** one entry per asset, with `section: 'all-stigs'` to keep it apart from the asset's single-STIG entries.

---

## Review Lifecycle

| Button | Available when | Request | New status |
|---|---|---|---|
| Save | `saved`, `rejected` or no review, with edits | `PUT` | `saved` |
| Submit | `saved`, `rejected` or no review, with edits, and complete | `PUT` | `submitted` |
| Submit | `saved`, no edits, and complete | `PATCH` | `submitted` |
| Unsubmit | `submitted` or `accepted` | `PATCH` | `saved` |
| Accept | `submitted`, and the user can accept | `PATCH` | `accepted` |

All of them need `rw` access. Reviews are rejected from Collection Review, not here. The rules are in `getReviewButtonStates`.

A save goes:

1. `ReviewEditPopover` emits `save` (the whole review) or `status-action` (status only).
2. `AssetChecklistGrid` sends the request, then emits `review-saved`.
3. `AssetReview` calls `upsertReview`, which updates the rows in place without a reload. It ignores a review of another asset, since a request can finish after the page has moved on.

After a `PUT` the popover stays open until the request finishes. If it fails, the popover shows the error and keeps the user's text.

Submit All and Accept All act on the rows left after search and filters. They send one status-only batch, with a rule in two STIGs sent and counted once (as writable if either row is), then reload the checklist.

---

## `reviewEditForm`

`ReviewEditPopover` provides the result of `useReviewEditForm()` as `'reviewEditForm'`. The History and Other Assets tabs inject it to copy another review into the form. The parts used most:

| Key | Purpose |
|---|---|
| `formResult`, `formDetail`, `formComment` | Field values |
| `statusLabel` | `'saved'`, `'submitted'`, `'accepted'`, `'rejected'` or `''` |
| `editable` | `true` with `rw` access, no save in flight, and a status of `''`, `saved` or `rejected` |
| `isDirty` | `true` if a field differs from the row |
| `buttonStates` | Text, enabled state, action and tooltip for each button |
| `applyReviewData(data)` | Fills the form from another review |
| `isAlreadyApplied(data)` | `true` if the form already matches another review |
| `getApplyTooltip(data)` | Tooltip for that review's Apply button |

---

## Popover Anchoring

`ReviewEditPopover` is its own floating panel, not a PrimeVue `Popover`, so it can check for unsaved edits before it closes. On a row click, `useReviewRowEditor` calls `openForRow(event, isSameRow)`:

1. The panel records the clicked row's edges and the click's X position. It keeps numbers, not the element, because a virtual-scrolled table can replace the row.
2. It opens, moves to the new row, or asks to close if it's already open for that row.
3. `useRowPlacement` puts it above or below the row, allowing for the height it reaches with Review Resources open, so opening that panel never moves it to the other side.

One `mode` tracks its state: `closed`, `editing`, `warning` (asked to Save or Undo first) or `saving`. A press outside, Escape, a window resize and a click on the same row all go through `requestClose()`, which warns instead of closing if there are unsaved edits. `hide()` closes without asking, so check `blockIfUnsaved()` first.

---

## Unsaved Changes

`AssetChecklistGrid` exposes `blockIfUnsaved()` from `useReviewRowEditor`. It returns `true` while a save is in flight or the form has unsaved edits, and for unsaved edits it also shows the popover's warning. It guards:

- selecting or opening another row
- Refresh and bulk actions
- leaving the page or changing its path (`AssetReview.vue`'s route guards)

The grid also stops scrolling while there are unsaved edits or a save in flight.

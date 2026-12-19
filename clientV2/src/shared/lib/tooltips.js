// Centralized text for substantial, explanatory tooltips / help popovers, plus
// the shared v-tooltip option presets (TOOLTIP_OPTS, listTooltip).
//
// The TOOLTIPS strings are the longer, content-rich help text — multi-sentence
// explanations and HTML help blocks — that benefits from living in one place.
// They are NOT for short icon-button labels (those stay as inline `title`
// attributes on the element).
//
// A sentence-length description also belongs here when more than one place uses it.
// Rules: docs/reusable-components.md#tooltips. Group by domain, camelCase keys.

// Shared options for the PrimeVue tooltip directive / HelpIcon. `escape: false`
// lets the content render HTML; `autoHide: false` keeps it open while the pointer
// moves into it (needed for the longer, link/select-friendly tooltips).
export const TOOLTIP_OPTS = Object.freeze({
  escape: false,
  autoHide: false,
  hideDelay: 300,
  pt: { root: { style: { maxWidth: '40rem' } } },
})

// v-tooltip pt for a newline-joined list (e.g. STIG names): one item per line,
// never wrapped. Long lists scroll inside the tooltip instead of overflowing the
// viewport (PrimeVue has no overflow fallback once both .top and .bottom miss).
const LIST_TOOLTIP_PT = Object.freeze({
  root: { style: { maxWidth: 'none' } },
  text: { style: { whiteSpace: 'pre', maxHeight: '50vh', overflowY: 'auto' } },
})

// v-tooltip value for a list of strings, or null (directive no-ops) when empty.
// `autoHide: false` keeps the tooltip open while the pointer scrolls inside it.
export function listTooltip(items) {
  if (!items?.length) {
    return null
  }
  return { value: items.join('\n'), pt: LIST_TOOLTIP_PT, autoHide: false, hideDelay: 150 }
}

export const TOOLTIPS = Object.freeze({
  // Grant role explanations shown next to the role picker (HelpIcon / RolePopover).
  roles: Object.freeze({
    html: `<b>Roles</b><br>
- <b class="role-text-restricted">Restricted:</b> Can access specific STIGs on specific Assets only.<br>
- <b class="role-text-full">Full:</b> Can access any Asset/STIG in the Collection but cannot add/remove/modify Assets, STIGs, or Grants.<br>
- <b class="role-text-manage">Manage:</b> Can access any Asset/STIG in the Collection and can also add/remove/modify Assets, STIGs, and Grants except for User "Owner" grants. Optionally responsible for accepting and rejecting reviews from evaluators.<br>
- <b class="role-text-owner">Owner:</b> Everything in the "Manage" level. Can also delete the Collection and create new Owner Grants. Responsible for accepting and rejecting reviews from evaluators.<br>
<br>
* By default, Users with a Restricted grant to a Collection can't access any STIG on any Asset. They can be assigned specific STIGs on specific Assets using the "Edit Restricted Access..." button in the Grants panel toolbar.`,
  }),

  // Effective Grants tab in the App Management Users panel (HelpIcon on the
  // Grantee column header).
  effectiveGrants: Object.freeze({
    html: `
The <b>Grantee</b> column shows where each grant comes from:<br>
- <b>Direct:</b> granted to the User directly.<br>
- <b>Group name:</b> inherited from membership in that User Group.<br><br>
`,
  }),

  // Last Claims tab in the App Management Users panel.
  lastClaims: Object.freeze({
    html: `<b>Last Claims</b><br>
The claims presented by the authentication provider the last time this User authenticated to the API. Read-only diagnostic data.`,
  }),

  // Review action buttons (Save / Submit / Accept) — explains why a button is
  // disabled. Used by getReviewButtonStates() in reviewButtonStates.js.
  reviewButtons: Object.freeze({
    readOnly: 'Read-only access',
    notModified: 'Review has not been modified',
    alreadySubmitted: 'Review has already been submitted',
    alreadyAccepted: 'Review has already been accepted',
    notComplete: 'Review is not complete and cannot be submitted',
    mustSubmitBeforeAccept: 'Review must be submitted before it can be accepted',
  }),

  // "Apply review" action in review-resource tables.
  applyReview: Object.freeze({
    notWhileSubmitted: 'Cannot apply review while submitted or accepted',
    alreadyApplied: 'Review is already applied',
    apply: 'Apply this review',
  }),

  // Hover explanations for result abbreviations shown on ResultBadge.
  resultCodes: Object.freeze({
    open: 'Open/Fail',
    notApplicable: 'Not Applicable',
    notChecked: 'Not Checked',
    notAFinding: 'Not A Finding/Pass',
    informational: 'Informational',
    notReviewedNonCompliant: 'Not Reviewed or has a non-compliance result such as informational.',
  }),

  // CORA risk-rating explanation shown via a HelpIcon on the Collection Metrics
  // card (Cora.vue, tip-class "sm-cora-tip"; styles live in style.css).
  cora: Object.freeze({
    html: `<b>Cyber Operational Readiness Assessment (CORA)</b> evaluates the effectiveness of security controls and operational processes.<br><br><b>Risk Rating</b> is calculated from a <b>Weighted Average</b> that reflects the number and severity of <i>open</i> or <i>unassessed</i> rules.<br>Reviews with <i>Open</i>, <i>Not a Finding</i>, or <i>Not Applicable</i> results are considered <i>assessed</i>.<br>Reviews with other results (such as <i>Not Reviewed</i> or <i>Informational</i>) are treated as <i>unassessed</i>.<br><br>Each severity category (CAT I, II, III) is weighted differently when calculating the overall score:<br><b>Weighted Average</b> formula:<br><code class="formula">(p₁·w₁ + p₂·w₂ + p₃·w₃) / (w₁ + w₂ + w₃)</code><br>where:<br>- <code>pₙ</code> = % of open + unassessed rules in that category<br>- <code>wₙ</code> = weight <b>(CAT I = 10, CAT II = 4, CAT III = 1)</b><br><br>The <b>Risk Rating</b> is primarily determined by the <b>Weighted Average</b>, except for the special "Low" risk condition:<ul class="risk-list"><li><span class="tooltip-label sm-cora-risk-very-high"><b>Very High</b></span><b> ≥ 20%</b></li><li><span class="tooltip-label sm-cora-risk-high"><b>High</b></span><b> ≥ 10% and &lt; 20%</b></li><li><span class="tooltip-label sm-cora-risk-moderate"><b>Moderate</b></span><b> &gt; 0% and &lt; 10%</b></li><li><span class="tooltip-label sm-cora-risk-low"><b>Low</b></span><b> CAT I = 0; CAT II &amp; III each &lt; 5% <i>unweighted</i></b></li><li><span class="tooltip-label sm-cora-risk-very-low"><b>Very Low</b></span><b> 0% total</b></li></ul>`,
  }),

  // Review field help icons (review edit popover, batch edit modal). `result`
  // is static HTML; `detail`/`comment` supply the static field copy consumed by
  // getReviewFieldTooltipHtml() below, which folds in the Collection field
  // settings.
  reviewFields: Object.freeze({
    result: '<b>Result</b><br>The result of an evaluation of a STIG ruleId.<br><br><b>Export Mappings</b><br><b>CKL:</b> &lt;CHECKLIST&gt;&lt;STIGS&gt;&lt;iSTIG&gt;&lt;VULN&gt;&lt;STATUS&gt;<br><b>XCCDF:</b> &lt;TestResult&gt;&lt;rule-result&gt;&lt;result&gt;',
    detail: Object.freeze({
      title: 'Detail',
      desc: 'A description of how the evaluator or evaluation tool determined the result.',
      ckl: '&lt;CHECKLIST&gt;&lt;STIGS&gt;&lt;iSTIG&gt;&lt;VULN&gt;&lt;FINDING_DETAILS&gt;',
      xccdf: '&lt;TestResult&gt;&lt;rule-result&gt;&lt;check&gt;&lt;check-content&gt;&lt;sm:detail&gt;',
    }),
    comment: Object.freeze({
      title: 'Comment',
      desc: 'Additional comment by the evaluator or evaluation tool.',
      ckl: '&lt;CHECKLIST&gt;&lt;STIGS&gt;&lt;iSTIG&gt;&lt;VULN&gt;&lt;COMMENTS&gt;',
      xccdf: '&lt;TestResult&gt;&lt;rule-result&gt;&lt;check&gt;&lt;check-content&gt;&lt;sm:comment&gt;',
    }),
  }),

  // Used in import options panels to explain what each imported review status option means.
  importOptions: Object.freeze({
    reviewStatus: 'Choose the "Goal" status for imported reviews.<br><br><b>Keep Existing:</b> Keep existing status, if possible. New reviews are set to "Saved" status. The resulting Status will also take into consideration the "Reset to Saved" configuration that is set in the Review Status section of Collection Settings.<br><br><b>Saved:</b> Set Reviews to "Saved" status.<br><br><b>Submitted:</b> Set Review to "Submitted" status. If review does not meet Submit requirements, Review will be set to Saved.<br><br><b>Accepted:</b> If importing user has the proper grant, set Review to "Accepted". If they cannot Accept, Reviews will be set to "Submitted." If review does not meet Submit requirements, Review will be set to "Saved."<br><br>Note: Informational and Not Reviewed reviews will always be set to "Saved" status.',
    unreviewed: 'Should Reviews without a compliance result (NF, NA, O) be imported?<br><br><b>Never:</b> Ignore these Reviews. Existing Reviews will not change.<br><br><b>Having Comments:</b> Import these Reviews only if Detail or Comment is also provided. This is usually only seen in CKL sources.<br><br><b>Always:</b> Always import these Reviews.',
    unreviewedCommented: 'The result to be imported for Reviews without a compliance result (NR, NA, O) but having Detail or Comment. This is usually only seen in CKL sources.<br><br><b>Informational:</b> Set result to "Informational" to distinguish it from those Reviews without commentary.<br><br><b>Not Reviewed:</b> Leave the result as "Not_Reviewed"',
    emptyText: 'How to handle Reviews with empty commentary text:<br><br><b>Ignored:</b> Retain any existing text already stored.<br><br><b>Replaced:</b> Create a static message. This message will become the text for the purposes of meeting submission requirements.<br><br><b>Imported:</b> This will have the effect of clearing any existing text.',
    updateAssetProps: 'Should Asset properties be updated from the import source when the Asset already exists in the Collection?<br><br>When <b>checked</b>, the import will update Asset information (IP, MAC, FQDN, noncomputing, and metadata including role and tech area) from the import source, if present.<br><br>When <b>unchecked</b>, existing Asset properties will be preserved.',
  }),

  // Rule properties whose changes are detected between STIG revisions.
  rulePropertyDiffs: `<b>Changes to these rule properties are detected</b><br>- ruleId<br>- title<br>- groupId<br>- groupTitle<br>- severity<br>- weight<br>- mitigations<br>- documentable<br>- falseNegatives<br>- falsePositives<br>- responsibility<br>- vulnDiscussion<br>- thirdPartyTools<br>- potentialImpacts<br>- mitigationControl<br>- severityOverrideGuidance<br>- check<br>- fix<br>- cci<br>`,

  // Collection setting: which STIG revision the Collection defaults to.
  defaultRevision: `<b>Set the default STIG revision to use for this Collection.</b><br><br>All calculated Metrics and Workspaces for this Collection will default to the "pinned" STIG Revision specified here.<br><br>- <b>Most Recent Revision:</b> The Collection Metrics and Workspaces will default to the latest STIG in the system as they are updated.<br><br>- <b>Revision String (Date):</b> Pin the default to the specified Revision<br><br>`,

  // Collection clone dialog options.
  cloneOptions: Object.freeze({
    grants: `<b>Clone the source Collection's users and their grants.</b><br><br>Whether this option is selected or not, the creator of the cloned Collection (ie. you) will be given an Owner grant in the clone.`,
    stigs: `<b>Assignments and Reviews:</b> Assets will be cloned with their current STIG assignments and ALL stored Reviews. This will include Reviews that are no longer associated with a current STIG assignment or are associated with a non-default Revision of a STIG.<br><br><b>Assignments but not Reviews:</b> Assets will be cloned with their current STIG assignments but NO stored Reviews will be cloned. All Metrics will be set to zero.`,
    revisions: `<b>Match the source's pinned Revisions:</b> STIGs in the source Collection that are pinned to a specific Revision will be pinned to that Revision in the clone. STIGs that track the latest Revision (unpinned) in the source will be unpinned in the clone.<br><br><b>Pin the source's default revisions:</b> All STIGs in the clone will be pinned to a specific Revision. STIGs that are pinned to a specific Revision in the source Collection will be pinned to that Revision in the clone. STIGs that track the latest Revision in the source will be pinned to the current latest Revision in the clone.`,
  }),

  // Export dialog options. `toCollection` contains a {maxItems} placeholder for
  // the caller to substitute at runtime.
  exportOptions: Object.freeze({
    toCollection: `Export results for selected Assets/STIGs to another Collection.<br><br>Assets or STIG Assignments that do not exist in the destination Collection will be created. Reviews for existing Assets will be updated in accordance with the destination Collection's import settings.<br><br>The user must have a "Manage" or "Owner" grant in the destination Collection.<br><br><b>Exporting results to another Collection is limited to a maximum of {maxItems} Assets at a time.</b>`,
    zipArchive: `Export a .zip archive of checklists for selected Assets/STIGs in the desired format.`,
  }),

  // "Import from Collection" behavior, shown in two different workspaces.
  importFromCollection: Object.freeze({
    panel: `Will not create new Assets or STIG assignments.<br><br>To create new Assets or STIG assignments, import from the Collection Management workspace.`,
    manager: `Will create new Assets and STIG assignments if they do not exist in this Collection.`,
  }),

  // App Management "Export/Import Data" page.
  appData: Object.freeze({
    experimental: `This feature is experimental and may change or be removed. It is only available when the API's <code>STIGMAN_EXPERIMENTAL_APPDATA</code> setting is enabled.`,
    export: `Exports data as a stream of newline-delimited JSON. This is an administrative migration/restore format, not a general-purpose interchange format, and is not a substitute for a database backup.`,
    import: `Replacing application data truncates and rewrites most database tables from the uploaded file. Migration-owned, reference, configuration, and service-job tables are not affected. The file is analyzed locally in your browser before anything is uploaded.`,
  }),

  // Collection Review breadcrumb STIG picker and empty checklist, when the label filter excludes the STIG.
  collectionReview: Object.freeze({
    stigNotInLabelFilter: `No Assets matching the label filter have this STIG. Change the filter or choose another STIG.`,
    archiveCkl: `Download an archive with results in DISA STIG Viewer format for each asset in the collection`,
    archiveCklb: `Download an archive with results in DISA STIG Viewer v3 format for each asset in the collection`,
    archiveXccdf: `Download an archive with results in XCCDF format for each asset in the collection`,
  }),

  // Asset Review "Export to file" menu.
  assetReview: Object.freeze({
    downloadCkl: `Download this checklist in DISA STIG Viewer V2 format`,
    downloadCklb: `Download this checklist in DISA STIG Viewer V3 format`,
    downloadXccdf: `Download this checklist in XCCDF format`,
    downloadAllCkl: `Download all of this Asset's STIGs in one DISA STIG Viewer V2 file`,
    downloadAllCklb: `Download all of this Asset's STIGs in one DISA STIG Viewer V3 file`,
    // All STIGs title and its menu
    jumpToStig: `Jump to a STIG's first rule in the grid. The grid sorts by STIG if it isn't already.`,
    // All STIGs: a row from a STIG the user may only read, and the header when STIGs differ
    stigReadOnly: `Read only: you can view, but not change, reviews for this STIG`,
    partlyWritable: `You can change reviews for some of these STIGs. Click to see which.`,
  }),

  // Pin glyph beside a Revision that is the Collection default (grids, review headers, breadcrumb).
  pinnedRevision: `Pinned as the Collection default Revision`,

  // Breadcrumb STIG/revision pickers, when the current value isn't among the options.
  breadcrumb: Object.freeze({
    stigNotInCollection: `This STIG is not assigned to any Asset in this Collection. Choose another STIG.`,
    stigNotOnAsset: `This STIG is not assigned to this Asset. Choose another STIG.`,
    revisionNotFound: `This revision is not available for this STIG. Choose another revision.`,
  }),

  // Timeline chart legends: the figure beside each chip.
  timelineLegend: Object.freeze({
    latest: `Value at the latest point shown`,
  }),

  // App Management "Log Stream" page.
  logStream: Object.freeze({
    experimental: `This feature is experimental and may change or be removed. It is only available when the API's <code>STIGMAN_EXPERIMENTAL_LOGSTREAM</code> setting is enabled. It live-tails the server's structured log over a WebSocket and requires admin privileges.`,
  }),
})

/**
 * Help-icon HTML for the Detail or Comment review field: static field copy
 * from TOOLTIPS.reviewFields plus the Collection's field settings.
 * @param {'detail'|'comment'} field
 * @param {{enabled?: string, required?: string}} [fieldSetting]
 */
export function getReviewFieldTooltipHtml(field, fieldSetting) {
  const { title, desc, ckl, xccdf } = TOOLTIPS.reviewFields[field]
  const enabledText = fieldSetting?.enabled === 'findings' ? 'for findings only.' : 'for any result.'
  let requiredText = 'optional.'
  if (fieldSetting?.required === 'always') {
    requiredText = 'required to submit a review.'
  }
  else if (fieldSetting?.required === 'findings') {
    requiredText = 'required to submit a finding.'
  }
  return `<b>${title}</b><br>${desc}<br><br><b>Collection Settings</b><br>This field is enabled ${enabledText}<br>Content in this field is ${requiredText}<br><br><b>Export Mappings</b><br><b>CKL:</b> ${ckl}<br><b>XCCDF:</b> ${xccdf}`
}

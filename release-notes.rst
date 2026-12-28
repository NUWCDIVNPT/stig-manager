1.6.27
-------

Changes:

  - (Security) The API now refuses a request unless its path starts with exactly ``/api`` and has only one possible reading. It also does not run an operation if the request was not validated. This fixes a vulnerability that let specially formed requests to ``/API/...`` skip the checks of the access token, scopes, parameters and body. See Note 1 and Note 2.
  - (Security) Updated the ``ws`` library to 8.23.4. This fixes two vulnerabilities in the library that let anyone with network access to the API, without an account, stop it from responding or use up its memory. See https://github.com/websockets/ws/security/advisories/GHSA-25qv-j4h4-x525 and https://github.com/websockets/ws/security/advisories/GHSA-rx28-c24h-x234.
  - (Security) The API now limits what a log stream client can send before it presents a valid token: the size of a message and the number of pieces it arrives in, the number of messages, and the number of connections. This fixes a vulnerability that let anyone with network access to the API, without an account, use up its memory and stop it. See Note 3.
  - (Security) The API now makes one request for the OIDC provider's signing keys at a time, and recovers if the answer is cut off. This fixes a vulnerability that could make the API stop responding.
  - (Security) The legacy web app now shows lists in an imported checklist or Application Info file as text. This fixes two vulnerabilities that let a crafted file run script in the browser of the user who opens it. See Note 5.
  - (Security) The API now recognizes only the ``Content-Type`` values that it uses. This fixes a vulnerability that let anyone with network access to the API, without an account, keep it from answering other users. See Note 6.
  - (Security) The API now refuses a request if the name of a query parameter contains ``[``. This fixes a vulnerability that let anyone with network access to the API, without an account, keep it from answering other users. See Note 2 and Note 6.
  - (API) Setting ``STIGMAN_EXPERIMENTAL_LOGSTREAM`` to ``false`` now turns off the log stream in the API. Before, it only removed the log stream from the web apps.
  - (Setup) We recommend setting ``STIGMAN_JWT_AUD_VALUE`` in every deployment. The default has not changed. See Note 4.
  - (UI) In the legacy web app, typing a character such as ``(`` or ``[`` in a column filter no longer causes an error, unless the filter is set to match whole words.
  - (Tests) Added tests for the API security fixes.

Note 1: SECURITY ADVISORY: In STIG Manager 1.6.26 and earlier, anyone with network access to the API can make some requests without an account. In every affected release, these requests can list Users. In every release that has Service Jobs (1.5.14 and later), they can also run and delete the jobs and remove their schedules. In 1.6.24 and earlier, they can also create Users and give a User access to any Collection. All deployments should update to this release, including those that updated to 1.6.26. The advisory describes the impact, a workaround, and how to check for signs of exploitation. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-mh5c-hcm8-65cx.

Note 2: This release does not include a database migration, and normal use of the web apps does not change. Other API clients may need a change:

  - A client that uses another spelling of ``/api``, such as ``/API/users``, now receives a 404 response and must use ``/api``. The same applies to ``STIGMAN_CLIENT_API_BASE``, if it is set.
  - A client that sends a query parameter with ``[`` in its name now receives a 400 response. Some HTTP libraries write a list this way, as in ``projection[]=owners``. The client must send ``projection=owners``, and repeat the parameter for more than one value.

Note 3: SECURITY ADVISORY: In STIG Manager 1.5.15 through 1.6.26, anyone with network access to the API can stop it by sending large messages, or many small ones, to the log stream. Setting ``STIGMAN_EXPERIMENTAL_LOGSTREAM`` to ``false`` does not prevent this in those releases. The advisory describes the impact and a workaround. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-cx6j-mpj4-jpf5.

Note 4: With ``STIGMAN_JWT_AUD_VALUE`` set, the API accepts only access tokens whose ``aud`` claim includes that value. Before setting it, check the ``aud`` claim in current access tokens, for users and for any service accounts, and choose a value that identifies STIG Manager. If there is none, configure the OIDC provider to add one first. If the value is not in the tokens, all requests that need a token are refused until the setting is corrected and the API is restarted.

Note 5: SECURITY ADVISORIES: In STIG Manager 1.6.26 and earlier, a crafted CKL or CKLB file can run script in the browser of the user who imports it in the legacy web app. In 1.4.16 through 1.6.26, a crafted Application Info file can do the same to an Application Manager who loads it. The script can do anything that the user can. The advisories describe the impact and what to do until you update. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-2qph-m4jf-965g and https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-g4vg-gr6p-6jv8.

Note 6: SECURITY ADVISORIES: In STIG Manager 1.6.26 and earlier, anyone with network access to the API can keep it from answering other users with small requests. There are two ways to do this. One affects all of these releases, and the other affects 1.5.16 and later. The advisories describe the impact, the workarounds, and how to check for signs of exploitation. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-9v53-7gh3-2vr3 and https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-j696-jx29-mqv4.

1.6.26
-------

Changes:

  - (Security) The API now handles a request as elevated only if it was sent with ``elevate=true`` by a user with the ``admin`` privilege, and checks this after the request has been validated. This fixes a vulnerability that let any signed-in user make requests with the access of an Application Manager. See Note 1 and Note 2.
  - (API) The API definition now includes the 403 response of ``GET /op/appinfo`` and ``GET /op/details``.
  - (Tests) Added tests for the security fix.

Note 1: SECURITY ADVISORY: In STIG Manager 1.5.9 through 1.6.25, any signed-in user can make requests with the access of an Application Manager. With these requests, the user can give themselves access to any Collection, delete Collections and STIGs, and manage Users and User Groups. All deployments should update to this release. The advisory describes the impact, a workaround, and how to check for signs of exploitation. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-8c42-rr9q-686q.

Note 2: This release does not include a database migration, and it does not change how Application Managers or the web apps work.

1.6.25
-------

Changes:

  - (Security) The API now checks the access token before it reads the body of a request, and does not read the body of a request without a valid token. This fixes a vulnerability that let requests without a token use up the API's memory. See Note 1 and Note 3.
  - (Security) A refused request can no longer change or add to the usage statistics the API keeps for ``projection`` values. This fixes a vulnerability that let one request without a token stop all users from saving. See Note 1.
  - (Security) The Update Aged Reviews job now passes the Benchmark ID of a rule to the database separately from the SQL statement. This fixes an SQL injection vulnerability that could affect reviews in other collections. See Note 1 and Note 2.
  - (Security) The ``collectionGrants`` projection of a user group now requires an elevated request, as the ``collections`` projection does. See Note 1 and Note 3.
  - (API) The API now accepts an uploaded file only for a STIG import by an Application Manager, with one file and no text fields. See Note 3.
  - (API) The Update Aged Reviews job now skips an asset that has left the rule's collection when the job reaches its reviews.
  - (API) A long database error in one collection no longer ends a run of the Update Aged Reviews job before it reaches the remaining collections.
  - (API) An asset with a label named after a JavaScript object property, such as ``constructor``, can now be transferred to another collection.
  - (API) The ``projections`` counts in Application Info now include only successful requests, and count a single value once instead of once for each letter.
  - (Tests) Added tests for each security fix.

Note 1: SECURITY ADVISORY: STIG Manager 1.6.24 and earlier have four vulnerabilities that this release fixes. The first two do not require an account, only network access to the API. All deployments should update to this release. The advisories list the affected versions and describe the impact, the workarounds, and how to check for signs of exploitation:

  - Large requests without a token could use up the API's memory. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-wxqf-4m3q-vf6r.
  - One request without a token could stop all users from saving until the API was restarted. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-qq48-fp49-5q94.
  - A Review Aging rule could delete, change or read reviews in other collections. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-8qfv-94p5-vqfv.
  - Any signed-in user could list the collections granted to every user group. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-rqfv-hgrf-9vgj.

Note 2: This release includes a database migration that replaces three stored procedures. It does not change stored data, and STIGs do not need to be imported again.

Note 3: These changes may affect integrations. A client that requests the ``collectionGrants`` projection of a user group must add ``elevate=true`` and use the token of an Application Manager, or it will receive a 403 response. A request without an access token now receives a 401 response even if its body is invalid; some received a 400 before. A client that imports a STIG must send the file in the ``importFile`` field and no other fields.

1.6.24
-------

Changes:

  - (Security) The legacy web client now checks and encodes the key of a stored attachment before using it in a request. This fixes a vulnerability that could make a user delete an asset or a collection by removing a crafted attachment. See Note 1.
  - (UI) In the legacy web client, the Attachments Archive export now leaves out an attachment with unusable data instead of failing. See Note 2.
  - (UI) The legacy web client now encodes STIG and rule identifiers in all request URLs.
  - (UI) clientV2: API request paths are now encoded, and a request with an unknown parameter is rejected instead of being sent without it.

Note 1: SECURITY ADVISORY: STIG Manager 1.6.23 and earlier have a vulnerability that this release fixes. It requires a valid account with write access to a review, and another user who removes the crafted attachment. All deployments should update to this release. The advisory describes the impact, the workarounds, and how to check for signs of exploitation. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-rv6j-59w8-xv2j.

Note 2: File names in the archive now have reserved characters replaced, as in the client's other downloads. For example, ``a:b.png`` is written as ``a&colon;b.png``.

1.6.23
-------

Changes:

  - (Security) The legacy web client now displays names, review text, attachment details, and imported file content as plain text. This fixes a stored cross-site scripting vulnerability. See Note 1.
  - (Security) Usernames from the OIDC Provider must now match a STIG Manager username exactly, including upper and lower case. See Note 1 and Note 2.
  - (Security) ``POST /collections/{collectionId}/reviews`` now checks the user's access to every asset and rule a request targets. See Note 1.
  - (Security) The log stream now refuses a user whose status is Unavailable, and ends a stream the user already has open. See Note 1.
  - (API) Unexpected errors now return a generic message and a ``requestId`` that identifies the matching log entry.
  - (API) Collection responses now include ``metadata`` only for users with the Manage or Owner role. See Note 3.
  - (API) Creating labels and exporting to another collection now require the ``stig-manager:collection`` scope. See Note 3.
  - (API) The ``assets`` and ``stigs`` projections of a collection, the metadata of an asset, and the ``collectionIds`` of a STIG now include only what the user has access to.
  - (API) Requests for an asset outside the collection now consistently return a 403 response.
  - (API) The privileges claim of an access token must now be an array. See Note 3.
  - (API) A new user's first request to a collection now returns a 403 response instead of a 500.
  - (API) Batch review requests no longer create duplicate reviews when the requested STIGs share rules.
  - (API) Transferring an asset now removes the review aging rules that target it.
  - (API) Limited the number of unknown signing keys kept in memory, and fixed a failed key refresh cancelling the scheduled one.
  - (Docs) Pre-registered usernames must match the usernames in the OIDC Provider, including upper and lower case.
  - (Tests) Added tests for each security fix and API change.

Note 1: SECURITY ADVISORY: STIG Manager 1.6.22 and earlier have five vulnerabilities that this release fixes. All of them require a valid account. All deployments should update to this release. The advisories describe the impact, the workarounds, and how to check for signs of exploitation:

  - Stored cross-site scripting in the legacy web client. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-vcj8-676m-j7qg.
  - Batch review requests could write and reveal reviews in other collections. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-4rhc-p4q9-w4gx.
  - Batch review requests did not always enforce per-STIG access. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-84fp-vxq9-c5p4.
  - Look-alike usernames were treated as an existing user. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-8j66-f758-9w9v.
  - Users set to Unavailable could read the log stream. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-7p6m-228c-2ffr.

Note 2: BEFORE UPDATING: Usernames are now case-sensitive. A user whose STIG Manager username is not exactly the username in their access token will be treated as a new user with no grants. This is most likely for users who were pre-registered with a different case. GHSA-8j66-f758-9w9v has a query that finds these users and the steps to correct them. This release includes a database migration that changes the collation of the ``username`` column.

Note 3: These changes may affect integrations. Requests with ``elevate=true`` no longer return the ``settings``, ``metadata``, ``assets``, ``stigs``, or ``labels`` of a collection. The ``grants`` and ``users`` projections require the Manage or Owner role, or an elevated request. A client that creates labels or exports to a collection with a read-only scope will receive a 403 response. An OIDC Provider that sends privileges as a string must be configured to send an array.

1.6.22
-------

Changes:

  - (Security) Fixed a critical vulnerability that allowed unauthenticated remote code execution through the ``jsonpath`` parameter of ``GET /op/definition``. See Note 1.
  - (API) The ``jsonpath`` parameter of ``GET /op/definition`` now accepts only dotted property paths, such as ``$.info.version``. Other expressions return a 400 response.
  - (UI) clientV2: Added an All STIGs view to Asset Review, with a menu to jump to a STIG.
  - (API) Added the ``json-access`` format to ``GET /assets/{assetId}/checklists``, which returns a checklist for each STIG assigned to an asset.
  - (API) fix: Multi-STIG ``ckl`` and ``cklb`` checklists now use the collection default revision of each STIG.
  - (API) Reduced lock contention and deadlocks in API write operations.
  - (API) Requests stopped by database lock contention now return a 503 response with a ``Retry-After`` header.
  - (API) Improved the performance of collection findings, asset queries, and access rule evaluation.
  - (UI) clientV2: Minor fixes to grid search highlighting, the startup error message, and the STIG import dialog.
  - (Docs) Updated the ASD STIG self-assessment to V6R5, now provided as a ``.cklb`` file.
  - (Tests) Added tests for the ``jsonpath`` parameter and reduced the clientV2 test runtime.
  - (Dependencies) Removed ``jsonpath-plus`` and updated other dependencies.

Note 1: SECURITY ADVISORY: STIG Manager 1.6.21 and earlier allow an attacker who can reach the API to run arbitrary code in the API process without authenticating. The cause is a sandbox escape vulnerability in the ``jsonpath-plus`` library, CVE-2026-135499, which evaluated the parameter. This release removes that library. All deployments should update to this release immediately. The advisory describes a reverse proxy workaround for deployments that cannot update immediately, and how to check the API logs for signs of exploitation. See https://github.com/NUWCDIVNPT/stig-manager/security/advisories/GHSA-qgvc-58ph-375q.

Note 2: This release includes a database migration that rebuilds an index on the ``review`` table. The migration may take some time to complete on deployments with large numbers of reviews.

1.6.21
-------

Changes:

  - (UI) clientV2: Grids now remember their search, filters, and sort for the session, and active filters are easier to see.
  - (UI) clientV2: Added default sorts and more sortable columns.
  - (API) Masked additional secrets in log entries and the App Info report.
  - (API) Setting the assets of a label no longer blocks concurrent asset creation.
  - (API) Fixed updating a collection with an empty ``grants`` array failing.
  - (API) Minor fixes to STIG import cleanup, error handling, and request logging.
  - (API/UI) Added classification markings to metrics CSV exports, clientV2 asset CSV exports, and multi-STIG CKLB filenames. Checklist downloads that include a FOUO STIG are now marked ``CUI``.
  - (UI/Docs) Compressed screenshots to reduce release archive size.
  - (Tests) Added tests for export markings, log secret masking, and empty collection grants.
  - (Dependencies) Updated ``@nuwcdivnpt/stig-manager-client-modules`` to v1.6.10 and other dependencies.

1.6.20
-------

Changes:

  - (API) Reduced deadlocks when creating, updating, and deleting assets.
  - (API) Fixed a database connection leak when deadlock retries were exhausted.
  - (API) Added MySQL deadlock, transaction isolation, and server behavior settings to the App Info report.
  - (UI) clientV2: Added quick filters to the grid column menus and streamlined the filter rule builder.
  - (UI) clientV2: Added an option to search hidden columns in grids.
  - (UI) clientV2: The Collections page filter is now kept in the URL, and the collection breadcrumb restores the last view.
  - (UI) clientV2: Added resizable review fields in Review Editor and formatted review text in grid rows.
  - (UI) clientV2: Added double-click row actions to tables.
  - (UI) clientV2: Additional tooltips.
  - (Docs) Documented the required MySQL transaction isolation level.


1.6.19
-------

Changes:

  - (UI) Added a preview of the new STIG Manager web client, served alongside the legacy client at ``/client-v2/``. Both clients use the same API and data.
  - (UI) Added guided tours and a What's New panel to the new client.
  - (UI) The legacy client now shows a banner, a "Try the new UI" Navigation Tree node, and a What's New entry inviting users to the preview.
  - (UI) Both clients now share one OIDC worker.
  - (UI) Signing out now ends the session in every open STIG Manager tab.
  - (UI) Fixed the OIDC worker enforcing ``STIGMAN_CLIENT_STRICT_PKCE`` only on the first page load.
  - (API) Added ``STIGMAN_CLIENT_HISTORY_BASE``, which enables hashless URLs in the new client, and ``STIGMAN_CLIENT_NEXT_DIRECTORY``, the location of the new client files.
  - (API) ``STIGMAN_CLIENT_RESPONSE_MODE`` is now ignored. The clients always use the ``query`` response mode.
  - (API) Added the ``tours`` and ``lastWhatsNewV2`` properties to user web preferences.
  - (API/UI) Added new client tour usage to the App Info report.
  - (API) Fixed export-to-collection failures being reported as a success.
  - (Docs) Added a New Client section and moved the legacy client documentation to a Legacy Client section. Documented hashless URLs and the OIDC redirect URIs each client needs.
  - (Tests) Added the clientV2 unit tests to CI and a binary test that verifies both clients are served.
  - (Dependencies) Updated ``@nuwcdivnpt/stig-manager-client-modules`` to v1.6.9, ``fast-xml-parser`` to v5.12.0, and ``express`` to v4.22.3. Various security and maintenance updates.

Note 1: The new client is a preview released for user feedback, and the legacy client remains the default. Unless noted below, the new client provides every feature of the legacy client. Report problems and suggestions at https://github.com/NUWCDIVNPT/stig-manager/issues.

Note 2: RECOMMENDATION: Set ``STIGMAN_CLIENT_HISTORY_BASE`` to the URL path where STIG Manager is served (``/`` or a prefix such as ``/stigman/``) to enable hashless URLs in the new client. Unless this is set, the new client must use ``#`` fragment URLs, which email gateways, ticketing systems and link scanners often strip. The client works without the setting, but links shared through those systems open the landing page instead of the intended view. Reverse proxies that allow only specific paths must then permit everything under ``/client-v2/``; proxies that forward all paths require no change. See the Reverse Proxy documentation.

Note 3: OIDC client registrations that list specific redirect URIs must add ``<STIG Manager URL>/client-v2/`` and ``<STIG Manager URL>/client-v2/reauth.html`` before users can sign in to the new client. Wildcard registrations require no change.

Note 4: The ``fragment`` OIDC response mode is no longer supported, completing the deprecation announced in 1.6.14. ``STIGMAN_CLIENT_RESPONSE_MODE`` is now ignored and the clients always use ``query``.

Note 5: Review attachments are deprecated and are not available in the new client. They remain available in the legacy client until it is retired.

Note 6: ``STIGMAN_CLIENT_REAUTH_ACTION`` is deprecated. The new client always re-authenticates with a popup window; the legacy client continues to honor the variable.

Note 7: Users should close all open STIG Manager browser tabs after the upgrade. Tabs left open from the previous release can prevent re-authentication.

1.6.18
-------

Changes:

  - (API) Review aging rules now require a ``triggerInterval`` of at least 3600 seconds (one hour). Existing rules below the minimum are raised to 3600 seconds and disabled by a migration so the collection owner can review and re-enable them.
  - (API) Fixed the review aging task failing for reviews whose rule appears in more than one STIG. Such reviews were selected once per STIG, which aborted the metrics refresh for the collection, and a failed collection left the task unable to process later collections in the same run. Benchmark-targeted rules now select only reviews on assets assigned that STIG.
  - (API) Added the ``labelId``, ``labelName``, and ``labelMatch`` query parameters to the collection checklist endpoint (``getChecklistByCollectionStig``). When present, per-rule result and status counts include only the assets matching the filter.
  - (API) The ``labelName`` query parameter now allows reserved characters in label names.
  - (API) Job run output now includes a ``seq`` property, returns ``taskId`` as a string, and marks the task fields as nullable, matching the ``JobRunOutput`` schema to the actual output.
  - (UI) The review aging rule editor no longer accepts a blank interval, which was saved as 0.
  - (Tests) Added integration tests for the review aging interval minimum, the migration that disables sub-minimum rules, and metrics refresh for reviews shared across STIGs. Updated the API test suite to ``mocha`` v12 and ``mochawesome`` v8.
  - (Dependencies) Updated ``undici`` to v8.12.3, ``multer`` to v2.5.0, and ``compression`` to v1.8.2. Various security and maintenance updates.

Note 1: Review aging rules with a ``triggerInterval`` below 3600 seconds have been set to 3600 seconds and disabled. Collection owners should review these rules and re-enable them if the one-hour interval is intended.

Note 2: This release includes a database migration to support the review aging changes.

1.6.17
-------

Changes:

  - (API) Raised the minimum supported MySQL release to 8.4.0. The API no longer starts when connected to a MySQL release older than 8.4.0, and the startup warning for untested 8.0.x releases was removed.
  - (API) Named placeholders are now enabled per query instead of on the pooled connection, following the ``mysql2`` update in which each pooled connection has its own configuration.
  - (API/UI) ``STIGMAN_JWT_SCOPE_CLAIM`` now accepts a comma-separated list of claim names, such as ``scp,roles``. The scopes found in each named claim are combined, and each claim may hold either a space-separated string or an array of strings. This allows one deployment to accept both interactive user tokens and service account tokens from providers that convey application permissions in a different claim, such as Azure Entra ID tokens issued through the client credentials flow.
  - (UI) When an access token yields no scopes, the client error now lists each checked claim and describes the value found, instead of reporting only the first claim name.
  - (Tests) Stabilized the job and log stream integration tests, which depend on asynchronous server behavior, and raised the default test timeout.
  - (Tests) Added unit tests for scope claim parsing and state tests for token validation with multiple scope claims.
  - (Docs) Updated the MySQL requirements to reflect the 8.4.0 minimum.
  - (Docs) Documented the scope claim list
  - (Dependencies) Updated ``mysql2`` to v3.24.3, ``multer`` to v2.3.0, ``js-yaml`` to v4.3.2, and ``qs`` to v6.16.0. Various security and maintenance updates.

Note: MySQL 8.4.0 or later is now required. The API will not start when provided with a MySQL release older than 8.4.0. The MySQL 8.0.x series has reached end of life and is no longer supported; update to the latest MySQL 8.4.x release before upgrading to this version of STIG Manager.

1.6.16
-------

Changes:

  - (API) Added ``labelName``, ``labelId``, and ``labelMatch`` query parameters to the collection findings and collection reviews endpoints (``getFindingsByCollection``, ``getReviewsByCollection``), so the Findings report and its review detail pane can be filtered by label (#2146, #2151)
  - (API) Improved the collection findings query plan by constraining the review join to the collection's assets; on large review tables the findings report is now roughly an order of magnitude faster (#2146)
  - (API) Fixed label-filtered queries being formatted twice, which corrupted the query when a label name contained ``?`` and another bind-bearing filter was present (#2147)
  - (API) Checklist (CKL/CKLB) export now derives ``WEB_OR_DATABASE`` solely from the asset's ``cklWebOrDatabase`` metadata value (compared case-insensitively) instead of from the presence of ``cklHostName``; ``cklHostName`` replaces the asset name in ``HOST_NAME`` only when the asset exports as Web or Database (#2149)
  - (API) Added the foundation of an API event framework, with new ``STIGMAN_EVENTS_ENABLED`` and ``STIGMAN_EVENTS_MAX_BODY`` environment variables; no API operation emits events yet, so the framework is inert in this release (#2139)
  - (UI) Fixed the review aging rules grid sending ``updateField`` and ``updateValue`` for non-update rules, which the API rejected (#2137)
  - (Docs) Added a browseable API Reference, rendered from the OpenAPI specification, and a Log Stream WebSocket API reference, rendered from the AsyncAPI specification, to the documentation (#2138)
  - (Dependencies) Update ``js-yaml`` to v4.3.1 to resolve CVE-2026-59870

Note: Checklist export behavior has changed for assets whose ``cklHostName`` metadata is set but whose ``cklWebOrDatabase`` metadata is absent or not ``true``. Previously such assets exported with ``WEB_OR_DATABASE`` set to ``true`` and ``HOST_NAME`` set to the ``cklHostName`` value; they now export with ``WEB_OR_DATABASE`` set to ``false`` and ``HOST_NAME`` set to the asset name. Assets imported from checklists by the STIG Manager Client populate ``cklWebOrDatabase`` and are unaffected. Assets whose metadata was set by other means should have ``cklWebOrDatabase`` set to ``true`` if they are intended to export as Web or Database.

1.6.15
-------

Changes:

  - (Dependencies) Update ``undici`` to v6.28.0 and ``fast-uri`` to v3.1.5

1.6.14
-------

Changes:

  - (API) Changed the default value of ``STIGMAN_CLIENT_RESPONSE_MODE`` from ``fragment`` to ``query``, and deprecated the variable.
  - (API) Updated the tested MySQL release series to 8.4.x. A warning is now logged at startup when the MySQL release is older than 8.4.x.
  - (API) Cloning a collection now always includes its assets, labels, and STIG assignments. The clone options ``assets`` and ``labels`` are deprecated and accept only ``true``, and the ``stigMappings`` value ``none`` has been removed (#2089).
  - (API) Temporary tables created by collection clone and export operations are now dropped before the pooled database connection is released.
  - (API) Scoped the default STIG revision recalculation to the affected collection (and benchmark, where applicable) when deleting assets, updating an asset, or removing a STIG assignment, instead of recalculating across all collections (#2123).
  - (UI) Simplified the collection clone dialog to match the new clone behavior.
  - (UI) Added length limits to collection name and description fields in the clone and manage dialogs to prevent requests the API would reject, and fixed an error-handling bug in the create collection dialog.
  - (Dependencies) Various security and maintenance updates

Note 1: The web client now requests the ``query`` response mode from the OIDC provider by default, instead of ``fragment``. Most deployments require no action — the client handles both response modes and no OIDC provider reconfiguration is needed. Deployments that explicitly set ``STIGMAN_CLIENT_RESPONSE_MODE`` should plan to remove it: the variable is deprecated, a warning is now logged at startup when it is set, and the variable and support for the ``fragment`` response mode will be removed in a future release.

Note 2: The MySQL 8.0.x series has reached end of life and is no longer tested with STIG Manager. The API continues to bootstrap when provided with a MySQL 8.0.24+ database, but now logs a warning at startup when the MySQL release is older than 8.4.x. Support for MySQL releases older than 8.4.x is deprecated and will be removed in a future release, after which the API will not start with an older release. Deployments using MySQL 8.0.x should upgrade to the latest MySQL 8.4 LTS release.

Note 3: API consumers that clone collections should no longer send ``"assets": false``, ``"labels": false``, or ``"stigMappings": "none"`` in the request body — these values are now rejected with a 400 response, while ``true`` values for the deprecated ``assets`` and ``labels`` options continue to be accepted. The partial-clone functionality these options previously enabled is much more simply accomplished with the CSV import/export collection scaffolding features.

1.6.13
-------

Changes:

  - (API) Adjust "default" STIG Revision calculation to prefer latest non-draft Revision when multiple revisions are present and no revision is pinned for the Collection. 
  - (API) fix: accept “null” description when creating Collections (to align w/ OAS)
  - (API) chore: Update dependencies

1.6.12
-------

Changes:

  - (UI) Fixed the client build script to bundle ``SM/TaskConfig.js`` in the minified client; its omission in 1.6.11 caused an error when opening the collection manager

1.6.11
-------

Changes:

  - (API) Added a scheduled review aging task that ages reviews according to configurable per-collection rules, updating or deleting reviews once they exceed a defined age
  - (UI) Registered the service worker with a relative root path and fixed its copy path in the build script
  - (Dependencies) Various security and maintenance updates

Note 1: The scheduled Job that manages review aging is disabled by default. Application Managers should enable and schedule the "Review Aging" job in the Service Jobs panel to take advantage of this new feature.

Note 2: This release includes a database migration to support the new review aging task.

1.6.10
-------

Changes:

  - (API) Configured Express to use the built-in Node query parser to correctly handle large param arrays previously affected by the ``qs`` parameter limit
  - (Tests) Improved timeout handling and logging across state tests and OIDC mock utilities
  - (Dependencies) Various security and maintenance updates
  - (Dependencies) Update ``@nuwcdivnpt/stig-manager-client-modules`` to v1.6.8

1.6.9
-------

Changes:

  - (API) Added guard to prevent elevated requests from modifying collection ``settings``, ``labels``, or ``metadata`` on create/replace/update
  - (API) Simplified asset collection retrieval in controllers
  - (API) Refactored JWKS cache error logging
  - (API) Replaced direct string interpolation in SQL query construction with parameterized binds in MetricsService and JobService
  - (UI) New ``STIGMAN_CLIENT_CONSOLE_MODE`` environment variable to suppress console output in non-development environments
  - (UI) Various escaping and DOM insertion improvements across multiple SM components
  - (UI) Updated OIDC worker initialization
  - (Docs) Clarified data and permissions documentation for elevated actions
  - (Tests) Added regression tests for cross-collection write access; updated test utilities and collection test fixtures to align with API behavior
  - (Dependencies) Update ``fast-xml-parser`` to v5.7.1 and remove the ``uuid`` runtime dependency from the API
  - (Dependencies) Update ``@nuwcdivnpt/stig-manager-client-modules`` to v1.6.7
  - (Dependencies) Various security and maintenance updates

1.6.8
-------

Changes:

  - (Security) Fix reflected XSS in OIDC error handling (init.js, reauth.html)

1.6.7
-------

Changes:

  - (API) feature: Add projections to getChecklistByAssetStig
  - (API/UI) feature: Add updateAssetProps flag and UI for asset information updates on checklist import
  - (API) chore: Remove lodash dependency
  - (Dependencies) Various security and maintenance updates

1.6.6
-------

Changes:

  - (Dependencies) Update npm and pip dependencies

1.6.5
-------

Changes:

  - (Dependencies) Update fast-xml-parser to 5.5.8 with processEntities configuration for STIG checklist compatibility

1.6.4
-------

Changes:

  - (Dependencies) Security update of package undici

1.6.3
-------

Changes:

  - (API) fix: resolve discrepancies in fresh install stored procedures vs migration for Service Jobs feature
  - (API) refactor: replace asyncapi-validator with lightweight AsyncApiValidator class to reduce dependency bloat and improve performance
  - (Docs) Updated build dependency
  - (Client: Dependencies) Update to latest stig-manager-client-modules (1.6.3)
  - (API/Client: Dependencies) Various security and maintenance updates

Note: This release includes a database migration to resolve discrepancies in the database stored procedures for the Service Jobs feature that could occur on fresh installs. 


1.6.2
-------

Changes:

  - (API) Updated launcher templates
  - (Docs) Updated build dependency
  - (Dependencies) Various security and maintenance updates

1.6.1
-------

Changes:

  - (Dependencies) Various security and maintenance updates

1.6.0
-------

Changes:

  - (Docs) Update license/contributors for 2025
  - (Docs) Describe token value format requirements
  - (Dependencies) chore: Update API dependencies

1.5.17
-------

Changes:
  - (Dependencies) Various security and maintenance updates

1.5.16
-------

Changes:
  - (API) feature: Native TLS server support with new environment variables `STIGMAN_API_TLS_CERT_FILE` and `STIGMAN_API_TLS_KEY_FILE`
  - (API) feature: Custom CA certificate support for OIDC provider TLS validation via `STIGMAN_OIDC_CA_CERTS` environment variable
  - (API) enhancement: Database TLS certificate paths now support absolute paths while maintaining backward compatibility with relative paths
  - (API) feature: Complete label objects (labelId, name, color) included in API responses alongside existing labelIds arrays
  - (API) feature: revisionDate added to STIG metrics summary responses
  - (API) fix: Missing control field in ccis projection responses
  - (Docs) Updated README.md and screenshots
  - (Dependencies) Various security and maintenance updates

Note: This release introduces native TLS server support for the API. TLS is enabled by setting both `STIGMAN_API_TLS_CERT_FILE` and `STIGMAN_API_TLS_KEY_FILE` environment variables. If the private key is encrypted, provide the passphrase via `STIGMAN_API_TLS_KEY_PASSPHRASE`. Additionally, deployments using custom or internal certificate authorities for their OIDC provider can now specify a CA certificate file via `STIGMAN_OIDC_CA_CERTS`. Database TLS certificate environment variables (`STIGMAN_DB_TLS_CA_FILE`, `STIGMAN_DB_TLS_CERT_FILE`, `STIGMAN_DB_TLS_KEY_FILE`) now support absolute paths; existing deployments using relative paths continue to work without modification.

1.5.15
-------

Changes:
  - (API/UI) feature: New Log Stream feature for Application Managers
  - (API/UI) feature: Bulk assignment of Collection Grants to User Groups
  - (UI) enhancement: Handle cross-origin OIDC with mTLS by pre-fetching openid-config from main thread
  - (UI) enhancement: handle state mismatch by auto redirecting to OIDC Provider for smoother reauth UX

Note: This release includes the new Log Stream feature. If STIGMan has been deployed behind a reverse proxy, additional configuration may be required for it to function correctly. Please refer to the [STIG Manager documentation](https://stig-manager.readthedocs.io/en/latest/installation-and-setup/reverse-proxy.html#proxy-requirements-for-streaming-sse-and-websocket-endpoints) for guidance on configuring your reverse proxy to support streaming endpoints and WebSockets. This feature can be disabled by setting the environment variable `STIGMAN_EXPERIMENTAL_LOGSTREAM` to `false` if necessary.

1.5.14
-------

Changes:
  - (API) feature: New Service Jobs feature for managing automated database maintenance and cleanup tasks
  - (API) feature: Additional MySQL variable and status data in the AppInfo report
  - (UI) fix: workers initialize with random channelName to avoid cross-tab conflicts
  - (UI) fix: use conditional chain in error handler for showAssetProps
  - (API) fix: Update POAM columns to align with new template; clarify feature use in documentation
  - (Docs) Updates describing additional reverse proxy configuration, database configuration, Service Job features, "POAM" clarification.
  - (Workflows) Ensure appropriate workflows run when build.sh is modified

Note: This release includes a database migration to support the Service Jobs feature. The initial implementation provides database maintenance and cleanup jobs that are disabled by default. It is highly recommended that Application Managers enable and schedule these jobs to run periodically to help maintain optimal system performance and minimize resource usage. Documentation and guidance is available in the [STIGMan Application Manager Walkthrough](https://stig-manager.readthedocs.io/en/latest/admin-guide/admin-quickstart.html#enable-service-jobs) and [Guide](https://stig-manager.readthedocs.io/en/latest/admin-guide/admin-guide.html#service-jobs-panel).


1.5.13
-------

Changes:
  - (API) feature: New endpoint using Server Sent Events (SSE) to provide real-time API status
  - (UI) feature: UI responds to new state endpoint to provide real-time API status (configurable with envvar)
  - (API) feature: Streaming responses now include `x-accel-buffering: no` header to prevent buffering with nginx-compatible proxies
  - (API) feature: Update to 800-53 Rev 5 based CCIs and AP mappings (DB Migration included)
  - (API) Remove compression middleware
  - (Docs) Updates describing streaming endpoint proxy configuration
  - (Container) Dockerfile defaults to empty string for build arguments
  - (Workflows) Testing against latest 2 MySQL versions for 8.0.x and 8.4.x tracks
  - (Workflows) Update to new SonarQube scanner action
  - (Dependencies) Update to stig-manager-client-modules 1.5.7

Note 1: For the API state endpoint SSEs to be effective, proxies should be configured not to buffer responses from that endpoint (`/op/state/sse`). Many proxies honor the `x-accel-buffering: no` header that is now being sent with these responses, but your proxy may require additional configuration. Client use of the new API state reporting endpoint can be disabled by setting the environment variable `STIGMAN_CLIENT_STATE_EVENTS` to `false`.  This should only be disabled temporarily while resolving buffering issues on a reverse proxy. Proxy buffering can also interfere with responses that stream status of long-running operations, such as Collection cloning. [Check the documentation for a further discussion on proxy requirements.](https://stig-manager.readthedocs.io/en/latest/installation-and-setup/reverse-proxy.html#proxy-configuration-for-streaming-and-sse-endpoints)

Note 2: This release includes a database migration to update CCIs and AP mappings to reflect changes in NIST SP 800-53 Revision 5.


1.5.12
-------

Changes:

  - (UI) feature: Enhanced filters for grid columns with multiple values
  - (UI) feature: Theme syncing across open tabs. 
  - (UI) fix: batch edit Enable 'Apply Review' only if the result is selected or changed.
  - (API) feat: report semver with build info
  - (API) fix: STIG Version in .cklb output is now a string 
  - (API/UI) feat: Lighter-weight option for fetching App Info: with or without (default) exact row counts 
  - (UI) Dependencies: Update to latest stig-manager-client-modules (1.5.6)


1.5.11
-------

Changes:

  - (UI) feature: Support for specifying idle timeout values that will cause the web app to discard its tokens, forcing reauthentication, after the specified period of inactivity.
  - (API/UI) feature: Persist user web preferences in the API database rather than browser local storage
  - (UI) feature: Prefix filenames of exported checklists/archives with appropriate U/CUI markings
  - (UI) enhancement: Add "Select All" button to Dashboard Overview Filters, move "Apply" button to the top of filter menu
  - (API) enhancement: Exclude disabled collections when recalculating metrics for better performance
  - (UI) enhancement: Meta-Collection Dashboard button now always visible in NavTree
  - (UI) fix: Suppress error when label color is not in predefined palette
  - (UI) fix: Prevent silent failure when attaching artifact to unsaved Review
  - (UI) fix: Store refresh tokens even if they can't be read
  - (API) Dependencies: Various security updates

  Note 1: This release includes a database migration to support new features.
  Note 2: Web App Idle thresholds can be set separately for Users and Admins with the new environment variables `STIGMAN_CLIENT_USER_TIMEOUT` and `STIGMAN_CLIENT_ADMIN_TIMEOUT`. The default setting is "0", which means no timeout. 

1.5.10
-------

Changes:

  - (UI) feature: New OIDC SharedWorker implementation for better token management across browser tabs allows STIG Manager to be used in more than one browser tab at once. 
  - (UI) feature: New options for Client reauthentication: popup window (new default), tab, iframe, or traditional redirect (the old behavior). When configured to use any of the first three options, when a session expires, users will be prompted to reauthenticate without losing the current state of their workspace. Control with new envvar: `STIGMAN_CLIENT_REAUTH_ACTION`. 
  - (UI) feature: Added support for opaque refresh tokens to improve compatibility with various OIDC providers
  - (UI) enhancement: Better error handling during app startup
  - (UI) performance: "Other Assets" data now loads only when that tab is opened, improving load times
  - (API) enhancement: Easier handling of disabled Assets and Collections with database views
  - (API) fix: Better handling of reviews posted for disabled Assets and Collections
  - (API) fix: Allow "unavailable" user properties to be set if the request also changes their status to "available" 
  - (UI) enhancement: Updated to stigman-client-modules v1.5.5 for improved duplicate asset name detection and handling
  - (API) Dependencies: Various security updates

  Note 1: This release includes a database migration to support new features.
  Note 2: Some OIDC providers do not properly advertise their support of the Authorization Code Flow with PKCE in their configuration metadata. If you experience issues with OIDC authentication, you may need to set the environment variable `STIGMAN_CLIENT_STRICT_PKCE =false` to disable the strict PKCE check by the STIG Manager client. STIG Manager Client will still use PKCE for the OIDC flow, but will not require the OIDC provider to advertise its support for PKCE in its metadata. 

1.5.9
-------

Changes:

  - (UI) feature: CORA Scoring added to Collection and Meta Dashboard panels and grids
  - (UI) feature: Double-click on a Review in the "Other Assets" tab will now open a modal presenting the entire review
  - (UI) feature: Download individual Review Attachments or an Archive of all Attachments for a Checklist
  - (API) fix: Clone Collection operation now clones AssessedBySeverity columns
  - (UI) fix: correctly handles new response for duplicate asset name
  - (API) Dependency updates
  
  
1.5.8
-------

Changes:

  - (UI/API) feature: Offer granular import options to specify desired Status for each Result when importing Reviews
  - (UI/Dependency) Update stig-manager-client-modules to 1.5.4 to support new import options
  - (API) feature: New JWKS caching implementation to improve performance and resiliency when connection to OIDC provider is degraded
  - (UI) fix: disappearing gear icon after modifying collection
  - (UI) fix: use optional chaining in generateSharable in AppInfo
  - (UI) fix: Collection Metapanel labels showing error when navigating directly to STIGs tab

  Note 1: Update STIGMan Watcher to 1.5.2 to take advantage of new granular import options feature
  Note 2: This release includes a database migration to support new features.
  Note 3: API Breaking Change - The autoStatus property in Collection Settings Import Options has been expanded into an object to hold import preferences for each result type.


1.5.7
-------

Changes:

  - (UI/API) feature: Support for Batch Asset creation via CSV import; export CSV representation of Collection Assets
  - (UI/API) feature: User Status feature added to User Admin panel; allows for disabling of users without removing them from the database.
  - (UI/API) feature: Added AssessedBySeverity breakout to summary and detail metrics responses (Available in metrics downloads from UI)
  - (UI/API) feature: support for alternate OAUTH2 response_mode `query` 
  - (API) chore: update baseline DB schema and static data 
  - (UI) bugfix: filter issue on Results column in Collection Review Workspace
  - (UI) bugfix: case-insensitive check for duplicate label names
  - (API) bugfix: handle absent projection in getFindingsByCollection
  - (UI) Updated to stigman-client-modules v1.5.3 for new CSV parser and other bugfixes 
  - (UI/API) dependency updates

  Note 1: This release includes a database migration to support new features.
  Note 2: API Breaking Change - The API now stores Collection Import Options in the Collection Settings object rather than Collection Metadata.


1.5.6
-------

Changes:

  - (UI) feature: Asset STIG assignment interface updated to present STIGs with the Available/Assigned convention used elsewhere in the UI
  - (API/OAS) feature: Added endpoint to support the creation of multiple Assets in a Collection
  - (API/OAS) feature: Created state module to consolidate API process flow, exit, and dependency retries; endpoint to report API state.
  - (API) feature: Changes to support detection and response to database outage conditions; integrated with state module
  - (API) feature: Added behavior that prevents bootstrap when OIDC provider is using insecure key Ids, and rejects requests made with tokens signed by such keys.
  - (Workflows) Only generate coverage report from end-to-end API tests
  - (Docs) Updated to describe envvars that should only be changed in Dev/Test environments.
  - (API/Docs) Dependency Updates

**NOTE:** 
  This release changes the behavior of the API when configured to use an OIDC provider that presents realm keys identified by Key Ids used in this project's automated testing.  The API will no longer start if the initial realm keys specified by the OIDC Provider are identified by the same Key Ids used in our testing, and if started, will reject all requests that present a token signed by these keys.

  This condition may occur if your deployment is using a Keycloak container based on one of our Demo containers without making additional changes. If STIGMan refuses to start and outputs a log indicating "insecure_kid - JWKS contains insecure key IDs", you should update your realm's signing keys immediately. To change the signing keys used by Keycloak, check [their documentation on generating realm keys](https://www.keycloak.org/docs/latest/server_admin/index.html#realm_keys).


1.5.5
-------

Changes:

  - (UI) fix: Display Collection Properties panel in App Management->Collections interface
  - (APIs) fix: return 404 on elevated requests for unknown collectionId
  - (OAS) Added fully defined appInfo schema to OAS

1.5.4
-------

Changes:

  - (UI/API) Display Application Managers in Home Tab (configurable with envvar)
  - (API/Docs) fix: Handle STIGMAN_JWT_PRIVILEGES_CLAIM values with `-` characters and other characters that require double-quoting; Clarification of valid token claim values
  - (API) New projections "stigs" and "ruleIds" added to GET /stigs/rules/{ruleId} endpoint
  - (API) Refactor and modularize index.js
  - (UI) fix: When deregistering User, remove them from all User Groups
  - (Docs) added missing descriptions for a few detailed metrics
  - (Workflows) Binary test workflow updates
  - (Workflows) Replace deprecated `pkg` package with supported fork
  - (API) Dependency Updates

1.5.3
-------

Changes:

  - (API/UI/DB) The Collection Grants system has been significantly reworked to allow for more dynamic and flexible Grant management. The new Grant system also allows for "Read Only" access to Collection Reviews. Details of the new Role-Based Access Control system are found in the [STIG Manager documentation](https://stig-manager.readthedocs.io/en/latest/user-guide/roles-and-access.html).
  - (API/UI/DB) [New User Groups feature.](https://stig-manager.readthedocs.io/en/latest/admin-guide/admin-guide.html#user-groups-admin-panel)
  - (UI) The Collection Review Workspace has been reworked to give more room to Checklist statistics columns and enable future expansion. The display should now be significantly less constrained, especially when viewing extra columns that are usually hidden by default.
  - (OAS/API) Updates to the OpenAPI definition. 
  - (API) Refactoring of API token validation processing. 
  - (Docs) Updated sphinx and other documentation build dependencies.
  - (Build) Fixed issue preventing binary versions from creating POA&M.
  - (Workflows) Automated testing of linux binaries.

**NOTES:** 
  - This release includes a database migration to support new features. 
  - This release changes the minimum required MySQL version from 8.0.21 => 8.0.24
  - This migration will convert any existing "Asset-STIG" style assignments for Restricted Users to the equivalent Access Control List style Grants under the new system. After migration, you may want to remove the granular Access Control Rules and create new ones with the more flexible system (for example, creating one Access Control Rule granting access to an entire Asset, rather than each individual Asset-STIG).
  - **This release introduces "breaking" changes to the API and STIG Manager OpenAPI definition.** If you have custom integrations or clients that rely on the STIG Manager API, you may need to update them to accommodate these changes. Check the [rbac v2 implementation Pull Request](https://github.com/NUWCDIVNPT/stig-manager/pull/1487) for details of the changes to the API with this release.

1.5.2
-------

Changes:

  - (UI) fix: Meta-Collection Dashboard Asset labels now display properly.
  - (UI) fix: Meta-Collection Dashboard correctly handles double-click action on Collections rows.
  - (API/DB) fix: Change review_history.historyId to a bigint to support deployments that have created large numbers of history records. 
  - (Workflows) Publish containers to Docker Hub for both AMD64 and ARM64 platforms. 

  - **NOTE:** This release includes a database migration that changes the data type of the review_history.historyId column to a bigint. This migration may take quite some time to complete on deployments maintaining large numbers of Review History records.  

1.5.1
-------

Changes:

  - (UI) fix: Handle STIG Ids with spaces 

1.5.0
-------

Changes:

  - (API) chore: Update dependencies
  - (UI) Update stigman-client-modules to 1.5.0
  - (UI) provide detailed status during web app bootstrap; handle token errors; test oidc state before token request
  - (Docs) Update license/contributors for 2025
  - (Docs) Update build dependency

1.4.19
-------

Changes:

  - (API) chore: Update dependency Cross-Spawn 
  - (API) fix: Allow for use and proper handling of backslashes in metadata values

1.4.18
-------

Changes:

  - (UI) feat: Support for importing Evaluate-STIG style XCCDF test results.
  - (UI) fix: Ensure integer size when fractional scaling is applied to UI
  - (UI) fix: Column filters for CCIs in STIG Library 
  - (API) feat: XCCDF exports now pass NIST XCCDF validation
  - (API) feat: Avoid incrementing userIds when updating existing user_data records
  - (tests) fix: Use UUIDs when generating test data to avoid collisions
  - (API) Dependency updates

1.4.17
--------

Changes:

  - (UI/API) feat: New, more capable App Data Export/Import feature
  - (API) feat: Handle duplicate CCI elements in Rules from latest DISA Reference STIGs
  - (API) feat: add index for asset/collection state columns in database for better performance
  - (docs) Clarifications and updates for new feature

  - **NOTE:** This release includes a database migration that adds an index for the ``state`` columns in the ``asset`` and ``collection`` tables. 

1.4.16
-------

Changes:

  - (UI/API) feat: New enhanced Application Info report available to Application Managers
  - (API) feat: support custom jwt assertion claim (#1401)
  - (API) feat: handle ported MySQL version string when enforcing minimum version (#1398)
  - (docs) Clarifications and updates
  - (tests) New testing framework implemented with Mocha/Chai
  - (API) chore: dependency updates
  - (build) refactor: simplified workflow names
  - (info) New contact information for Application Info and Security Policy reports: RMF_Tools@us.navy.mil
  - **NOTE:** The "Experimental" Export/Import Data feature that used to share the "App Info" tab must now be enabled explicitly with an Environment Variable (`STIGMAN_EXPERIMENTAL_APPDATA=true`). When enabled, it will have its own node in the Application Management NavTree. See the documentation for more details.

1.4.15
-------

Changes:

  - (API) fix: further improved performance for endpoints that call getCollection (#1363)
  - (API) fix: ensure updateDefaultRev is called as part of a transaction (#1370)
  - (UI) feature: enhanced column filters
  - (API) chore: dependency updates

1.4.14
-------

Changes:

  - (UI/API) feat: USMC MCCAST formatted POAM export option (#1345, thank you, @whalenda and NIWC/MCBOSS)
  - (API) fix: pass collectionId to getCollectionLabels() when known for better performance (#1363)
  - (API) fix: metadata query param parsing (#1359)
  - (API) fix: getStigById/getUserByUserId return 404 for nonexistent resources (#1358)
  - (API) enhancement: updated contribution guide
  - (build) enhancement: skips sonarcloud actions when PR form fork (#1351) 
  - (API) chore: update mysql init scripts
  - (API) chore: dependency updates

1.4.13
-------

Changes:

  - (API) feat: More “Anonymized Deployment Details” report enhancements
  - (UI/API) fix: Enforce elevate=true parameter for Reference STIG imports
  - (UI) feat: Added load mask to Deployment Details report
  - (UI) feat: Sort labels in column filters
  - (UI) refactor: Adjust rendering for invalid asset labels
  - (UI) refactor: Remove unneeded labels projection from initial Collections request 
  - (UI) refactor: Suppress unneeded requests for dashboard data when first loaded  
  - (API) chore: dependency updates

1.4.12
-------

Changes:

  - (API) feat: “Anonymized Deployment Details” report enhancements
  - (UI/API) feat: Date/time added to filenames for exported/generated files
  - (API) fix: Asset updates without collectionId property preserves labels
  - (API) fix: default_rev and stats updated when current STIG revision is removed
  - (API) fix: Resolved issue preventing new deployments from using alternative DB user
  - (build) fix: resolved issue building images with uglify.js
  - (UI/API) feat: Default review history records setting for new Collections set to 5
  - (UI/API) feat: Max review history records setting limited to 15
  - (build) chore: dependency updates
  - **Includes database migration to update settings for existing Collections to reflect the new Review History cap where appropriate. No history is altered as part of the migration, history entries will be trimmed to new max as Reviews are subsequently updated.**

1.4.11
-------

Changes:

  - (UI/API) Removing feature from Release 1.4.8 adding resultEngine, user, statusUser columns to Detail metrics exports. The feature was found to cause poor performance in large deployments. 

1.4.10
-------

Changes:

  - (API) bugfix: Resolves issue allowing Collection Owner/Managers to create restricted grant assignments outside of Collection boundary
  
1.4.9
------

Changes:

  - (UI) bugfix: Resolves issue preventing node expansion in the Export Results interface


1.4.8
-----

Changes:

  - (API) feat: Added resultEngine, user, statusUser columns to Detail metrics exports.
  - (API) feat: Listen on STIGMAN_API_PORT on startup and respond with status while bootstrap process is running.
  - (API) chore: Remove Dockerfile healthcheck
  - (API) chore: Refactor controllers to use a set of common functions when checking a collection grant or invoking elevation
  - (Docs) chore: Minor updates and clarifications

1.4.7
-----

Changes:

  - (API) dependency: Update mysql2 library in response to CVE-2024-21511
  - (UI) bugfix: STIG Management UI now displays system-wide count of Collections using a STIG.

1.4.6
-----

Changes:

  - (API) dependency: Update mysql2 library in response to CVE-2024-21508, CVE-2024-21509, CVE-2024-21507
  - (API) Refactor API definition for better maintainability
  - (API) Refactor db query construction for consistency

1.4.5
-----

Changes:

  - (UI/API) feat: Status text field expanded to 511 characters.
  - (UI) bugfix: Review `resultEngine` no longer keeps old value when using drag & drop from Other Assets. 
  - (API/DB) chore: Remove unused current_group_rule table and view. 
  - (API) bugfix: Review `resultEngine` now only set to null when PATCH'd with a `result` and no `resultEngine`.
  - (API) feat: DB bootstrap improvements, build script, static data.
  - (API) chore: Update dependency in response to CVE-2022-25881
  - **Includes database migration**

1.4.4
-----

Changes:

  - (UI/API) Review Ages exposed in more interfaces: Asset Review, Collection Review, Other Assets
  - (UI/API) Review min/max ages in Collection Review checklist presentations
  - (UI) Bulk .ckl[b]/xccdf imports from Collection Dashboard for all users (for Review updates only)
  - (UI) Reject Status Text validation
  - (UI) bugfix: Collection metadata deletes
  - (API) bugfix: Timestamp update misbehavior in some circumstances
  - (API) Dependency updates in response to CVE-2024-28849; CVE-2024-28176
  - (Docs) Guidance for updating deployments
  - (Docs) Database schemas and diagram updates  

1.4.3
-----

Changes:

  - (API/UI) Added multi-asset patch endpoint with delete support for better performance when deleting large numbers of Assets
  - (UI) Switch to newly-published stig-manager-client-modules package on npm
  - (Docs) Updates to documentation publish process
  - (API) Code cleanup
  - (Docs) Updated STIGMan ASD reference checklist version

1.4.2
-----

Changes:

  - (API/UI) Meta-Collection Dashboard feature
  - (Docs) Documentation updates
  - (Demo/Docs) Demo data updates, include STIGs for demo data.
  - (API) Code cleanup
  - (API/Dependency) Dependency updates  

  
1.4.1
-----

Changes:

  - (API) Fix regression preventing TLS connection to MySQL database


  1.4.0
-----

Changes:

  - (API/UI) Prevent invalid label assignments that could occur in some circumstances
  - (API) Fix for incorrect import statistics when importing multi-STIG ckl files
  - (API) Remove STIGMAN_DB_TYPE configuration option
  - (API) Refactor service folder structure and references
  - (Docs) Refactor documentation build process
  - (Workflows) Remove Iron Bank images from matrix testing workflow
  - (API) Change default behavior for STIGMAN_JWT_SERVICENAME_CLAIM processing to prefer standard OIDC claim
  - (API) Reject requests when valid username cannot be identified
  - (API/Dependency) Change default Iron Bank base image tag in response to vulnerability


1.3.14
-----

Changes:

  - (API/UI) Fixed issue that could create invalid filenames for export when Asset/Collection names used reserved characters
  - (UI) Fixed issue that caused borders of certain UI elements to disappear when zoomed
  - (API) Refactored post/put/patch asset review handling
  - (API) Fixed issue that could cause Review status to not reset in certain cases
  - (API/Dependency) Updated axios dependency in response to vulnerability

1.3.13
-----

Changes:

  - (UI/fix) Addressed bug in .cklb parsing preventing import.


1.3.12
-----

Changes:

  - (UI) Asset Label and STIG Assignment interface update
  - (UI) Resolved issue affecting updating reviews from Collection Review Workspace that were created with old RuleIds. 
  - (UI) Addressed issue affecting delimiter handling for inventory exports 
  - (API) Resolved issue that could be created when submitting Reviews for Rules with identical ids/fingerprints
  - (API) Statistics were not being recalculated when STIG Assignments were made using PUT endpoint
  - (Workflows) Refactored to incorporate SonarCloud analysis and matrix testing
  - (API) Remove automatic STIG download on first start
  - (Docs) Build dependency update
  - (API) Refactoring service references for clarity


1.3.11
-----

Changes:

  - (API/UI) Export Reviews to another Collection feature
  - (API) Transfer Asset Labels when moving Assets between Collections
  - (API/UI) Inventory Export feature


1.3.10
-----

Changes:

  - (API/UI) Provisional .cklb import/export feature.
  - (UI) Added CCIs column to STIG Library grid.
  - (API/fix) XML double-encoding regression after upgrading fast-xml-parser 
  - (API/fix) Handle missing description in xccdf benchmark
  - (UI/fix) Remove non-compliant elevate parameter, fix regression preventing app management interface from updating Collections
  - (UI/fix) Workaround non-standard what's new dates
  - (UI/fix) Duplicate collection name detection

1.3.9
-----

Changes:

  - (API/UI) Collection Cloning feature
  - (API/UI) Modify Delete handling for Collections, Assets, and Users to mark records 'disabled' rather than removing them from the database.
  - (UI) Grid text selection moved to right-click function
  - (API/UI) Added STIG Title to metrics endpoint responses, added STIG Title column (hidden by default) to Collection Metrics grids/exports.

1.3.8
-----

Changes:

  - (API/UI) Revision Pinning feature
  - (API/UI) Modify User Delete function to retain users that have accessed the system.
  - (API) OAS cleanup
  - (UI) More explanatory message when User attempts to create Collections or Assets with names that already exist.
  - (API) Dependency updates


1.3.7
-----

Changes:

  - (API) Update fast-xml-parser dependency to address CVE-2023-34104 (#1012)
  - (API) Addd stack trace to API error responses (#1011)  


1.3.6
-----

Changes:

  - (APP) tally sprites have been added to the bottom toolbars of grids that display Review data. These sprites show the relevant counts for the various rows, results, and statuses displayed in the grids above. (#992)
  - (App) Resolved Application Deployment Stats download issue. (#994)
  - (App) Resolved issue causing error when persistent Collection Review tab was re-opened.(#997)
  - (App) Resolved issue with errorEvents causing errors in error handler. (#998)
  - (Docs) Additional info about Review handling and tracking between STIG revisions. (#999)

1.3.5
-----

Changes:

  - (API) Review carry-forward feature implemented. Reviews are now associated with a key composed of the calculated digest of Rule Check Content and the Rule Version ("STIG ID"), rather than specific RuleIds. This will allow a much greater proportion of Reviews to apply across changes between STIG Revisions (#957).
  - (App) Last modified RuleId context now displayed in Attributions Panel, with hover text indicating other applicable RuleIds.
  - (App) OIDC Library refactor (#775).
  - (API/App) Assessment counts by severity now included in "Detailed" Metrics exports (#898).


1.3.4
-----

Changes:

  - (API/Hotfix) Resolves an issue with missing rule-CCI associations that was causing Findings report miscounts and incomplete Rule Info presentation. 
  - (API/Hotfix) Resolves issue that could exclude Findings for Rules that did not have an associated CCI.
  - (App/Hotfix) Removed asmCrypto dependency, replaced with native browser crypto functions.
  - (App) Added more informative error handling messages. 
  - (App) Resolved issue preventing Application Managers from creating/modifying Owner grants via the User Admin panel.
  - (API) Refactored Collection Checklist query to improve performance.
  - (Workflows) Updated GitHub workflows to generate test coverage reports, build and sign binary artifacts, audit npm dependencies.
  - (Workflows) The Iron Bank-based image offering on Docker Hub is now based on the Iron Bank Alpine Node image (nodejs18:18-slim), which scans much cleaner than the previously used RHEL UBI. [Reverted]


1.3.3
-----

Changes:

  - (API/Hotfix) Resolves issue that could lead to inaccurate metrics percentages after Releases 1.3.1 and 1.3.2.
  - (API/Hotfix) Resolves issue that could cause migration 0020 to fail when populating identical duplicate multi-check content fields.

1.3.2
-----

Changes:

  - (App) Pass clobber parameter when recursing zip file.
  - (API) Replace dependency `got` with `axios`.
  - (Docs) Project description, copyright, link updates; Disable failing pdf generation.
  - (App) Restores XSS protections inadvertently removed in 1.3.1.
  - (App) Display STIG Rule differences even if RuleId stayed the same; indicate RuleId change with badge as well as highlighting.
  - (App) Fix Swagger display issue in binary artifacts.

1.3.1
-----

Changes:


  - (App/API) Allow users to replace existing STIG Revisions when importing reference benchmarks.
  - (App) Restrict Collections Managers from creating or altering Owner Grants. (#934)
  - (App) Parse and import XCCDF with root-level TestResult element (Found in SCAP scan results performed by HBSS or ACAS).
  - (App/API) Support for importing known forms of non-DISA STIGs (vmWare STIG Readiness Guides).
  - (App) Made grid text selectable in most places.
  - (API) Added granular STIG Severity counts to metrics. (#915)
  - (API) Include controls associated with CCIs in CCI projection responses. 
  - (API) Updated dependencies identified as vulnerable by Dependabot. (#925) (#918)
  - (Docs) Various updates to documentation describing feature and behavior changes.
  - (API) Removed remaining references to unused "global" privilege. (#909)
  - (App/API/DB) Database and API changes to enable future features, including storing the hash of Rule Check Content and refining STIG Revision and Rule/content associations.

1.3.0
-----

Changes:

  - (App) New Collection Dashboard replaces much of the navigation previously performed in the Navigation Tree, as well as the separate Metrics report. 
  - (App) New STIG Revision Compare tool available from STIG Library node in Navigation Tree. 
  - (App) Addressed issue causing error when empty or undefined review arrays were POSTed.
  - (API) Increased default value for STIGMAN_API_MAX_JSON_BODY to 30MB.
  - (App) Updated dependencies to address dependabot-identified vulnerabilities.
  - (App) Adjusted matching criteria for Assets with website/db extended names. 

1.2.22
-----

Changes:

  - (App/API) Added support for display of additional Rule property "Version" (aka "STIG Id" aka "Rule_Ver") information in checklists, STIG Library, and Rule Content Panel (#871)
  - (API/Fix) Resolved issue preventing certain characters from being added to Review text fields (#874)
  - (App/Fix) Resolved issue preventing new user grants from being properly handled in windowed panel (#869)
  - (App) Prevent display grids from preserving state until specifically invoked (#865)
  - (App) Adjusted label for "Null" Status import option for better clarity (#878)
  - (App) Added UI indication and disabled Reject button when provided Status Text is longer than defined in specification (#876)
  - (Test) Updated expired test user tokens  (#864)

1.2.21
-----

Changes:

  - (App) Added CSV export button to User App Admin panel. (#856)
  - (App/Fix) Sort Assets in NavTree when building tree node (#855)
  - (API) Updates to node package dependencies (#845)
  - (App) Added a distinct logout button to navtree header (#844)
  - (App) Collection review workspace enhancements, batch editing uses new API endpoints for better performance (#835)
  - (App/Fix) Resolved overly persistent stig grid reload mask (#836)
  - (App/Fix) Fallback to navy logo on img error (#839)
  - (App/Fix) Enabled User grant delete button from User Admin interface (#840)
  - (App) Added sourcemap to support client debugging (#841)
  - (API/Fix) Fixed issue preventing AppData from loading reviewHistory > 5000 characters (#830)
  - (API) Added endpoints for batch POST of reviews (#832)
  - (App) Render rows to a markup cache in BufferView for better performance (#831)
  - (API) Refactor migrations; avoid mysql2 bugs by removing charset/collation directives (#829)
  - (Ops) Removed unused Docker-compose file envvars (#842)

1.2.20
-----

Changes:

  - (Fix) Resolved an issue that could prevent Asset Review Workspace tabs from opening. 
  - (Ops) Explicitly including csv-stringify module in pkg build config.

1.2.19
-----

Changes:

  - (Fix) Fixed an issue preventing export of grid data with buffered views. 
  - (App) Various CSS and UI optimizations and enhancements.
  - (App) Accept .ckl file imports with untraditional releaseinfo data.
  - (App) Disable submit option if review does not have a valid compliance result.

1.2.18
-----

Changes:

  - (App) Added tooltips to display "Other Assets" review content. 
  - (App) Preserve column filters when loading grid data.
  - (Fix) Addressed a bug causing an alert when viewing metrics with fresh reviews.
  - (Fix) Addressed a bug preventing Assets from being transferred to other Collections. 
  - (Fix) Addressed a bug preventing new Reviews from being manually changed when no commentary is provided by the user.
  - (Fix) Addressed a bug causing text to wrap instead of being truncated in the Collection Review workspace.
  - (Fix) Addressed a bug that could cause display issues for buffered grids at certain zoom levels.
  - (API) Addressed performance issue when querying Assets from large Collections by removing unnecessary grouping clauses.

1.2.17
-----

Changes:

  - (App) Added buffered views for Grids with poor performance when displaying very large Collection data.
  - (API) Adjustment to Metrics endpoints so that they serve data formerly returned from the statusStats projection.
  - (Fix) The two changes above comprise a hotfix addressing poor performance in some areas with very large Collections. 
  - (API) Compression enabled for API responses where appropriate.
  - (Tests) Adjusted STIGs used in tests to avoid collisions with standard benchmarkIds. 


1.2.16
-----

Changes:

  - (API/App) New Metrics Report replaces old Status Report; additional API endpoints added to support this feature.
  - (App) Various changes to UI for look/feel tuning.
  - (App) Local storage state provider added to preserve some user configuration of views across sessions.


1.2.15
-----

Changes:

  - (API/App) Auto-prune review history records using value specified in new Collection Setting. 
  - (API) hotfix: stig-asset update preserves existing mappings 
  - (API) Retry transactions on deadlock
  - (API/App/OAS) Remove special treatment for SCAP data, as all resultEngines are represented with equal prominence. 
  - (App) Limit service worker interceptions 


1.2.14
-----

Changes:

  - (App) Added a service worker to handle streaming downloads. 
  - (API) Added new endpoints to return datasets related to "unreviewed" rules for Assets. 
  - (API) Enhance request body for archive endpoints. 
  - (API) XCCDF export and parser changes
  - (OAS) Updates to OAS to better define acceptable requests. 
  - (API/OAS) Updates to pre-calculated statistics for STIG/Assets. Now includes totals for every possible result and status state, as well as totals for those states with "resultEngine" data.  


1.2.13
-----

Changes:

  - (UI) Hotfix addressing issue where CKL serializer was failing when parsing CKL with no root XML comment.


1.2.12
-----

Changes:

  - (API) Hotfix addressing issue #721: API is incorrectly storing and returning a JSON zero (0) instead of null for resultEngine. 


1.2.11
-----

Changes:

  - (API/App/OAS) Experimental streaming archive export of ckl files from Collection Management screen. 
  - (App) Easily create a new set of Asset-STIG assignments based off of a set of existing assignments. New filter behavior when selecting STIGs. 
  - (App) Added checkbox selection and CTRL-A shortcut options for selecting multiple grid items in several views. 
  - (API) New presentation for User grants includes Usernames and Display Names. Filtering now applies to Username and Display Name components, if present.
  - (API/App/OAS) Review Detail and Comment text fields are now limited to 32767 characters. 

1.2.10
-----

Changes:

  - (App) Refactored token handling for better Azure AD and Okta compatibility. Added new Envvars for configuration.
  - (App) Truncate the display of long Detail and Comment fields for increased performance and readability. Full text available when editing or by clicking "Full text" link.
  - (API) Updated SCAP map to reflect current differences between SCAP IDs and STIG IDs.  
  - (API/App/OAS) Updated checklist statistic calculations to account for new result Id options. Changed column name to "Other" to better reflect its contents. 
  - (API) Updated got dependency to 11.8.5

1.2.9
-----

Changes:

  - (App) Preview of Batch Edit feature in the Collection Review Workspace.
  - (App) Resolved an issue that could cause error pop-ups when tabs were closed. 
  - (App) Adjusted expected Eval STIG info elements.
  - (API) Updated dependencies (multer and express-openapi-validator) to resolve vulnerability found in one of their dependencies (dicer).
  - (API) Log response bodies for elevated requests.


1.2.8
-----

Changes:

  - (App) Added "What's New" pop-up feature
  - (App) Added "Dark Mode" preview feature
  - (App) Added Import Options to Collection Settings for granular control over the way Reviews imported from files are posted to the API. 
  - (API/OAS) Adjusted API and OAS to bring them into agreement.
  - (App) Added "Accept" button to Asset Review Workspace
  - (App) Updated fast-xml-parser to 4.0.7
  - (App) Created common Parser file that can be shared across the UI and stigman-watcher
  - (App) Updates to parser to support processing of Evaluate STIG comments, used to populate ResultEngine data. 

  - (DB) Includes a MySQL migration that:
    - Adds indexes to ``resultEngine`` JSON properties. 
    - Removes data in column ``resultEngine`` of ``review`` and ``review_history`` tables where it was automatically populated in previous migration.  

  **We recommend backing up your database before updating to any release with a database migration.**


Commits:

- 6e543c3d docs: Replaced "what's new" latin with more userbase-friendly English text, new pics, small documentation changes.
- 6bbc763c initial SM.WhatsNew
- 050baa41 dark-mode preview (#660)
- 009d1dca feat: control behavior of CKL/XCCDF imports (#659)
- fb7be174 fix: added schema "CollectionStatistics" for statistics property in the Collection(s)Projected response schema.  Resolves: #477 (#654)
- b96d7181 fix: further OAS/API reconciliation. (#650)
- 72397da4 fix: Client was looking for display, rather than displayName.  (#649)
- 1fa850da fix: Initial adjustments to OAS and API to bring the two into alignment. (#648)
- 03932e58 feat: accept button in asset review panel (#646)
- 2365895a deps: update client fast-xml-parser to 4.0.7 (#642)
- 8710da53 Update build.sh
- b53807ec workflow: checkout main for alpine workflow too

1.2.7
-----

Changes:

  - (API) Update dependency `minimist` to address a High severity vulnerability
  - (API/Tests) Review History endpoint fixes and new CI tests
  - (App) In the Collection/STIG Review checklist grid, the columns that count O, NF, NA, and NR were expanded to accommodate up to 4 digits. These columns remain fixed width and are not re-sizable by the user.
  - (App) In both the Asset/STIG Review and Collection/STIG Review checklist grids, the default visible columns were changed from "Group ID and Group Title" to "Group ID and Rule Title". This more closely reflects the observed preferences of many users.
  - (API) resultEngine property added to Review schema. This property is intended to hold data about automated sources of the Review Results. See the API Specification for more details. 

  - (DB) Includes a MySQL migration that:
    
    - Adds JSON column ``resultEngine`` to ``review`` and ``review_history`` tables. 
    - Where ``autoResult`` column is set to 1, sets value of resultEngine to  ``{type: "scap", product: "scc"}``

  **We recommend backing up your database before updating to any release with a database migration.**


Commits:

  - 9936c15 refactor: remove references to globalAccess and unneeded try/catch (#632)
  - 428784e feat: widen columns; default to groupId/ruleTitle (#640)
  - 99e6e17 feat: resultEngine property added to Review schema (#638)
  - 070b060 docs: include stub html directory (#639)
  - 62011d8 build: add doc build; build images on commit and tag (#637)
  - 4b2d0b9 mixed: Review History tests and fixes to structure and calculation dates  (#631)
  - a6b1c0c chore(deps): bump minimist from 1.2.5 to 1.2.6 in /api/source (#630)

1.2.6
-----

Changes:

  - (App) Rows in the Status and Finding report link to the corresponding Review tabs
  - (API/App) CKL filenames contain the STIG revision string
  - (App) Ensure the Label icon in the NavTree displays in all deployments

Commits:

  - 3ad3f21 fix: modify path to label.svg in NavTree (#626)
  - 17c4705 fix: provide specific revision string in suggested filename, in place of "latest" (#623)
  - ec8ebde feat: dblclick on a Status/Finding row opens the corresponding Review tab (#616)

1.2.5
-----
​
Changes:

  - (API/App) Release of new Asset Labelling feature. Tag Assets in a Collection with Labels 
  - (App) Navigation Tree filtering on Asset Labels. 
  - (App) Asset Labels are now displayed in various places in UI. 
  - (Docs) Documentation for new Asset Label feature available. See sections on the `Navigation Tree <https://stig-manager.readthedocs.io/en/latest/user-guide/user-guide.html#navigation-tree>`_ and `Collection Management - Labels <https://stig-manager.readthedocs.io/en/latest/user-guide/user-guide.html#labels-tab`_.
  - (App) Adjusted language used in Review Panel Attribution box for clarity.
  - (App) Restricted Collection modification options available in Application Management interface to better reflect overall application security approach. 
  - (App) Adjusted line spacing to loosen up grid views a little.

Commits:

- b662de4 feat: Collection labels (#605)
- 78b8db6 fix: remove listeners on destroy (#606)

1.2.4
-----

Changes:

- (API/App) Endpoint and UI for deployment-wide usage statistics
- (App) CKL export fixes
- (App) Changed incorrectly named column headers on the Collection Manage workspace
- (API/App) Require a compliance result (pass, fail, notapplicable) to submit a Review
- (Docs) Updates regarding "submit" status requirements
  
Commits:

- 8f0905f docs: updates regarding "submit" status requirements (#595)
- 86a9890 fix: require a compliance result to submit review (#594)
- b506920 fix: headers don't match API (#592)
- 0c7ecf5 fix: CKL export fails to include all rules (#591)
- 98025ce feat: endpoint and ui for /op/details (#570)

1.2.3
-----

Changes:

  - (App) Trim white space from exported CSV values
  - (API) Include request body when logging at level 4
  - (App) Corrected web app logic for XCCDF imports

Commits:

- a93f6fe fix: web app xccdf import logic (#582)
- 22cbfe7 feat: log request body when logLevel = 4 (#581)
- 4319979 feat: ExportButton trims values (#576)


1.2.2
-----
Changes:

- Fix a UI regresssion that incorrectly hides the "Accept" button and disables the "Reject" feature
- The experimental AppData feature now supports Review history items

Commits:

- fix: accept button incorrectly hidden (#571)
- feat: include review history in appdata export/import (#562)
- remove: CORS proxy for OIDC (#558)
- refactor: fetchStig/Scap logging (#557)
- chore: Build updates (#556) 
- doc: remove videos from source and build

1.2.1
-----
Changes:

- BREAKING API CHANGE: The OpenAPI schema for Collection was revised. ``Collection.workflow`` was removed. ``Collection.settings`` was introduced and is mandatory for POST/PUT requests.
- Resolved a bug where ``Collection.description`` was not being saved (#547)

Includes a MySQL migration that:

- Drops column ``collection.workflow``
- Adds column ``collection.settings`` as type ``JSON``
- Sets the value of column ``settings`` for each record in table ``collection`` based on the value of ``metadata.fieldSettings`` if it exists, and ``metadata.statusSettings`` if it exists. If those values do not exist, then the default value of settings is used.

  .. code-block:: json
    
    {
      "fields": {
        "detail": {
          "enabled": "findings",
          "required": "findings"
        },
        "comment": {
          "enabled": "always",
          "required": "always"
        }
      },
      "status": {
        "canAccept": true,
        "minAcceptGrant": 3,
        "resetCriteria": "result"
      }
    }

- Removes the keys ``fieldSettings`` and ``statusSettings`` from the value of column ``metadata`` for each record in table ``collection``

**We recommend backing up your database before updating to any release with a database migration.**

Commits: 

- 6622d39 test: collection settings; object creation (#550)
- 675e031 feat: adds Collection.settings (#548)
- fa55151 doc: synchronize build with source (#543)
- 9c071ff fix: add additional images to client dist (#544)

1.2.0
-----
Changes:

- structured logging output from the API as a JSON stream
- build script to generate a minimized client distrubution
- build script to generate signed binaries of the API for Windows and Linux
- updates to the CD workflows
- dependency updates which resolve recently reported security vulnerabilities
- minor bug fixes

Commits:

- 13e4d1a dev: api distribution build script (#541)
- 434e984 refactor: remove client from event path (#540)
- b1903c6 fix: register xtype for STIG revision grid (#539)
- bb374d1 fix: escape quotes in Welcome title and message (#538)
- 459ef3e refactor: JSON_EXTRACT() instead of JSON_VALUE() (#537)
- 19892dc chore: increment copyright year (#536)
- d93bb4d chore: update node modules (#535)
- 7fad835 dev: client distribution build script (#534)
- dff8a9e feat: JSON logging and supporting code (#530)
- 3ac29a5 docs:  updated Logging, Environment Variables, Setup and Deployment docs. (#524)

1.1.0
-----
Includes breaking changes to the OpenAPI definition that affect clients such as `STIG Manager Watcher <https://github.com/NUWCDIVNPT/stigman-watcher>`_. Some properties of the schemas for ``Review...`` and ``ReviewHistory...`` have been changed, renamed or removed:

- ``resultComment`` is renamed to ``detail``
- ``actionComment`` is renamed to ``comment``
- ``action`` is removed
- ``status`` value can be either a string or an object. See the definition for details.

Includes a MySQL migration that changes the schema for tables ``review`` and ``reviewHistory``. 

- The running time of the migration depends on the number of records in those tables. 
- The migration also drops the small, static table ``action``.
- We recommend backing up the database before updating to any release with a database migration. 

Commits:

- ui: styling tweaks (#517)
- docs: consolidated some redundant docs, added info about collection settings, updated screenshots (#514)
- feat: update UI labels (#513)
- feat: review status handling (#511)
  
1.0.42
------
- fix: CKL comments restored (#505)
- oas: Various OAS changes to enable better response validation (#500)
- fix: always sort Collection Review to top (#501)

1.0.41
------
- fix: filter grid on asset name (#498)
- feat: UI support for STIG/revision delete (#491)
- refactor: unhandled rejections (#490)
- doc: Additional documentation updates, links. (#489)
- doc: Added project security policy, security docs, docker trust public key, stigman sample .ckl (#486)
- feat: choice to export mono- or multi-STIG CKLs (#480)
- refactor: await _migrations table (#476)

1.0.40
------
- fix: allowReserved for office query param (#474)
- deps: rm connect,compression, request; update xlsx-template (#473)
- feat: STIG Library feature introduced (#472)
- refactor: ui rendering (#471)
- refactor: reduce web client smells (#470)
- feat: column filters (#469)
- chore: fictionalize appdata city (#468)
- chore: remove unused client dockerfile (#467)
- fix: encode office query param (#466)
- feat: userObject.display tries username or servicename (#463)

1.0.0-beta.39
-----------------------
This is the last release to have a `beta` designation. Several UI enhancements are introduced, including:

- `New names for the Review commentary fields <https://stig-manager.readthedocs.io/en/latest/user-guide/user-guide.html#review-panel>`_
- `New settings for Reviews in Collection Management <https://stig-manager.readthedocs.io/en/latest/user-guide/user-guide.html#collection-settings-tab>`_
- `Ability to display a custom image and text in the Home tab Welcome panel <https://stig-manager.readthedocs.io/en/latest/installation-and-setup/environment-variables.html#id3>`_

There is a database migration included in this release that moves the data in table stats_asset_stig to stig_asset_map.

- feat: Welcome message enhancements (#461)
- feat: experimental CORS proxy for OIDC (#460)
- docs: updated screenshots, added care and feeding, autoresult, and CORS sections, updated terminology, many other small fixes. (#462)
- feat: welcome widget icon/text can be customized (#458)
- feat: UI support for rejectedCount, minTs, maxTs (#456)
- feat: updated loading screen for the UI (#457)
- feat: statusStats with rejectCount, minTs, maxTs (#454)
- fix: query param inadvertently marked as path param in Asset/getChecklistByAsset (#453)
- feat: GET /op/definition endpoint with JSONPath (#452)
- feat: Web app updates (#442)
- feat: relaxed CKL revision checks by default (#450)
- deps: remove unused patch-package (#449)
- test: limit bootstrap wait to 45 seconds (#448)
- deps: updating jwks-rsa to 2.0.4 removes axios (#446)
- refactor: move stats to stig_asset_map (#431)
- refactor: reduce duplicated code for data migrations (#433)
- feat: adds new review-history endpoints (#417)

1.0.0-beta.38
-----------------------
- fix: don't sort for history projection (#419)
- doc: include build in Docker image and serve with express (#414)
- fix: setting stig-asset access was generating 404 incorrectly  (#416)
- fix: don't sort reviews to workaround MySQL bug (#411)
- feat: deleting a STIG updates related tables (#409)
- feat: UI keeps tokens refreshed (#408)

1.0.0-beta.37
-----------------------
- feat: support generic OIDC providers (#403)
- fix: cci param, added checks for projections to tests (#404)
- feat: Adds metadata handling for Assets and Collections (#396)
- feat: STIGMAN_DEV_RESPONSE_VALIDATION environment variable (#398)
- fix: access control checks for assets (#400)
- chore: update sample appdata (#394)
- fix: implement delete STIG revision (#383)
- feat: Removed global_access privilege (#386)
- feat: UI for asset transfers (#385)
- feat: switched OpenAPI validation/router library to express-openapi-validator (#382)
- feat: continue on corrupted member of STIG zip (#377)
- feat: continue on error when importing zips of STIGs (#376)
- feat: All users can access Collection Review (#375)
- fix: use promise interface for conn.query() (#372)
- fix: implement CCI endpoints (#363)
- fix: recalculate stats on Review delete (#367)
- feat: add name and email to User object (#369)
- fix: UI sends correct projections (#368)
- fix: implement GET /stigs/rules/{ruleId} (#354)

Introduced new envvars, which deprecate existing envvars in some cases:

- ``STIGMAN_OIDC_PROVIDER`` deprecates ``STIGMAN_API_AUTHORITY``
- ``STIGMAN_CLIENT_EXTRA_SCOPES`` is new
- ``STIGMAN_CLIENT_ID`` deprecates ``STIGMAN_CLIENT_KEYCLOAK_CLIENTID``
- ``STIGMAN_CLIENT_OIDC_PROVIDER`` deprecates ``STIGMAN_CLIENT_KEYCLOAK_AUTH`` and ``STIGMAN_CLIENT_KEYCLOAK_REALM``
- ``STIGMAN_JWT_PRIVILEGES_CLAIM`` deprecates ``STIGMAN_JWT_ROLES_CLAIM``
- ``STIGMAN_SWAGGER_OIDC_PROVIDER`` deprecates ``STIGMAN_SWAGGER_AUTHORITY``

1.0.0-beta.36
-----------------------
- fix: UI now handles missing vulnDiscussion (#361)
- doc: Fixed link to create new github issues (#358)

1.0.0-beta.35
-----------------------
- doc: document Attachment feature; reorganize with minor terminology changes. (#357)
- feat: Review metadata and attachments (#353)
- fix: implement MySQL deleteReviewByAssetRule method (#351)
- chore: remove CKL/SCAP import endpoint (#343)
- doc: Updates to contribution docs, node.js envvar setting (#339)
- fix: Format roles claim for optional chaining (#338)

There is a database migration included in this release that adds a metadata column to the review table with a default value of {}. No other changes are made to the schemas and no data is moved, modified, or deleted.


1.0.0-beta.34
-----------------------
- fix: Refactor Env.js/keycloak.json handling (#335)
- feat: SCAP benchmarkId Map (#329)
- feat: History -> Log, include current Review (#328)
- feat: Dynamically generate Env.js and keycloak.json (#327)
- feat: Verbose logging of AUTH bootstrap errors (#325)
- docs: contributing information updated (#326)
- build(deps): bump urllib3 from 1.26.4 to 1.26.5 in /docs (#321)
- docs: Updates to project Contributing docs (#318)
- chore: Matched workflow name and job name
- feat: gave Iron Bank its own workflow file so it can be run independently (#315)

1.0.0-beta.33
-----------------------
- doc: relative link to video was wrong for top-level index.rst file (#311)
- doc: updates to docs and tests relating to Not Reviewed functionality. Workflow change for new Test Collection folder. (#308)
- feat: Accept all XCCDF result values (#307)

1.0.0-beta.32
-----------------------
- fix: Throttle requests for Submit All (#306)
- docs: follow code.mil guidance on license.md file (#301)
- build(deps): bump hosted-git-info from 2.8.8 to 2.8.9 in /api/source (#302)
- fix: Check for collectionId in event handlers (#299)
- build(deps): bump handlebars from 4.7.6 to 4.7.7 in /api/source (#296)
- build(deps): bump lodash from 4.17.19 to 4.17.21 in /api/source (#297)
- fix: Asset endpoints: test coverage, implementation (#295)

1.0.0-beta.31
-----------------------
- fix #275: handle rule-result without check (#290)
- feat: Drag from Review History (#288)
- fix #145: Review vetting for all users (#285)
- feat: Endpoint updates (#284)
- docs: Added default_group to prevent guid generation, removed doctrees, added a bit of info to Contributing doc. (#281)
- chore: remove obsolete docker dir (#278)
- fix #276: remove reference to database 'stigman'

1.0.0-beta.30
-----------------------
- fix #270: ROLE element default value 'None' (#272)
- fix #266: sanitize exported filenames (#273)
- ironbank => development sign+image

1.0.0-beta.29
-----------------------
- fix #256: CKL site/instance handling; UI refactor (#268)

1.0.0-beta.28
-----------------------
- fix #264: Display feedback for rejected reviews (#265)
- fix: Filter members only on .xml extension  (#260)
- fix: New/Delete => Assign/Unassign (#261)
- fix: SET NAME to utf8mb4 encoding (#262)
- feat: format roles claim with bracket notation and optional chaining (#190)
- fix: cast userId as char (#249)
- fix: handle property chains with hyphens (#257)
- fix: create date is not ISO8601 UTC (#189)
- fix: response schema for /opt/configuration (#147)
- fix: Attach => Assign STIG (#118)
- fix: log servicename if present (#198)

1.0.0-beta.27
-----------------------
Migrates MySQL
Migration notes included in #251 

- feat: Ext.LoadMask looks for store.smMaskDelay (#254)
- fix: batch import continues on error, refreshes grids (#252)
- fix: increased length of asset name,ip,mac,fqdn and allow more nulls  (#251)

1.0.0-beta.26
-----------------------
- fix: sticky bit for world-writable dirs created by npm (#245)
- feat: mercury-medium color is more blue (#243)
- feat: Tooltips for Review labels and headers (#240) (#242)
- doc: updates regarding ckl -> stigman field mappings, clients folder when running from source (#241)
- build(deps): bump urllib3 from 1.26.3 to 1.26.4 in /docs (#238)
- feat: Manage Assets -> multi-delete (#232), columns (#236)

1.0.0-beta.25
-----------------------
- chore: remove unused oracledb dependency (#229)
- Multiple fix and features (#228)
- fix: fetch STIG/SCAP if configured at bootstrap (#227)

1.0.0-beta.24
-----------------------
- Multiple fixes and features (#225)
- fix: Exports on multiple reports (#224)
- doc: Added a little more about .ckl and data handling (#223)
- build(deps): bump y18n from 3.2.1 to 3.2.2 in /api/source
- fix: reduce deadlock potential (#216)

1.0.0-beta.23
-----------------------
- fix: remove hard-coded reference to schema (#211)
- feat: UI shows collectionId (#210)
- feat: progress bar styling (#209)
- Common tasks elaboration, other edits (#208)
- feat: case-sensitive collation for benchmarkId in MySQL (#206)
- feat: name-match params and duplicate handling (#204)
- doc: Added some documentation about new .ckl archive export feature. (#203)
- adjust path to docker readme (#196)

1.0.0-beta.22
-----------------------
- fix: Improved output when importing STIG XML (#192)
- fix: case-insensitive filename matching (#192)
- feat: Collection export management (#169)
- docs: Build documentation with Sphinx (#188)

1.0.0-beta.21
-----------------------

- fix: Set Ext.Layer z-index default = 9000 (#185)

1.0.0-beta.20
------------------
- fix: Log username for unauthorized requests (#178)
- feat: File uploads use memory storage (#180)

1.0.0-beta.19
---------------
- feat: Export Collection-STIG CKL archive (#176)
- fix: inline row editors (#167) (#174)

1.0.0-beta.18
--------------------
- feat: Preview tabs for workspaces (#172)

1.0.0-beta.17
----------------------
- fix: Reviews for non-current ruleIds (#155)
- fix: Saving unchanged Review updates timestamp (#153)
- fix: increase test coverage (#151)

1.0.0-beta.16
-----------------------
- feat: Asset-STIG CKL import UI enhancements (#86) (#143)
- fix: GET /collections/{collectionId}/poam fail with 500 (#141) (#142)
- fix: Implement submit all from Asset-STIG UI (#88)
- feat: Iron Bank base image in CD workflow (#139)
- feat: HEALTHCHECK and FROM argument (#108)
- feat: Support older MySQL syntax and check minimum version (PR #137)
- fix: access is set for lvl1 users only (#121)
- fix: Make note of accessLevel requirements (#102)
- fix: Remove unused Findings projections (#101)

1.0.0-beta.15
-----------------------
- feat: check MySQL version during startup (#136)
- fix: Support older MySQL syntax for now (#135)
- fix: access is set for lvl1 users only (#121)
- fix: Make note of accessLevel requirements (#102)
- fix: Remove unused Findings projections (#101)

1.0.0-beta.14
-------------------------
- fix: Remove standard feedback widget (#120)
- more info about workflow, possible configurations, and default db port update (#127)
- Merge PR #119 from cd-rite
- Added commented-out test for Issue #113 (#115)
- API testing README (#114)

1.0.0-beta.13
------------------------
- fix: API issues #97 #98 (#111)
- fix: Tab stays open on Collection Delete (#92)
- fix: Individual Findings not listing STIG (#96)
- fix: Delete Grant is always active (#81)

1.0.0-beta.12
-------------------------
- Merge pull request #93
- Remove typeCast handling for JSON (#62)
- fix: UI Import results completion message (#58)
- fix: collection review filter (#64)
- HTML entities in CKL are not decoded (#63)
- Update jwks-rsa to 1.12.1(#74)

1.0.0-beta.11
---------------------
- Experimental appdata example (#66)

1.0.0-beta.10
------------------------
- Bump ini from 1.3.5 to 1.3.8 in /api/source (#60)
- Action Comments do not import if there is no Action (#61)

1.0.0-beta.9
------------------------
- Provide guidance for non-localhost browsers (#54)
- Client CKL/SCAP import less verbose (#55)
- (fix) UI: Metadata has malformed History property
- Comment out unimplemented endpoints

1.0.0-beta.8
-----------------------
- (fix) #47 ungranted reviews for lvl1 (#48)
- Update import_realm.json
- redirects include HTTPS and remove MQTT
- (fix) Empty string scope not failing #42
- Added more comprehensive testing, altered workflow for efficiency (#43)

1.0.0-beta.7
-------------------
- (fix) stigGrant projection #40

1.0.0-beta.6
--------------------
- ovalCount based on ruleId instead of benchmarkId

1.0.0-beta.5
------------------------
- Migration of v_current_rev to support draft STIGs

1.0.0-beta.4
----------------------
- BUG: "All checks" drop down filter doesn't work (#32)
- Additional collection review updates
- Version in package.json
- Handle concurrent Ext.Ajax requests that delete pub.headers

1.0.0-beta.3
-----------------
Fixes:
- UI: Collection->Reports->Findings workspace failed to open
- API: Issue #29 max json body and upload envvars
- UI: Closing message box was confirming action
- UI: Import STIG message box mistitled
- UI: Call updateToken() before direct fetch/xhr

1.0.0-beta.2
-------------------
Fixed GitHub Issue #27. STIG checklist imports were critically affected by a regression introduced with beta.1

1.0.0-beta.1
----------------------
Numerous enhancements and bug fixes, including token handling and better concurrency. The project is ready for non-production deployments and pilots to demonstrate suitability for first production release.

1.0.0-beta
-------------------

This is the initial beta release of STIG Manager





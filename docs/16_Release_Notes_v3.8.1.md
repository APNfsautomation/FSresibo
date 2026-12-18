# FSResibo v3.8.1 — Production Release Candidate

Prepared 2026-12-15 (PHT). **NOT RELEASED.** Product Owner directed preparation for v3.8.1 production release. Production deployment, live schema migration and backup verification remain gated. This document supersedes older runbook topology assumptions for this release.

## Patch notes (v3.7.1 → v3.8.1)

### v3.8.0 — Receipt Encoding search and advanced filters (Issue #62 / PR #63)
- Added Encoding search for store, invoice number, TIN and receipt number (store address also searchable through existing shared matching logic).
- Added collapsible Show/Hide Filter Options, collapsed by default.
- Filter by Store, receipt date start/end, minimum/maximum amount, Expense Account and all 41 Classification of Expense options.
- Show matching receipt counts and active-filter counts, validate inconsistent date/amount ranges, and clear search/filters. Clear Filters resets the amount compartment to All without changing Available/Consumed/All.
- Keep an actively edited receipt visible temporarily outside matching criteria, with an explanatory indicator. Preserve receipt order, numbering, saved and unsaved values, optimization candidate pool, manual selection and export scope.
- Clear search/filter state on logout/account change. No new Encoding sorting or Monthly Filing changes.
- Product Owner explicitly deferred feature-specific formal browser acceptance until monitored production use (Issue #62 comment). **Not claimed as UAT PASS.**

### v3.8.1 — Receipt On Hold (Issue #64 / PR #65)
- Put a saved Available receipt On Hold while awaiting approval; Release Hold restores eligibility. Save unsaved changes first; drafts cannot be held.
- Held receipts remain editable, visible and included in Available count/total, but are ineligible for Best Match, Manual Selection, Select Shown and export. Holding a selected receipt removes it and invalidates stale optimization results as appropriate.
- Add Approval status filter (All receipts / On Hold / Not On Hold).
- Introduce optimistic concurrency checks, snapshot/preflight hold checks and atomic exact-set database consumption; reject held, wrong-owner, missing or already Consumed sets rather than partially consuming.
- Database guard rejects attempts to consume a held receipt even when a single update also clears the hold flag. Existing records default to not held.
- Product Owner reported functional PASS.

### Visual refinements (PRs #66, #67, #68)
- Optimization: fixed date alignment by placing Selected, On Hold and Consumed indicators in a stable status column.
- Encoding: fixed amount alignment with reserved amount/status tracks at desktop and phone breakpoints.
- Encoding: replaced long summary badges with compact Consumed, On Hold, Unsaved and Outside Range/Filters indicators. Tooltips describe their status on hover, focus and tap; labels distinguish new unsaved receipts, unsaved edits and outside filters/range. Multiple icons display horizontally. Detailed action labels and the workspace-wide unsaved count remain unchanged.
- Product Owner accepted the alignment and compact icon changes. Separate mobile/device/assistive-technology acceptance is not claimed.

### Compatibility and scope
- No changes to Monthly Filing lifecycle/export, Quick Optimizer, standard Expense Detailed Report workbook mapping, dependencies or Auth settings.
- No Receipt Transfer, batch grouping, OCR improvements, official accounting template or Encoding sorting in this release.

## Exact source and preflight
- Production baseline: `e1a02287ab709f7ad3345e93340f163164517b00`, v3.7.1.
- Accepted UAT source: `727536b0ee9e5b331cce4156156d5e3f35f38963`, deployed version `3.8.1-uat+727536b`. Last exact feature-head CI: 1,100 passed, 0 failed, 0 skipped (run 43629613556). Source UAT branch verified unchanged since that merge. Release branch changes only stable version metadata at runtime; release-only identity tests and documentation snapshots are aligned with that version. Initial PR-to-main CI found three stale version/documentation assertions (1,097 of 1,100 passed); corrected the assertions and historical snapshot headers without changing feature behavior or weakening coverage. Fresh exact-head CI is required.
- Production comparison: UAT source 27 commits ahead, 0 behind; production Supabase browser config byte-identical. Fresh PR-to-main tests and exact-head review required.
- Production database read-only preflight on 2026-12-15: healthy; migration 005 recorded; `is_on_hold` and consume RPC absent. Migration 006 required. Aggregate inventory obtained, **not a backup**; repeat immediately before cutover in restricted administrator inventory.
- Isolated UAT project currently reports INACTIVE and a migration-list request timed out. Previous UAT evidence remains recorded; current hosted verification is blocked until UAT is active. Do not restore or modify UAT automatically.
- Current production Pages source could not be independently read through the available GitHub connector. Verify actual source is `main` and correct deployment destination before merge.

## Production gates and rollback
1. Review exact release PR head and require passing fresh `node-tests` targeting protected main. No merge on a failed or unknown check.
2. Reconfirm UAT migration/compatibility evidence, production Pages source, Auth signup policy and owner/RLS boundaries. Record any specifically accepted deferrals; no live signup or other write probe without explicit authorization.
3. Take a fresh production backup covering data and schema/RLS/auth recovery as appropriate; record method, timestamp, inventory and verified restore evidence in restricted administrator storage. Do not export private backup data into GitHub or chat. **No migration or production merge before verified backup.**
4. Obtain explicit authorization for the exact production SQL migration `supabase/migrations/006_add_receipt_on_hold.sql`, production destination and release head. Apply migration before publishing client code; verify column default/non-null, constraint, trigger, exact-set INVOKER RPC, grants, unchanged RLS and preservation of existing records. Use read-only checks and rolled-back synthetic tests only if separately authorized.
5. Merge approved release PR through protection and verify the Pages deployment matches the merge commit and displays 3.8.1. Confirm production configuration, sign-in, safe smoke checks of Encoding, Hold, Optimization and export. Track deferred filter acceptance in monitored production, including unsaved edits and optimizer invariance. No unapproved mutations to real data.
6. If rollback is needed, prefer a reviewed application revert and retain the additive schema unless a separate schema rollback is justified. Old v3.7.1 does not understand Hold: it may try to export held receipts, and the database guard can refuse consumption after workbook download. Assess held records before restoring old code; do not silently clear holds, drop new data, or restore an older backup over live records.
7. Known residual: workbook generation/download happens before database consumption. Atomic consumption prevents partial Consumed rows but cannot retract an already generated workbook if the database rejects the operation. Warn and recheck before retrying.

**Release status: pending.** These are candidate patch notes, not a claim of production deployment.

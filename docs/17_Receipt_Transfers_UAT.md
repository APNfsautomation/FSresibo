# Receipt Transfer • v3.9.0 UAT

Use two confirmed UAT accounts in separate browser profiles. Use disposable UAT receipts only. Production is outside this change.

1. On account A, save two receipts. Leave an unrelated draft and a held receipt. In Optimization, try Manual Selection and Best Match separately. Confirm Transfer uses exactly the selected rows, including filtered-out selections. Held, Consumed, missing, duplicate, unsaved and stale rows are ineligible. The limit is 100 per batch. Blank amounts are identified separately.
2. Check the preview and total. Try your own email and an incorrect password. No invitation should be sent. Use B's exact confirmed email and A's password. Verify A stays signed in. No workbook is downloaded and no receipt is marked Consumed.
3. While pending, verify both accounts cannot edit, delete, export or consume the reserved rows. A sees the transfer under Transfers and B gets an in-app notice on sign-in or within 20 seconds in an active tab. Use Refresh in Transfers for an immediate check.
4. On B, expand the batch to check the sender, amount, date, store and invoice. Accept and confirm. Under My Receipts, verify each original appears only once, Available with a Transferred badge. A retains a read-only snapshot. Edit a received receipt on B and check that A's history does not change.
5. Repeat with Decline and Cancel transfer. All originals should return to A without duplicates, preserving earlier transfer provenance. Race Cancel and Accept in different browsers. Exactly one decision should succeed.
6. Verify unrelated drafts, Excel export, Monthly Filing, dark theme, keyboard controls and phone display. Sign out and switch users with the dialog open. No receipt information or password should carry over.

## Implementation and verification

Migration 007 keeps transfer data in a private schema. A restrictive RLS policy hides pending receipts, including from older clients. The public RPC uses invoker rights. Its one private privileged implementation verifies session identity, participant role, a one-use password login after a two-minute challenge, and the entire selection under row locks. A separate non-persistent Auth client signs out locally after the send attempt. The password goes only to Supabase Auth. Sending and resolving are atomic. Transfers never copy a receipt or mark it Consumed. History stores participant emails and a snapshot of the store, date, invoice, amount and receipt ID. Acceptance transfers the whole record. Pending batches remain reserved until a decision. Notifications are in-app only.

The server checks are reproducible with tests/receiptTransfers.rollback.sql in an isolated administrator UAT session. They create temporary identities, sessions and receipts inside a rolled-back transaction. They do not exercise real password entry. Browser acceptance with two real UAT users remains separate from automated evidence.

For rollback, resolve pending batches first. Preserve history and ownership. Never silently release pending rows, drop the schema or copy production data into UAT.

# Studio interface • UAT checklist

Test the UAT site using disposable receipts. Confirm the UAT build suffix at sign-in and under Account on desktop or Menu on mobile. Compare a wide screen and a phone, in light and dark mode.

- Use the desktop navigation, phone menu, browser history and receipt tabs. Confirm the current workspace and account remain correct. Check Theme and Log out.
- In Encoding, expand Show Filter Options. Apply a filter, collapse Hide Filter Options and verify that the active count and filtered results persist. Clear the filter and check the count.
- In Quick Optimizer, expand Bulk paste. Append three amounts on separate lines and verify the exact values. Collapse and reopen with Enter and Space.
- In Optimization, check Receipts to pull and Calculation details after Best Match. In Manual Selection, filter out a selected receipt. Confirm it stays in the total and can be removed from the desktop panel or phone Review drawer.
- Check both Export Excel and Transfer against the same selection. Follow the [transfer checklist](17_Receipt_Transfers_UAT.md) for actual two-account acceptance, rejection and cancellation. Verify the Inbox, Sent and History tabs and that sign-out clears the selection.
- In Monthly Filing, expand More actions and close it again. Opening the menu must not clear any receipts.

This is a frontend-only change. The comparison switcher and sample services are excluded from UAT. Browser checks using fixtures do not establish live account acceptance.

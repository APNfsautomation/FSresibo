// Dates use Philippine time. UAT is the final source merge, production is the release merge.
export const releases = [
  ['3.9.0', 'Receipt transfers and Studio', '19 Dec 2026', '19 Dec 2026', [
    'Send up to 100 saved receipts from Best Match or Manual Selection. Verify your password and check the recipient’s name and email before sending.',
    'Use Transfer Center to review incoming receipts, track sent batches and view history. Pending receipts stay reserved. Acceptance moves ownership and leaves the sender a read-only record. Declining or canceling returns the receipts.',
    'Find the Transferred badge after the store name. Filter by receipt source or sender in Encoding and Optimization. Select shown respects filters. Best Match still considers all eligible receipts.',
    'Studio connects Encoding and Optimization, simplifies Review & Arrange and moves shortcuts into tooltips. Look for compact controls in Quick Optimizer and Monthly Filing.',
    'See your signed-in email and a greeting in different languages. Edit your display name from your account menu. Open Patch notes to revisit earlier updates.'
  ]],
  ['3.8.1', 'On Hold and receipt status', '15 Nov 2026', '18 Dec 2026', [
    'Put receipts on hold while waiting for approval. Release the hold to make them eligible for selection and optimization again.',
    'Filter by approval status. Compact status icons and tooltips keep amounts aligned in receipt lists.'
  ]],
  ['3.8.0', 'Encoding search and filters', '13 Nov 2026', '18 Dec 2026 with 3.8.1', [
    'Search by store, address, invoice, TIN or receipt number. Expand Filter Options to narrow results by date, amount, account or expense classification.',
    'Check matching totals and active filter counts, spot invalid ranges and clear filters without changing saved receipts. Formal acceptance was deferred to production monitoring.'
  ]],
  ['3.7.1', 'Complete expense details during review', '5 Nov 2026', '6 Nov 2026', [
    'Fill missing expense details inside Review & Arrange for Best Match, Manual Selection and Monthly Filing, even for a single receipt.',
    'Check export readiness and use Save Details & Export to save changed fields in the chosen order. Cancel discards unsaved review edits and keeps earlier saves.'
  ]],
  ['3.7.0', 'Expense reporting and filing', '4 Nov 2026', '4 Nov 2026', [
    'Choose an Expense Account and Classification of Expense. Save unfinished receipts and complete the selected set before export.',
    'Arrange Monthly Filing receipts to match paper copies. Excel exports use the Expense Detailed Report with corrected date and invoice formatting.',
    'TIN formatting is automatic. Monthly Filing adds a save indicator, sticky controls and shortcuts for adding and saving receipts.'
  ]]
];

export function installPatchNotes() {
  const dialog = document.querySelector('#patchNotes');
  const list = dialog.querySelector('section');
  for (const [version, title, uat, production, changes] of releases) {
    const part = document.createElement('details');
    const heading = document.createElement('summary');
    heading.textContent = 'v' + version + ' · ' + title;
    const dates = document.createElement('p');
    dates.textContent = 'UAT build · ' + uat + '   /   Production · ' + production;
    const bullets = document.createElement('ul');
    for (const change of changes) {
      const item = document.createElement('li');
      item.textContent = change;
      bullets.append(item);
    }
    part.append(heading, dates, bullets);
    list.append(part);
  }
  const key = 'fsresibo.patchNotesSeen';
  const buttons = document.querySelectorAll('.patchLink');
  const mark = unread => buttons.forEach(button => button.classList.toggle('unread', unread));
  try { mark(localStorage.getItem(key) !== releases[0][0]); } catch {}
  buttons.forEach(button => button.addEventListener('click', () => {
    list.firstElementChild.open = true;
    list.scrollTop = 0;
    dialog.showModal();
    mark(false);
    try { localStorage.setItem(key, releases[0][0]); } catch {}
  }));
  dialog.addEventListener('keydown', event => event.stopPropagation());
}

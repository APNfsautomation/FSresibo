import { installTablistKeyboard } from './tablistKeyboard.js';
import { trackTextEntry } from './textEntryFocus.js';
import { attachOptionCombobox } from './optionCombobox.js';
import { attachTinFormatter } from './tinInput.js';
import { formatTinForDisplay } from '../domain/tinFormat.js';
import { classificationOptions, expenseAccountOptions, expenseExportProblems, expenseFieldLabels, expenseProblemMessage } from '../domain/expenseClassification.js';
import { parseMoneyAmount } from '../domain/moneyAmount.js';
import { changedWorkbookFields } from '../domain/exportArrangement.js';
import { philippineDateStamp } from '../domain/exportDate.js';
import { deduplicateDirectoryCandidates, persistedStoreFingerprint, postSaveDirectoryDecision, resolveSharedContributionCandidate } from '../domain/sharedStoreProfiles.js';

export const monthlyFilingEditableFields = Object.freeze(['store', 'address', 'tin', 'vat', 'amount', 'receiptDate', 'invoice', 'expenseAccount', 'classification']);
export const monthlyFilingProfileSnapshot = profile => ({ sharedStoreId: profile.id, store: profile.storeName, address: profile.address || '', tin: profile.tin || '', vat: profile.vat || '' });
export const clearsSharedStoreAssociation = (before, after) => ['store', 'address', 'tin'].some(key => String(before[key] || '').trim() !== String(after[key] || '').trim());
export const isBlankUnsavedMonthlyFilingRecord = record => !record.dbId && monthlyFilingEditableFields.every(key => !String(record[key] || '').trim());
export const monthlyFilingIsReadOnly = receipt => receipt.status === 'archived';
export const monthlyFilingActiveExportCount = records => records.filter(record => record.status === 'active' && !isBlankUnsavedMonthlyFilingRecord(record)).length;
export const monthlyFilingTabCounts = records => ({ active: monthlyFilingActiveExportCount(records), archived: records.filter(record => record.dbId && record.status === 'archived').length });
export const monthlyFilingRecordsForTab = (records, tab) => records.filter(record => tab === 'archived' ? record.dbId && record.status === 'archived' : record.status === 'active');
export const reconcileArchivedMonthlyFilingDeletion = (records, deletedIds) => {
  const deleted = new Set(deletedIds);
  return records.filter(record => !deleted.has(record.dbId));
};
export const monthlyFilingLocalEditableFields = Object.freeze(['store', 'address', 'tin', 'vat', 'amount', 'receiptDate', 'invoice', 'expenseAccount', 'classification', 'sharedStoreId', 'persistedStoreFingerprint']);
export const reconcileMonthlyFilingReload = (localRecords, reloadedRecords) => {
  const localActive = new Map(localRecords.filter(record => record.dbId && record.status === 'active').map(record => [record.dbId, record]));
  const drafts = localRecords.filter(record => !record.dbId && record.status === 'active');
  return [
    ...reloadedRecords.map(record => {
      const local = localActive.get(record.dbId);
      if (!local || record.status !== 'active') return record;
      return { ...record, ...Object.fromEntries(monthlyFilingLocalEditableFields.map(key => [key, local[key] ?? record[key] ?? ''])) };
    }),
    ...drafts
  ];
};
export const activeMonthlyFilingSnapshot = records => records.filter(record => record.dbId && record.status === 'active').map(record => ({ ...record }));
export const monthlyFilingExportFilename = (date = new Date()) => `fsresibo-monthly-filing-${philippineDateStamp(date)}.xlsx`;
export const synchronizeMonthlyFilingRow = (row, saved) => {
  row.dataset.monthlyId = saved.dbId;
  row.dataset.sharedStoreId = saved.sharedStoreId || '';
  row.dataset.status = saved.status;
};
export function createMonthlyFilingLifecycleState() {
  let pending = false;
  let archiveUncertain = false;
  return {
    beginExport: () => { if (pending || archiveUncertain) return false; pending = true; return true; },
    finishExport: () => { pending = false; },
    markArchiveUncertain: () => { archiveUncertain = true; },
    clearArchiveUncertain: () => { archiveUncertain = false; },
    exportBlocked: () => pending || archiveUncertain,
    clearBlocked: () => pending || archiveUncertain
  };
}
export function createMonthlyFilingMutationState() {
  let operation = '';
  return {
    begin: next => { if (operation) return false; operation = next; return true; },
    permitsInternalExportSave: () => operation === 'export',
    pending: () => Boolean(operation),
    current: () => operation,
    finish: () => { operation = ''; }
  };
}
// validate: expense check BEFORE the review (the review is skipped when it reports problems). validateAfter: the same kind of check on the confirmed records, after the
// review; Monthly Filing uses this one (Issue #58), so a receipt without its expense fields can still be reviewed, and completed there, but is never exported or archived.
export async function runMonthlyFilingExport({ save, snapshot, generateWorkbook, archive, validate = () => [], validateAfter = () => [], arrange = async saved => saved }) {
  if (!await save()) return { state: 'save-failed' };
  let records = snapshot();
  if (!records.length) return { state: 'empty' };
  const problems = validate(records);
  if (problems.length) return { state: 'expense-missing', problems, records };
  // The user may put the saved receipts in the order of their paper copies. Only the ORDER may change: the confirmed list must hold exactly the saved receipts.
  const arranged = await arrange(records);
  if (!arranged) return { state: 'cancelled', records };
  const saved = new Set(records.map(record => record.dbId));
  if (arranged.length !== records.length || new Set(arranged.map(record => record.dbId)).size !== records.length || arranged.some(record => !saved.has(record.dbId))) return { state: 'arrange-invalid', records };
  const afterProblems = validateAfter(arranged, records);
  if (afterProblems.length) return { state: 'expense-missing', problems: afterProblems, records: arranged };
  records = arranged;
  try { generateWorkbook(records); } catch (error) { return { state: 'generation-failed', error }; }
  try { return { state: 'archived', records, archived: await archive(records.map(record => record.dbId)) }; }
  catch (error) { return { state: 'archive-failed', records, error }; }
}
export async function persistMonthlyFilingRows(rows, persistRow) {
  const saved = [];
  for (const row of rows) { try { saved.push(await persistRow(row)); } catch (error) { return { saved, error }; } }
  return { saved, error: undefined };
}
// Presentation-only record state. Receipts are identified by database id when they have one and by a client-side draft key while unsaved,
// never by array position, so expansion, labels and unsaved markers follow the right receipt across re-renders, saves and deletions.
export const monthlyFilingSignature = record => monthlyFilingEditableFields.map(key => String(record[key] ?? '')).join('\u0001');
export function createMonthlyFilingViewState() {
  const draftKeys = new WeakMap(); const expanded = new Set(); const baselines = new Map(); const savedCents = new Map();
  let draftSequence = 0;
  const keyOf = record => {
    if (record.dbId) return `db:${record.dbId}`;
    if (!draftKeys.has(record)) draftKeys.set(record, `draft:${++draftSequence}`);
    return draftKeys.get(record);
  };
  const move = (from, to) => {
    if (from === to) return;
    if (expanded.delete(from)) expanded.add(to);
  };
  return {
    keyOf,
    isExpanded: record => expanded.has(keyOf(record)),
    setExpanded: (record, open) => { if (open) expanded.add(keyOf(record)); else expanded.delete(keyOf(record)); },
    // A record object was replaced by an edited copy or by the saved version: the receipt keeps its identity and its state.
    replace: (previous, next) => { const from = keyOf(previous); if (!next.dbId) draftKeys.set(next, from); move(from, keyOf(next)); },
    markPersisted: record => { if (record.dbId && record.status === 'active') { baselines.set(keyOf(record), monthlyFilingSignature(record)); savedCents.set(keyOf(record), monthlyFilingSavedCents(record)); } },
    markPersistedIfNew: record => { if (record.dbId && record.status === 'active' && !baselines.has(keyOf(record))) { baselines.set(keyOf(record), monthlyFilingSignature(record)); savedCents.set(keyOf(record), monthlyFilingSavedCents(record)); } },
    // The amount last persisted for a saved Active receipt (exact centavos), for the Saved Total.
    savedCentsOf: record => savedCents.get(keyOf(record)),
    // 'new' = a not-yet-saved receipt with content; 'edited' = a saved Active receipt that differs from what was last persisted; Archived is never dirty.
    dirtyState: record => {
      if (record.status !== 'active') return 'clean';
      if (!record.dbId) return isBlankUnsavedMonthlyFilingRecord(record) ? 'clean' : 'new';
      return baselines.get(keyOf(record)) === undefined || baselines.get(keyOf(record)) === monthlyFilingSignature(record) ? 'clean' : 'edited';
    },
    forget: record => { const key = keyOf(record); expanded.delete(key); baselines.delete(key); savedCents.delete(key); }
  };
}
const pesoWhole = new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 });
// Exact formatting from integer centavos (no floating-point arithmetic is involved in the figure itself).
export const formatMonthlyFilingCents = cents => `₱${pesoWhole.format(Math.floor(cents / 100))}.${String(cents % 100).padStart(2, '0')}`;
// Typed amount state through the CP10-C0 parser: 'valid' (exact centavos), 'blank' or 'invalid' (never treated as zero).
export const monthlyFilingAmountState = value => { const parsed = parseMoneyAmount(value); return parsed.blank ? { kind: 'blank' } : parsed.valid ? { kind: 'valid', cents: parsed.cents } : { kind: 'invalid', message: parsed.message, reason: parsed.reason }; };
export const monthlyFilingAmountText = value => { const state = monthlyFilingAmountState(value); return state.kind === 'valid' ? formatMonthlyFilingCents(state.cents) : state.kind === 'blank' ? 'No amount' : 'Invalid amount'; };
const monthlyFilingSavedCents = record => { const state = monthlyFilingAmountState(record.amount); return state.kind === 'valid' ? state.cents : 0; };
// Item No. each Active receipt has in the export: its position among the non-blank Active records, in the same order as activeMonthlyFilingSnapshot().
// Blank placeholders and Archived receipts have no number. This is display-only: identity stays with view.keyOf.
export const monthlyFilingExportNumbers = records => {
  const numbers = new Map(); let position = 0;
  records.forEach(record => { if (record.status === 'active' && !isBlankUnsavedMonthlyFilingRecord(record)) numbers.set(record, ++position); });
  return numbers;
};
export const monthlyFilingArchivedLabel = archivedAt => {
  const date = archivedAt ? new Date(archivedAt) : undefined;
  return date && !Number.isNaN(date.getTime()) ? `Archived · ${date.toLocaleDateString('en-PH', { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Archived';
};
export const monthlyFilingReceiptLabel = (record, number) => monthlyFilingIsReadOnly(record) ? monthlyFilingArchivedLabel(record.archivedAt) : number ? `Receipt ${number}` : 'New receipt';
// Active Total: exact centavos over the meaningful Active receipts. Any invalid amount makes the total unavailable (no partial figure); blank amounts add nothing and are counted.
export function summarizeActiveMonthlyFiling(records, { savedCentsOf = () => undefined, isDirty = () => false } = {}) {
  const numbers = monthlyFilingExportNumbers(records);
  let workingCents = 0; let savedCents = 0; let withoutAmount = 0; let hasUnsaved = false; const invalid = [];
  numbers.forEach((number, record) => {
    const amount = monthlyFilingAmountState(record.amount);
    if (amount.kind === 'invalid') invalid.push(number); else if (amount.kind === 'valid') workingCents += amount.cents; else withoutAmount += 1;
    if (record.dbId) savedCents += savedCentsOf(record) ?? 0;
    if (isDirty(record)) hasUnsaved = true;
  });
  return { count: numbers.size, workingCents, savedCents, withoutAmount, invalid, hasUnsaved, available: invalid.length === 0 };
}
export const monthlyFilingTotalText = summary => {
  if (!summary.count) return { main: '', detail: '', available: true };
  if (!summary.available) return { main: 'Active Total unavailable', detail: summary.invalid.length === 1 ? `Receipt ${summary.invalid[0]} has an invalid amount` : `Receipts ${summary.invalid.join(', ')} have invalid amounts`, available: false };
  const detail = [`${summary.count} receipt${summary.count === 1 ? '' : 's'}${summary.withoutAmount ? ` · ${summary.withoutAmount} without amount` : ''}`];
  if (summary.hasUnsaved) detail.push('Includes unsaved changes', `Saved Total: ${formatMonthlyFilingCents(summary.savedCents)}`);
  return { main: `Active Total: ${formatMonthlyFilingCents(summary.workingCents)}`, detail: detail.join(' · '), available: true };
};
// Total of the amounts in an export snapshot (the authoritative saved records); null if any amount is not a valid money value.
export const monthlyFilingSnapshotTotalCents = records => { let total = 0; for (const record of records) { const amount = monthlyFilingAmountState(record.amount); if (amount.kind === 'invalid') return null; if (amount.kind === 'valid') total += amount.cents; } return total; };
// Visible save state (Issue #50). 'saved' is only ever the result of a save the database confirmed; a failed save stays visible until a save succeeds, and an edit
// after a save is "Unsaved changes" again. Presentation only: which receipts are dirty is decided by the view state, not here.
export const monthlyFilingSaveState = ({ status = 'idle', saving = false, dirtyCount = 0 } = {}) => {
  if (saving) return { key: 'saving', text: 'Saving…' };
  if (status === 'failed') return { key: 'failed', text: 'Save failed' };
  if (dirtyCount > 0) return { key: 'unsaved', text: 'Unsaved changes' };
  if (status === 'saved') return { key: 'saved', text: 'Saved' };
  return { key: 'idle', text: '' };
};
// Ctrl+Enter = Add, Ctrl+S = Save. Returns 'add' | 'save' | '' for a keydown, ignoring every other modifier combination, IME composition and a missing key.
export const monthlyFilingShortcut = event => {
  if (!event?.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing || event.keyCode === 229) return '';
  const key = String(event.key ?? '').toLowerCase();
  return key === 'enter' ? 'add' : key === 's' ? 'save' : '';
};
export const monthlyFilingDirtyLabel = state => state === 'new' ? 'New, unsaved' : state === 'edited' ? 'Unsaved changes' : '';
export const monthlyFilingSummaryName = ({ number, store, amountText, date, archived, dirty }) =>
  [archived ? 'Archived monthly receipt' : number ? `Monthly receipt ${number}` : 'New monthly receipt', store, amountText, date || 'no date', archived ? 'archived' : '', monthlyFilingDirtyLabel(dirty).toLowerCase()].filter(Boolean).join(', ');
export const matchingDirectoryEntries = (entries, candidate) => {
  const key = persistedStoreFingerprint(candidate);
  return entries.filter(entry => entry.decision?.candidate && persistedStoreFingerprint(entry.decision.candidate) === key);
};
// Aggregates Company Directory outcomes by type: failures first (every distinct reason is kept), then ambiguous, contributed, already-existing and declined.
// { saved: false } omits the leading "Monthly Filing saved." (used when appended to an export message that already reports success).
export const directoryOutcomeFeedback = (outcomes, { saved = true } = {}) => {
  const byType = type => outcomes.filter(outcome => outcome.type === type);
  const stores = n => `${n} store${n === 1 ? '' : 's'}`; const were = n => n === 1 ? 'was' : 'were';
  const reasons = list => [...new Set(list.map(outcome => String(outcome.reason || '').trim().replace(/[.\s]+$/, '')).filter(Boolean))];
  const parts = [];
  const failed = byType('directory-failed'); if (failed.length) parts.push(`${stores(failed.length)} could not be added to the Company Directory${reasons(failed).length ? `: ${reasons(failed).join('; ')}` : ''}.`);
  const association = byType('association-failed'); if (association.length) parts.push(`The Company Directory association could not be recorded for ${association.length} receipt${association.length === 1 ? '' : 's'}${reasons(association).length ? `: ${reasons(association).join('; ')}` : ''}.`);
  const ambiguous = byType('ambiguous'); if (ambiguous.length) parts.push(`${stores(ambiguous.length)} ${ambiguous.length === 1 ? 'matches' : 'match'} multiple Company profiles; add more identifying information before adding ${ambiguous.length === 1 ? 'it' : 'them'} to the directory.`);
  const contributed = byType('contributed'); if (contributed.length) parts.push(`${stores(contributed.length)} ${were(contributed.length)} added to the Company Directory.`);
  const existing = byType('duplicate-reused'); if (existing.length) parts.push(`${stores(existing.length)} ${were(existing.length)} already in the Company Directory.`);
  const declined = byType('declined'); if (declined.length) parts.push(`${stores(declined.length)} ${were(declined.length)} kept only in Monthly Filing.`);
  return parts.length ? [saved && 'Monthly Filing saved.', ...parts].filter(Boolean).join(' ') : '';
};

// Thrown inside an operation whose session has ended; every catch treats it (and any other late error of an ended session) as inert.
class MonthlyFilingSessionEnded extends Error {}

export function createMonthlyFilingUi({ elements, monthlyFilingService, sharedStoreService, downloadExpenseDetailedReport, confirmAction = async () => false, exportReview = null }) {
  let saveStatus = 'idle'; let records = []; let profiles = []; let lastDirectoryFeedback = ''; let lastDirectoryDetail = ''; let activeTab = 'active'; let view = createMonthlyFilingViewState(); let contentSequence = 0;
  // Session isolation (Issue #27). Everything an asynchronous operation may touch after an await belongs to a SESSION: the signed-in user, the busy flag and the
  // mutation and export-lifecycle guards. loadForUser() and clearForLogout() each replace the session, so a request that belongs to an earlier session (an earlier
  // account, or the same account signed in again) is stale: it applies nothing, says nothing, prompts nothing, sends nothing further, and its finally block can only
  // release the guards of its own, already discarded, session. The next account therefore starts with fresh, free guards even if the old request never finishes.
  // A request already sent to the database cannot be recalled: its server-side effect stays owner-scoped by RLS, and only its on-screen effect is suppressed here.
  let sessionSequence = 0;
  const newSession = user => ({ id: ++sessionSequence, user, loading: false, lifecycle: createMonthlyFilingLifecycleState(), mutations: createMonthlyFilingMutationState() });
  let session = newSession(undefined);
  const isStale = owner => owner !== session;
  const endIfStale = owner => { if (isStale(owner)) throw new MonthlyFilingSessionEnded(); };
  const feedback = text => { elements.feedback.textContent = text || ''; };
  const activeRecords = () => activeMonthlyFilingSnapshot(records);
  const values = row => Object.fromEntries(monthlyFilingEditableFields.map(key => [key, row.querySelector(`.monthly-${key}`).value]));
  const synchronizeActiveRow = row => {
    const index = Number(row.dataset.recordIndex);
    if (!Number.isInteger(index) || !records[index] || row.dataset.status !== 'active') return;
    const previous = records[index];
    records[index] = { ...previous, ...values(row), sharedStoreId: row.dataset.sharedStoreId || '', persistedStoreFingerprint: row.dataset.persistedStoreFingerprint || '' };
    view.replace(previous, records[index]);
  };
  const synchronizeVisibleActiveDrafts = () => [...elements.list.children].filter(row => row.matches('.monthly-card') && row.dataset.status === 'active').forEach(synchronizeActiveRow);
  const updateTabControls = () => {
    const counts = monthlyFilingTabCounts(records);
    elements.activeTab.textContent = `Active (${counts.active})`; elements.archivedTab.textContent = `Archived (${counts.archived})`;
    elements.activeTab.setAttribute('aria-selected', String(activeTab === 'active')); elements.archivedTab.setAttribute('aria-selected', String(activeTab === 'archived'));
    elements.activeTab.tabIndex = activeTab === 'active' ? 0 : -1; elements.archivedTab.tabIndex = activeTab === 'archived' ? 0 : -1;
    elements.activeActions.hidden = activeTab !== 'active'; elements.exportHelper.hidden = activeTab !== 'active'; elements.archivedActions.hidden = activeTab !== 'archived';
  };
  const monthlyCards = () => [...elements.list.children].filter(row => row.matches?.('.monthly-card'));
  const exportNumbers = () => monthlyFilingExportNumbers(records);
  const refreshRowPresentation = (row, numbers = exportNumbers()) => {
    const record = records[Number(row.dataset.recordIndex)];
    if (!record) return;
    const dirty = view.dirtyState(record); const archived = monthlyFilingIsReadOnly(record);
    const store = String(record.store || '').trim() || 'Store not set'; const amount = monthlyFilingAmountState(record.amount); const amountText = monthlyFilingAmountText(record.amount);
    const open = view.isExpanded(record); const number = numbers.get(record); const label = monthlyFilingDirtyLabel(dirty); const receiptLabel = monthlyFilingReceiptLabel(record, number);
    row.classList.toggle('is-unsaved', dirty !== 'clean'); row.classList.toggle('is-collapsed', !open);
    row.querySelector('.monthly-receipt-id').textContent = receiptLabel;
    // An invalid amount is flagged beside the Amount field itself (summaries are not visible on wide screens), never shown as money.
    const invalidAmount = amount.kind === 'invalid' && !archived; const amountInput = row.querySelector('.monthly-amount'); const amountError = row.querySelector('.monthly-amount-error');
    row.classList.toggle('has-invalid-amount', invalidAmount);
    if (invalidAmount) { amountInput.setAttribute('aria-invalid', 'true'); if (amountError.id) amountInput.setAttribute('aria-describedby', amountError.id); } else { amountInput.removeAttribute('aria-invalid'); amountInput.removeAttribute('aria-describedby'); }
    amountError.hidden = !invalidAmount; amountError.textContent = invalidAmount ? `Invalid amount. ${amount.reason}` : '';
    const unsaved = row.querySelector('.monthly-unsaved'); unsaved.textContent = label; unsaved.hidden = !label;
    const summary = row.querySelector('.monthly-summary');
    summary.querySelector('.monthly-summary-id').textContent = receiptLabel;
    summary.querySelector('.monthly-summary-store').textContent = store; summary.querySelector('.monthly-summary-store').title = store;
    summary.querySelector('.monthly-summary-amount').textContent = amountText; summary.querySelector('.monthly-summary-amount').classList.toggle('is-invalid', amount.kind === 'invalid');
    summary.querySelector('.monthly-summary-date').textContent = record.receiptDate || 'No date';
    const flags = summary.querySelector('.monthly-summary-flags'); flags.replaceChildren(...[archived && 'Archived', invalidAmount && 'Invalid amount', label].filter(Boolean).map(text => { const flag = document.createElement('span'); flag.className = 'monthly-flag'; flag.textContent = text; return flag; }));
    summary.setAttribute('aria-expanded', String(open));
    summary.setAttribute('aria-label', monthlyFilingSummaryName({ number, store, amountText, date: record.receiptDate, archived, dirty }));
  };
  const activeTotalSummary = () => summarizeActiveMonthlyFiling(records, { savedCentsOf: record => view.savedCentsOf(record), isDirty: record => view.dirtyState(record) !== 'clean' });
  const refreshPresentation = () => {
    const numbers = exportNumbers();
    monthlyCards().forEach(row => refreshRowPresentation(row, numbers));
    if (elements.activeTotal) {
      const text = monthlyFilingTotalText(activeTotalSummary());
      elements.activeTotal.hidden = !text.main; elements.activeTotal.classList.toggle('is-unavailable', !text.available);
      elements.activeTotalMain.textContent = text.main; elements.activeTotalDetail.textContent = text.detail;
    }
    if (elements.saveState) {
      const state = monthlyFilingSaveState({ status: saveStatus, saving: session.loading, dirtyCount: records.filter(record => view.dirtyState(record) !== 'clean').length });
      elements.saveState.hidden = !state.text; elements.saveState.textContent = state.text; elements.saveState.dataset.state = state.key;
    }
    if (elements.unsavedNote) {
      const count = records.filter(record => view.dirtyState(record) !== 'clean').length;
      elements.unsavedNote.hidden = count === 0; elements.unsavedNote.textContent = count ? `${count} unsaved ${count === 1 ? 'receipt' : 'receipts'}` : '';
    }
  };
  // A deferred focus/scroll belongs to the session that scheduled it: it never moves focus in the next account's screen.
  const afterRender = callback => { const owner = session; (globalThis.requestAnimationFrame ?? (task => setTimeout(task, 0)))(() => { if (!isStale(owner)) callback(); }); };
  const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const isShown = element => Boolean(element) && (typeof element.getClientRects !== 'function' || element.getClientRects().length > 0);
  // Focus a field of a receipt after a re-render. The receipt is expanded first; if its field is still not shown (collapsed card), its summary takes focus instead.
  const focusReceipt = (record, selector = '.monthly-store') => afterRender(() => {
    const key = view.keyOf(record); const row = monthlyCards().find(card => card.dataset.recordKey === key);
    if (!row) return;
    row.scrollIntoView?.({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    const field = row.querySelector(selector);
    (isShown(field) ? field : row.querySelector('.monthly-summary'))?.focus({ preventScroll: true });
  });
  const updateActions = () => { const counts = monthlyFilingTabCounts(records); const blocked = session.mutations.pending(); elements.save.disabled = blocked || counts.active === 0; elements.add.disabled = blocked; elements.exportActive.disabled = blocked || session.lifecycle.exportBlocked() || counts.active === 0; elements.clearArchived.disabled = blocked || session.lifecycle.clearBlocked() || counts.archived === 0; elements.clearAll.disabled = blocked || session.lifecycle.clearBlocked() || records.length === 0; updateTabControls(); refreshPresentation(); };
  const setRecord = (index, saved, fingerprint) => {
    const previous = records[index];
    records[index] = { ...saved, persistedStoreFingerprint: fingerprint ?? previous?.persistedStoreFingerprint ?? '' };
    if (previous) view.replace(previous, records[index]);
    view.markPersisted(records[index]);
  };
  const reloadSharedStores = async owner => { const loaded = await sharedStoreService.listActiveSharedStores(); endIfStale(owner); profiles = loaded; return profiles; };
  const candidateMessage = candidate => {
    const details = [candidate.address && `Address: ${candidate.address}`, candidate.tin && `TIN: ${candidate.tin}`].filter(Boolean);
    return `“${candidate.storeName}” is not currently in the Company Directory. Adding it will make its store details available to other users.${details.length ? ` ${details.join(' · ')}` : ''}`;
  };
  const render = () => {
    elements.list.replaceChildren(); updateActions();
    const visibleRecords = monthlyFilingRecordsForTab(records, activeTab);
    if (!visibleRecords.length) { const empty = document.createElement('p'); empty.className = 'monthly-empty'; empty.textContent = activeTab === 'active' ? 'No Active Monthly Filing receipts yet. Add one to begin.' : 'No Archived Monthly Filing receipts.'; elements.list.append(empty); return; }
    visibleRecords.forEach(record => {
      const recordIndex = records.indexOf(record);
      const row = elements.template.content.firstElementChild.cloneNode(true);
      row.dataset.recordKey = view.keyOf(record);
      const content = row.querySelector('.receipt-content'); content.id = `monthly-card-content-${++contentSequence}`;
      row.querySelector('.monthly-summary').setAttribute('aria-controls', content.id);
      row.querySelector('.monthly-amount-error').id = `monthly-amount-error-${contentSequence}`;
      row.querySelector('.monthly-summary').addEventListener('click', () => { const current = records[Number(row.dataset.recordIndex)]; if (!current) return; view.setExpanded(current, !view.isExpanded(current)); refreshRowPresentation(row); });
      row.dataset.recordIndex = String(recordIndex);
      const currentRecord = () => records[Number(row.dataset.recordIndex)] ?? record; row.dataset.monthlyId = record.dbId || ''; row.dataset.sharedStoreId = record.sharedStoreId || ''; row.dataset.status = record.status; row.dataset.persistedStoreFingerprint = record.persistedStoreFingerprint || '';
      Object.entries(record).forEach(([key, value]) => { const field = row.querySelector(`.monthly-${key}`); if (field) field.value = value ?? ''; });
      const archived = monthlyFilingIsReadOnly(record);
      row.querySelector('.monthly-status').textContent = archived ? 'Archived' : 'Active'; row.querySelector('.monthly-status').hidden = !archived;
      attachTinFormatter(row.querySelector('.monthly-tin')); // registered before the field's sync listeners below, so they see the formatted value
      attachOptionCombobox({ input: row.querySelector('.monthly-expenseAccount'), list: row.querySelector('.monthly-expenseAccount-options'), options: expenseAccountOptions, label: expenseFieldLabels.expenseAccount });
      attachOptionCombobox({ input: row.querySelector('.monthly-classification'), list: row.querySelector('.monthly-classification-options'), options: classificationOptions, label: expenseFieldLabels.classification });
      row.querySelectorAll('input, select').forEach(field => { field.disabled = archived; });
      row.querySelector('.monthly-delete').hidden = archived;
      const returnButton = row.querySelector('.monthly-return-active'); returnButton.hidden = !archived;
      returnButton.addEventListener('click', async event => {
        const owner = session; const record = currentRecord(); const recordIndex = Number(row.dataset.recordIndex);
        if (!archived || owner.lifecycle.clearBlocked() || !owner.mutations.begin('return-to-active')) return;
        updateActions();
        try {
          if (!await confirmAction({ title: 'Return receipt to Active?', message: 'This receipt will become editable again and will be included in the next Monthly Filing export.', confirmLabel: 'Return to Active', cancelLabel: 'Cancel', trigger: event.currentTarget })) return;
          endIfStale(owner);
          const returned = await monthlyFilingService.returnMonthlyFilingReceiptToActive(record.dbId);
          endIfStale(owner);
          setRecord(recordIndex, returned); view.setExpanded(records[recordIndex], true); activeTab = 'active'; render(); focusReceipt(records[recordIndex]); feedback('Monthly Filing receipt returned to Active.');
        } catch (error) { if (isStale(owner)) return; feedback(`Could not return receipt to Active: ${error.message}`); } finally { owner.mutations.finish(); if (!isStale(owner)) updateActions(); }
      });
      const store = row.querySelector('.monthly-store'); const suggestions = row.querySelector('.monthly-suggestions');
      const showSuggestions = () => {
        const query = store.value.trim().toLowerCase(); suggestions.replaceChildren();
        if (!query || archived) return suggestions.hidden = true;
        profiles.filter(profile => profile.storeName.toLowerCase().includes(query)).slice(0, 6).forEach(profile => { const option = document.createElement('button'); option.type = 'button'; option.textContent = [profile.storeName, profile.address, profile.tin].filter(Boolean).join(' · '); option.addEventListener('click', () => { const snapshot = monthlyFilingProfileSnapshot(profile); Object.entries(snapshot).forEach(([key, value]) => { if (key === 'sharedStoreId') row.dataset.sharedStoreId = value; else row.querySelector(`.monthly-${key}`).value = key === 'tin' ? formatTinForDisplay(value) : value; }); synchronizeActiveRow(row); updateActions(); suggestions.hidden = true; }); suggestions.append(option); });
        suggestions.hidden = !suggestions.children.length;
      };
      store.addEventListener('input', showSuggestions);
      ['store', 'address', 'tin'].forEach(key => row.querySelector(`.monthly-${key}`).addEventListener('input', () => { if (row.dataset.sharedStoreId) row.dataset.sharedStoreId = ''; }));
      row.querySelectorAll('input, select').forEach(field => { const sync = () => { synchronizeActiveRow(row); updateActions(); }; field.addEventListener('input', sync); field.addEventListener('change', sync); });
      row.querySelector('.monthly-delete').addEventListener('click', async event => {
        const owner = session; const record = currentRecord(); const recordIndex = Number(row.dataset.recordIndex);
        if (archived) return;
        if (!owner.mutations.begin('delete')) return;
        updateActions();
        try {
          const position = monthlyCards().indexOf(row);
          if (!record.dbId) { view.forget(records[recordIndex]); records.splice(recordIndex, 1); render(); restoreListFocus(position); feedback('Unsaved Monthly Filing receipt removed.'); return; }
          if (!await confirmAction({ title: 'Delete Monthly Filing receipt?', message: 'This removes this receipt from Monthly Filing only.', confirmLabel: 'Delete Receipt', cancelLabel: 'Cancel', danger: true, trigger: event.currentTarget })) return;
          endIfStale(owner);
          await monthlyFilingService.deleteMonthlyFilingReceipt(record.dbId); endIfStale(owner); view.forget(record); records = records.filter(item => item.dbId !== record.dbId); render(); restoreListFocus(position); feedback('Monthly Filing receipt deleted.');
        } catch (error) { if (isStale(owner)) return; feedback(`Could not delete Monthly Filing receipt: ${error.message}`); } finally { owner.mutations.finish(); if (!isStale(owner)) updateActions(); }
      });
      elements.list.append(row);
    });
    updateActions();
  };
  // After a delete the focused button is gone: focus the receipt now in that position (summary on phones, Store on wide screens), else the Add button.
  const restoreListFocus = position => afterRender(() => {
    const cards = monthlyCards(); const next = cards[Math.min(Math.max(position, 0), cards.length - 1)];
    const target = next ? (isShown(next.querySelector('.monthly-store')) ? next.querySelector('.monthly-store') : next.querySelector('.monthly-summary')) : [elements.add, elements.activeTab].find(element => element && !element.disabled);
    target?.focus({ preventScroll: true });
  });
  const associateEntry = async (owner, entry, profile) => {
    if (isStale(owner) || !profile?.id || entry.saved.sharedStoreId === profile.id) return undefined;
    try {
      const associated = await monthlyFilingService.associateMonthlyFilingSharedStore(entry.saved.dbId, profile.id);
      endIfStale(owner);
      entry.saved = associated; setRecord(entry.recordIndex, associated, entry.fingerprint); if (entry.row) synchronizeMonthlyFilingRow(entry.row, associated);
    } catch (error) { if (isStale(owner)) return undefined; return { type: 'association-failed', reason: error.message }; }
  };
  const associateMatchingEntries = async (owner, entries, candidate, profile) => {
    const outcomes = [];
    for (const entry of matchingDirectoryEntries(entries, candidate)) {
      if (isStale(owner)) break;
      const outcome = await associateEntry(owner, entry, profile);
      if (outcome) outcomes.push(outcome);
    }
    return outcomes;
  };
  // Returns the outcomes so far as soon as the session ends: a stale prompt is never shown, a stale contribution is never sent, and nothing is applied.
  const processDirectoryDecisions = async (owner, entries) => {
    const outcomes = [];
    for (const entry of entries) {
      if (isStale(owner)) return outcomes;
      entry.decision = postSaveDirectoryDecision({ values: entry.receipt, previousFingerprint: entry.previousFingerprint, profiles });
      entry.fingerprint = entry.decision.fingerprint;
      if (entry.row) entry.row.dataset.persistedStoreFingerprint = entry.fingerprint;
      records[entry.recordIndex].persistedStoreFingerprint = entry.fingerprint;
      if (entry.decision.status === 'existing') {
        const outcome = await associateEntry(owner, entry, entry.decision.profile);
        if (isStale(owner)) return outcomes;
        if (outcome) outcomes.push(outcome);
      }
    }
    for (const decision of deduplicateDirectoryCandidates(entries.map(entry => entry.decision).filter(decision => decision.status === 'new' || decision.status === 'ambiguous'))) {
      if (isStale(owner)) return outcomes;
      if (decision.status === 'ambiguous') { outcomes.push({ type: 'ambiguous' }); continue; }
      const confirmed = await confirmAction({ title: 'Add store to Company Directory?', message: candidateMessage(decision.candidate), confirmLabel: 'Add to Company Directory', cancelLabel: 'Keep only in Monthly Filing', trigger: elements.save });
      if (isStale(owner)) return outcomes;
      if (!confirmed) { outcomes.push({ type: 'declined' }); continue; }
      try {
        const profile = await sharedStoreService.contributeSharedStore(decision.candidate, owner.user.id);
        endIfStale(owner);
        await reloadSharedStores(owner);
        outcomes.push({ type: 'contributed' },...await associateMatchingEntries(owner, entries, decision.candidate, profile));
      } catch (error) {
        if (isStale(owner)) return outcomes;
        if (error?.name === 'SharedStoreDuplicateError') {
          try {
            await reloadSharedStores(owner);
            const resolved = resolveSharedContributionCandidate(decision.candidate, profiles);
            if (resolved.status === 'existing') outcomes.push(...await associateMatchingEntries(owner, entries, decision.candidate, resolved.profile));
            outcomes.push({ type: 'duplicate-reused' });
          } catch { if (isStale(owner)) return outcomes; outcomes.push({ type: 'directory-failed', reason: 'the Company Directory changed; refresh before trying this store again' }); }
        } else outcomes.push({ type: 'directory-failed', reason: error.message });
      }
    }
    return outcomes;
  };
  const add = () => {
    synchronizeVisibleActiveDrafts();
    let record = records.find(candidate => candidate.status === 'active' && isBlankUnsavedMonthlyFilingRecord(candidate));
    if (!record) { record = { dbId: '', sharedStoreId: '', store: '', address: '', tin: '', vat: '', amount: '', receiptDate: '', invoice: '', status: 'active', persistedStoreFingerprint: '' }; records.push(record); }
    view.setExpanded(record, true);
    render(); focusReceipt(record);
  };
  // owner: the session the save belongs to. An export passes its own, so a save started by an ended export session can never run for the next account.
  const save = async ({ successFeedback = true, fromExport = false, session: owner = session } = {}) => {
    if (isStale(owner) || owner.loading || !owner.user || (owner.lifecycle.exportBlocked() && !fromExport) || (fromExport ? !owner.mutations.permitsInternalExportSave() : !owner.mutations.begin('save'))) return false;
    owner.loading = true; elements.save.disabled = true; refreshPresentation();
    try {
      synchronizeVisibleActiveDrafts();
      const rowsByIndex = new Map([...elements.list.children].filter(row => row.matches('.monthly-card')).map(row => [Number(row.dataset.recordIndex), row]));
      const pending = records.map((record, recordIndex) => ({ record, recordIndex, row: rowsByIndex.get(recordIndex) })).filter(({ record }) => record.status === 'active' && !isBlankUnsavedMonthlyFilingRecord(record));
      // Validate every amount before anything is persisted: a malformed non-blank amount is never saved, exported or archived.
      const invalid = pending.map(entry => ({ entry, parsed: parseMoneyAmount(entry.record.amount) })).find(({ parsed }) => parsed.valid === false);
      if (invalid) {
        view.setExpanded(invalid.entry.record, true); refreshPresentation(); focusReceipt(invalid.entry.record, '.monthly-amount');
        throw new Error(`Monthly receipt ${exportNumbers().get(invalid.entry.record)}${String(invalid.entry.record.store || '').trim() ? ` (${String(invalid.entry.record.store).trim()})` : ''}: ${invalid.parsed.message} Nothing was saved; correct the amount and try again.`);
      }
      const { saved, error } = await persistMonthlyFilingRows(pending, async entry => {
        endIfStale(owner); // never dispatch a further write for an ended session
        const { record, recordIndex, row } = entry; const receipt = { ...record }; const previousFingerprint = record.persistedStoreFingerprint || '';
        const stored = record.dbId ? await monthlyFilingService.updateMonthlyFilingReceipt(record.dbId, receipt, owner.user.id) : await monthlyFilingService.createMonthlyFilingReceipt(receipt, owner.user.id);
        endIfStale(owner); // the answer belongs to an ended session: it must not touch the next account's records
        setRecord(recordIndex, stored, previousFingerprint);
        if (row) { synchronizeMonthlyFilingRow(row, stored); row.dataset.recordKey = view.keyOf(records[recordIndex]); }
        return { row, recordIndex, receipt, previousFingerprint, saved: stored };
      });
      endIfStale(owner);
      if (error) throw error;
      const directoryOutcomes = await processDirectoryDecisions(owner, saved); endIfStale(owner); lastDirectoryFeedback = directoryOutcomeFeedback(directoryOutcomes); lastDirectoryDetail = directoryOutcomeFeedback(directoryOutcomes, { saved: false });
      saveStatus = 'saved'; render(); if (successFeedback) feedback(lastDirectoryFeedback || 'Monthly Filing changes saved.'); return true;
    } catch (error) { if (isStale(owner)) return false; saveStatus = 'failed'; feedback(`Could not save Monthly Filing changes: ${error.message}`); return false; } finally { owner.loading = false; if (!fromExport) owner.mutations.finish(); if (!isStale(owner)) updateActions(); }
  };
  // Totals come from the exact snapshot that was exported (database-returned amounts), never from the screen.
  const exportedTotalText = records => { const cents = monthlyFilingSnapshotTotalCents(records); return cents === null ? '' : ` (Total: ${formatMonthlyFilingCents(cents)})`; };
  const exportedTotalNote = (records, label) => { const cents = monthlyFilingSnapshotTotalCents(records); return cents === null ? '' : ` ${label}: ${formatMonthlyFilingCents(cents)}.`; };
  // Issue #58: a missing Expense Account / Classification of Expense no longer stops the export before its review. Both are completed inside Review & Arrange and
  // saved there with a targeted write; runMonthlyFilingExport still refuses to generate a workbook or archive anything while any receipt of the exact set lacks one.
  const joinNames = names => names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
  const exportActive = async event => {
    const owner = session;
    if (!owner.lifecycle.beginExport()) return;
    if (!owner.mutations.begin('export')) { owner.lifecycle.finishExport(); return; }
    updateActions();
    try {
    synchronizeVisibleActiveDrafts();
    const count = monthlyFilingActiveExportCount(records);
    if (!count) return feedback('There are no Active Monthly Filing receipts to export.');
    const before = activeTotalSummary(); const totalNote = before.available ? ` Active Total: ${formatMonthlyFilingCents(before.workingCents)}.` : '';
    lastDirectoryFeedback = ''; lastDirectoryDetail = '';
    const reviewPrompt=globalThis.document?.documentElement?.classList?.contains?.('studio') ? {
      title:'Review active receipts?',
      message:`Save the current changes to ${count} active receipt${count===1?'':'s'} before review.${totalNote} The receipts stay active until you export.`,
      confirmLabel:'Review & arrange',cancelLabel:'Cancel',trigger:event.currentTarget
    } : { title: 'Export Active Monthly Filing receipts?', message: `This will generate the Expense Detailed Report for all ${count} currently Active Monthly Filing receipt${count === 1 ? '' : 's'}.${totalNote} Unsaved changes are saved first. After the workbook is generated successfully, those receipts will be Archived and become read-only.`, confirmLabel: 'Export & Archive', cancelLabel: 'Cancel', trigger: event.currentTarget };
    if (!await confirmAction(reviewPrompt)) return;
    if (isStale(owner)) return;
    // Why the review ended without a workbook when it was not the user's Cancel (a conflict, or a receipt that is gone): said instead of the cancel message.
    let stopMessage = '';
    // Review & Arrange "Save Details & Export" (Issue #58). Runs inside the dialog after every receipt is complete: saves ONLY the changed expense fields (each guarded by
    // status and the receipt's last known update time), reads every reviewed receipt back, and hands the verified records, in the confirmed order, to the export.
    // A failed write keeps the dialog open; a conflict or a receipt that changed, was archived or deleted elsewhere ends the review with nothing exported.
    const commitExpenseDetails = async ({ order, edits, records: reviewed }) => {
      const stopped = { ok: false, close: true };
      if (isStale(owner)) return stopped;
      const labels = new Map(reviewed.map((record, index) => [record.dbId, `Receipt ${index + 1}`]));
      const latest = new Map(reviewed.map(record => [record.dbId, record])); // the newest values this session knows for each receipt
      const savedIds = [];
      const savedNote = () => savedIds.length ? ` ${joinNames(savedIds.map(id => labels.get(id)))} ${savedIds.length === 1 ? 'was' : 'were'} already saved and stay${savedIds.length === 1 ? 's' : ''} saved.` : '';
      const stopWith = text => { stopMessage = `${text}${savedNote()} Nothing was exported or archived. Refresh Monthly Filing to see the current receipts, then export again.`; render(); return stopped; };
      const keepOpen = text => { render(); return { ok: false, message: `${text}${savedNote()} Nothing was exported or archived.`, records: [...latest.values()], savedIds: [...savedIds] }; };
      for (const [id, values] of edits) {
        let stored;
        try { stored = await monthlyFilingService.updateMonthlyFilingExpenseFields(id, values, latest.get(id).updatedAt); }
        catch (error) {
          if (isStale(owner)) return stopped;
          if (error?.code === 'RECEIPT_CONFLICT') return stopWith(`${labels.get(id)} was changed, archived or deleted in another session, so its details were not saved.`);
          return keepOpen(`Could not save the details of ${labels.get(id)}: ${error?.message || 'Unknown error'}.`);
        }
        if (isStale(owner)) return stopped;
        const index = records.findIndex(record => record.dbId === id);
        if (index >= 0) setRecord(index, stored);
        latest.set(id, stored); savedIds.push(id);
      }
      let fresh;
      try { fresh = await monthlyFilingService.loadMonthlyFilingReceiptsByIds(order); }
      catch (error) { if (isStale(owner)) return stopped; return keepOpen(`The saved receipts could not be read back and verified: ${error?.message || 'Unknown error'}.`); }
      if (isStale(owner)) return stopped;
      const freshById = new Map(fresh.map(record => [record.dbId, record]));
      const gone = order.filter(id => !freshById.has(id)); const notActive = order.filter(id => freshById.has(id) && freshById.get(id).status !== 'active');
      if (gone.length) return stopWith(`${joinNames(gone.map(id => labels.get(id)))} no longer ${gone.length === 1 ? 'exists' : 'exist'} in Monthly Filing.`);
      if (notActive.length) return stopWith(`${joinNames(notActive.map(id => labels.get(id)))} ${notActive.length === 1 ? 'is' : 'are'} no longer Active.`);
      const unconfirmed = [...edits.keys()].filter(id => freshById.get(id).expenseAccount !== edits.get(id).expenseAccount || freshById.get(id).classification !== edits.get(id).classification);
      if (unconfirmed.length) return stopWith(`The saved details of ${joinNames(unconfirmed.map(id => labels.get(id)))} could not be confirmed in the database.`);
      // Any other difference from what this session last knew (amount, store, date, expense fields, update time) means another session changed the receipt.
      const changed = order.filter(id => changedWorkbookFields(latest.get(id), freshById.get(id)).length);
      if (changed.length) return stopWith(`${joinNames(changed.map(id => labels.get(id)))} changed in another session while this review was open.`);
      return { ok: true, records: order.map(id => freshById.get(id)) };
    };
    // Each step re-checks the session: after an account change no workbook is generated, no archive is requested, and nothing is applied or said.
    const result = await runMonthlyFilingExport({ save: () => save({ successFeedback: false, fromExport: true, session: owner }), snapshot: () => isStale(owner) ? [] : activeRecords(), validateAfter: (confirmed, original) => { const numbers = new Map(original.map((record, index) => [record.dbId, index + 1])); return expenseExportProblems(confirmed.map(record => ({ label: `Receipt ${numbers.get(record.dbId)}`, receipt: record }))); }, arrange: async saved => (exportReview && !isStale(owner)) ? (async () => { const ordered = await exportReview.review(saved, { trigger: event.currentTarget, commit: commitExpenseDetails }); return isStale(owner) ? null : ordered; })() : saved, generateWorkbook: snapshot => { endIfStale(owner); downloadExpenseDetailedReport(snapshot, monthlyFilingExportFilename()); }, archive: ids => { endIfStale(owner); return monthlyFilingService.archiveMonthlyFilingReceipts(ids); } });
    if (isStale(owner)) return;
    if (result.state === 'save-failed') return;
    if (result.state === 'cancelled') { render(); return feedback(stopMessage || 'Export cancelled. Changes saved before the review stay saved; expense details chosen in the review were discarded. Nothing was exported or archived.'); }
    if (result.state === 'arrange-invalid') return feedback('The export order could not be confirmed, so nothing was exported or archived.');
    if (result.state === 'expense-missing') { render(); return feedback(expenseProblemMessage(result.problems)); }
    if (result.state === 'empty') return feedback('There are no persisted Active Monthly Filing receipts to export.');
    if (result.state === 'generation-failed') return feedback(`Could not prepare the XLSX export: ${result.error.message}`);
    if (result.state === 'archive-failed') { owner.lifecycle.markArchiveUncertain(); return feedback(`Workbook generated, but archive status could not be confirmed. Refresh Monthly Filing before exporting again. (${result.error.message})${exportedTotalNote(result.records, 'Workbook total')}${lastDirectoryDetail ? ` ${lastDirectoryDetail}` : ''}`); }
    const archivedById = new Map(result.archived.map(record => [record.dbId, record])); records = records.map(record => archivedById.has(record.dbId) ? { ...archivedById.get(record.dbId), persistedStoreFingerprint: record.persistedStoreFingerprint } : record); render(); feedback(`Exported and archived ${result.records.length} Monthly Filing receipt${result.records.length === 1 ? '' : 's'}${exportedTotalText(result.records)}.${lastDirectoryDetail ? ` ${lastDirectoryDetail}` : ''}`);
    } finally { owner.lifecycle.finishExport(); owner.mutations.finish(); if (!isStale(owner)) { updateActions(); keepFocusReachable(); } }
  };
  // A closing dialog returns focus to its trigger, which may have just become disabled: look again after the frame.
  const keepFocusReachable = () => afterRender(() => {
    const active = globalThis.document?.activeElement;
    if (active && active !== globalThis.document.body && !active.disabled && isShown(active)) return;
    [elements.exportActive, elements.add, elements.activeTab].find(element => element && !element.disabled)?.focus?.({ preventScroll: true });
  });
  const clearArchived = async event => {
    const owner = session;
    const snapshotIds = records.filter(record => record.dbId && record.status === 'archived').map(record => record.dbId);
    if (!snapshotIds.length || !owner.user || owner.lifecycle.clearBlocked() || !owner.mutations.begin('clear-archived')) return;
    updateActions();
    try {
      if (!await confirmAction({ title: 'Clear Archived receipts?', message: `This permanently deletes your ${snapshotIds.length} Archived Monthly Filing receipt${snapshotIds.length === 1 ? '' : 's'}. Active receipts will be preserved.`, confirmLabel: 'Clear Archived', cancelLabel: 'Cancel', danger: true, trigger: event.currentTarget })) return;
      endIfStale(owner);
      const deletedIds = await monthlyFilingService.clearArchivedMonthlyFilingReceipts(owner.user.id, snapshotIds);
      endIfStale(owner);
      records = reconcileArchivedMonthlyFilingDeletion(records, deletedIds);
      if (deletedIds.length === snapshotIds.length) feedback('Archived Monthly Filing receipts cleared. Active receipts were preserved.');
      else {
        try { const reloaded = await monthlyFilingService.loadMonthlyFilingReceipts(); endIfStale(owner); records = reconcileMonthlyFilingReload(records, reloaded); records.forEach(record => view.markPersistedIfNew(record)); feedback('Archived receipts changed in another session. Confirmed deletions were reconciled and local Active edits were preserved.'); }
        catch (reloadError) { if (isStale(owner) || reloadError instanceof MonthlyFilingSessionEnded) throw new MonthlyFilingSessionEnded(); feedback('Archived receipts changed in another session. Confirmed deletions were reconciled; refresh Monthly Filing before further cleanup.'); }
      }
      render();
    } catch (error) { if (isStale(owner)) return; feedback(`Could not clear Archived Monthly Filing receipts: ${error.message}`); } finally { owner.mutations.finish(); if (!isStale(owner)) updateActions(); }
  };
  const clearAll = async event => {
    const owner = session;
    if (!records.length || !owner.user || owner.lifecycle.clearBlocked() || !owner.mutations.begin('clear-all')) return;
    updateActions();
    const counts = monthlyFilingTabCounts(records);
    try {
      if (!await confirmAction({ title: 'Clear ALL Monthly Filing receipts?', message: `This permanently deletes ALL your Monthly Filing receipts, including ${counts.active} Active and ${counts.archived} Archived receipt${counts.active + counts.archived === 1 ? '' : 's'}. This cannot be undone. Long-term Receipts and the Company Directory are not affected.`, confirmLabel: 'Clear All Monthly Filing', cancelLabel: 'Cancel', danger: true, trigger: event.currentTarget })) return;
      endIfStale(owner);
      await monthlyFilingService.clearMonthlyFilingReceipts(owner.user.id); endIfStale(owner); records = []; view = createMonthlyFilingViewState(); activeTab = 'active'; saveStatus = 'idle'; render(); feedback('All Monthly Filing receipts cleared.');
    } catch (error) { if (isStale(owner)) return; feedback(`Could not clear all Monthly Filing receipts: ${error.message}`); } finally { owner.mutations.finish(); if (!isStale(owner)) updateActions(); }
  };
  const switchTab = tab => {
    if (tab === activeTab || session.mutations.pending()) return;
    synchronizeVisibleActiveDrafts(); activeTab = tab; render();
    (tab === 'active' ? elements.activeTab : elements.archivedTab).focus({ preventScroll: true });
  };
  // Keyboard-first Monthly Filing (Issue #42 / #50): Ctrl+Enter = Add, Ctrl+S = Save. The listener sits on the Monthly Filing workspace only, so it never sees keys typed in
  // other workspaces, the login screen or dialogs (all outside this element), and it reuses the buttons' own handlers: a disabled button means the shortcut does nothing,
  // and Save still goes through the mutation guard. Browser "Save page" is suppressed only when the shortcut is eligible here.
  const handleShortcut = event => {
    const action = monthlyFilingShortcut(event);
    if (!action || !session.user || elements.workspace.hidden || activeTab !== 'active' || globalThis.document?.querySelector?.('[aria-modal="true"]:not([hidden])')) return;
    event.preventDefault();
    if (event.repeat) return; // holding the keys down does not repeat the action
    if (action === 'add') { if (!elements.add.disabled && !session.mutations.pending()) add(); return; } // never add while a save, export or other mutation is running
    if (!elements.save.disabled) void save();
  };
  return {
    // Every load starts a NEW session (the same account signing in again included): whatever an earlier session left on screen is wiped first, and an
    // earlier session's late answers are stale and apply nothing. Same-account token refreshes never reach here (app.js de-duplicates them).
    async loadForUser(user) {
      exportReview?.cancel(); const owner = session = newSession(user);
      records = []; view = createMonthlyFilingViewState(); profiles = []; activeTab = 'active'; lastDirectoryFeedback = ''; lastDirectoryDetail = ''; saveStatus = 'idle';
      feedback('Loading Monthly Filing…'); render();
      try {
        const loaded = await monthlyFilingService.loadMonthlyFilingReceipts();
        if (isStale(owner)) return;
        records = loaded; records.forEach(record => view.markPersisted(record)); owner.lifecycle.clearArchiveUncertain();
      } catch (error) { if (isStale(owner)) return; records = []; feedback(`Could not load Monthly Filing receipts: ${error.message}`); }
      try {
        const stores = await sharedStoreService.listActiveSharedStores();
        if (isStale(owner)) return;
        profiles = stores; if (!elements.feedback.textContent.startsWith('Could not')) feedback('');
      } catch { if (isStale(owner)) return; profiles = []; feedback('Company Directory is temporarily unavailable. You can still enter store details manually.'); }
      render();
    },
    clearForLogout() { exportReview?.cancel(); session = newSession(undefined); saveStatus = 'idle'; records = []; view = createMonthlyFilingViewState(); profiles = []; activeTab = 'active'; lastDirectoryFeedback = ''; lastDirectoryDetail = ''; feedback(''); render(); }, setVisible(visible) { elements.workspace.hidden = !visible; },
    start() { trackTextEntry(elements.workspace); elements.workspace.addEventListener('keydown', handleShortcut); elements.activeTab.addEventListener('click', () => switchTab('active')); elements.archivedTab.addEventListener('click', () => switchTab('archived')); installTablistKeyboard({ tabs: [elements.activeTab, elements.archivedTab], activate: index => { if (session.mutations.pending()) return false; switchTab(index === 0 ? 'active' : 'archived'); } }); elements.add.addEventListener('click', add); elements.save.addEventListener('click', () => { void save(); }); elements.exportActive.addEventListener('click', exportActive); elements.clearArchived.addEventListener('click', clearArchived); elements.clearAll.addEventListener('click', clearAll); render(); }
  };
}

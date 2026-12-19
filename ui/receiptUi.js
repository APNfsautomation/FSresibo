import { deduplicateDirectoryCandidates, finalizeDirectoryPromptFingerprints, findCompatibleSharedProfiles, hasContributableStoreDetails, normalizeStoreTin, persistedStoreFingerprint, postSaveDirectoryDecision, resolveSharedContributionCandidate, sharedProfileIdentity } from '../domain/sharedStoreProfiles.js';

export { deduplicateDirectoryCandidates, finalizeDirectoryPromptFingerprints, findCompatibleSharedProfiles, hasContributableStoreDetails, normalizeStoreTin, persistedStoreFingerprint, postSaveDirectoryDecision, resolveSharedContributionCandidate, sharedProfileIdentity } from '../domain/sharedStoreProfiles.js';

import { makeTemplateIdsUnique, receiptSummaryAccessibleName } from './receiptAccessibility.js';
import { installReceiptSummaryTooltips, setReceiptStatusTooltip, statusTooltipText } from './receiptStatusIcons.js';
import { collapseKeptReceiptsOnShortWindows } from './optimizationPresentation.js';
import { trackTextEntry } from './textEntryFocus.js';
import { parseMoneyAmount } from '../domain/moneyAmount.js';
import { outsideRangeNotice, receiptHasUnsavedChanges, releasedHiddenNotice } from './encodingPresentation.js';
import { changedWorkbookFields, classifyExportSnapshot, describeFieldChanges, moveId, partitionExportProblems, sameMembers, summarizeAmounts, workbookFields } from '../domain/exportArrangement.js';
import { buildReviewRow, createExportReview } from './exportReview.js';
import { ENGINE_RECEIPT_LIMIT } from '../services/poolOptimizationService.js';
import { createPoolOptimizerClient } from './poolOptimizerClient.js';
import { fillShown, fillShownMessage, hiddenSelectedCount, manualEligibility, manualLimitMessage, maximumManualSelection, pruneManual, summarizeManual, toggleManual } from '../domain/manualSelection.js';
import { attachOptionCombobox } from './optionCombobox.js';
import { attachTinFormatter } from './tinInput.js';
import { formatTinForDisplay } from '../domain/tinFormat.js';
import { classificationOptions, expenseAccountOptions, expenseFieldLabels, isClassification, isExpenseAccount } from '../domain/expenseClassification.js';
import { createReceiptExportRunner, preflightExport, preflightMessage, snapshotProblemMessage, unsavedValuesNotice } from './receiptExport.js';

import { createTransferUi } from './transferUi.js';
import { validateTransfer } from '../services/transferService.js';

const draftKey = 'receipt-match-draft-v2';
const money = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const dateFormatter = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium' });
export const optimizationStrategyDetails = Object.freeze({
  closest: { label: 'Closest Match', helper: 'Meets the target with at most ₱50 extra; otherwise finds the closest total below target.' },
  fewest: { label: 'Fewest Receipts', helper: 'Uses fewer receipts from target to ₱50 above; otherwise uses a fixed ₱50 window below the closest under-target total.' },
  'without-exceeding': { label: 'Do Not Exceed Target', helper: 'Finds the closest total without going over your target.' }
});
export const optimizationStrategyRules = Object.freeze({
  closest: 'Rule: target-reaching totals up to ₱50 above first; lowest excess, then fewer receipts. Otherwise highest total below target.',
  fewest: 'Rule: fewest receipts from target to ₱50 above, then lowest excess. Otherwise fewest receipts within ₱50 below the closest under-target total, then highest total.',
  'without-exceeding': 'Rule: closest total at or below the target, then fewer receipts.'
});
export function createOptimizationStrategyState({ select, helper, optimizationStrategies, storage, storageKey }) {
  const normalizeStrategy = value => optimizationStrategyDetails[value] && Object.values(optimizationStrategies).includes(value) ? value : optimizationStrategies.closest;
  const getActiveStrategy = () => normalizeStrategy(select.value);
  const setActiveStrategy = (value, { persist = true } = {}) => {
    const strategy = normalizeStrategy(value);
    select.value = strategy;
    helper.textContent = optimizationStrategyDetails[strategy].helper;
    const key = storageKey();
    if (persist && key) try { storage.setItem(key, strategy); } catch { /* Ignore unavailable browser-session state. */ }
    return strategy;
  };
  const restoreActiveStrategy = () => {
    const key = storageKey();
    let stored;
    if (key) try { stored = storage.getItem(key); } catch { /* Ignore unavailable browser-session state. */ }
    return setActiveStrategy(stored, { persist: false });
  };
  return { getActiveStrategy, setActiveStrategy, restoreActiveStrategy };
}
export const defaultOptimizationToolbarState = () => ({ source: '', sender: '', search: '', store: '', startDate: '', endDate: '', minAmount: '', maxAmount: '', sort: 'default', status: 'available' });
// Encoding filters are display-only and account-session-local. The receipt status and amount compartment are existing, separate controls.
export const defaultEncodingFilterState = () => ({ source: '', sender: '', search: '', store: '', startDate: '', endDate: '', minAmount: '', maxAmount: '', expenseAccount: '', classification: '', hold: '' });
export const encodingFilterCount = state => Object.keys(defaultEncodingFilterState()).filter(key => String(state?.[key] ?? '').trim()).length;
export const normalizeOptimizationText = value => String(value || '').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
export const readableOptimizationText = value => String(value || '').trim().replace(/\s+/g, ' ');
export const normalizeReceiptStatus = value => value === 'consumed' ? 'consumed' : 'available';
export const encodingAmountCompartments = Object.freeze([
  { value: 'all', label: 'All amounts', minimumCents: -Infinity, maximumCents: Infinity },
  { value: 'below-200', label: 'Below ₱200', minimumCents: -Infinity, maximumCents: 20000 },
  ...[200, 300, 400, 500, 600, 700, 800, 900].map(lower => ({ value: `${lower}-${lower + 99}`, label: `₱${lower}–${lower + 99}`, minimumCents: lower * 100, maximumCents: (lower + 100) * 100 })),
  { value: '1000-plus', label: '₱1,000+', minimumCents: 100000, maximumCents: Infinity }
]);
const encodingAmountCompartmentValues = new Set(encodingAmountCompartments.map(({ value }) => value));
export const normalizeEncodingAmountCompartment = value => encodingAmountCompartmentValues.has(value) ? value : 'all';
export const amountCompartmentForCents = cents => {
  const amount = Number(cents);
  if (!Number.isFinite(amount)) return null;
  return encodingAmountCompartments.find(compartment => compartment.value !== 'all' && amount >= compartment.minimumCents && amount < compartment.maximumCents) || null;
};
export const receiptMatchesEncodingAmountCompartment = (cents, compartment) => normalizeEncodingAmountCompartment(compartment) === 'all' || amountCompartmentForCents(cents)?.value === compartment;
export const groupSelectedReceiptsByCompartment = receipts => encodingAmountCompartments
  .filter(compartment => compartment.value !== 'all')
  .map(compartment => ({ ...compartment, receipts: receipts.filter(receipt => amountCompartmentForCents(receipt.cents)?.value === compartment.value) }))
  .filter(group => group.receipts.length);
export const availableReceiptTotalCents = receipts => receipts.reduce((total, receipt) =>
  normalizeReceiptStatus(receipt.status) === 'available' && Number.isFinite(Number(receipt.cents)) ? total + Number(receipt.cents) : total, 0);
export const normalizeStoreText = normalizeOptimizationText;
const storeProfileIdentity = receipt => ({
  store: normalizeStoreText(receipt.store),
  address: normalizeStoreText(receipt.address),
  tin: normalizeStoreText(receipt.tin)
});
const profileSpecificity = profile => Number(Boolean(profile.addressKey)) + Number(Boolean(profile.tinKey));
const compatibleStoreProfile = (first, second) =>
  (!first.addressKey || !second.addressKey || first.addressKey === second.addressKey) &&
  (!first.tinKey || !second.tinKey || first.tinKey === second.tinKey);
const recordTimestamp = (record, fallback) => {
  const timestamp = Date.parse(record.updatedAt || '');
  return Number.isFinite(timestamp) ? timestamp : fallback;
};
const latestNonEmptyStoreValue = (records, field) => [...records]
  .sort((first, second) => recordTimestamp(second, second.index) - recordTimestamp(first, first.index) || second.index - first.index)
  .map(record => readableOptimizationText(record[field]))
  .find(Boolean) || '';
export const storeProfileFields = profile => ({ store: profile.store, address: profile.address, tin: profile.tin, vat: profile.vat });
export const applyStoreProfileSnapshot = (current, profile) => {
  const values = storeProfileFields(profile);
  if (profile.source === 'shared') return values;
  return { store: values.store, address: values.address || current.address, tin: values.tin || current.tin, vat: values.vat || current.vat };
};
export const describeStoreProfile = profile => [profile.address, profile.tin].filter(Boolean).join(' · ');
export function buildStoreProfiles(receipts) {
  const stores = new Map();
  receipts.forEach((receipt, index) => {
    const identity = storeProfileIdentity(receipt);
    if (!identity.store) return;
    const profiles = stores.get(identity.store) || new Map();
    const key = `${identity.address}\u0000${identity.tin}`;
    const profile = profiles.get(key) || { storeKey: identity.store, addressKey: identity.address, tinKey: identity.tin, records: [] };
    profile.records.push({ ...receipt, index });
    profiles.set(key, profile);
    stores.set(identity.store, profiles);
  });
  const result = [];
  stores.forEach(profiles => {
    const candidates = [...profiles.values()];
    candidates.forEach(profile => {
      const matches = candidates.filter(candidate => candidate !== profile && profileSpecificity(candidate) > profileSpecificity(profile) && compatibleStoreProfile(profile, candidate));
      if (matches.length === 1) {
        matches[0].records.push(...profile.records);
        profiles.delete(`${profile.addressKey}\u0000${profile.tinKey}`);
      }
    });
    profiles.forEach(profile => {
      const store = latestNonEmptyStoreValue(profile.records, 'store');
      result.push({
        id: `${profile.storeKey}\u0000${profile.addressKey}\u0000${profile.tinKey}`,
        normalizedStore: profile.storeKey,
        store,
        address: latestNonEmptyStoreValue(profile.records, 'address'),
        tin: latestNonEmptyStoreValue(profile.records, 'tin'),
        vat: latestNonEmptyStoreValue(profile.records, 'vat'),
        updatedAt: Math.max(...profile.records.map(record => recordTimestamp(record, record.index)))
      });
    });
  });
  return result.sort((first, second) => first.store.localeCompare(second.store, undefined, { sensitivity: 'base' }) || describeStoreProfile(first).localeCompare(describeStoreProfile(second), undefined, { sensitivity: 'base' }) || second.updatedAt - first.updatedAt);
}
export function findStoreSuggestions(profiles, query, limit = 6) {
  const normalizedQuery = normalizeStoreText(query);
  if (!normalizedQuery) return [];
  return profiles
    .filter(profile => profile.normalizedStore.includes(normalizedQuery))
    .sort((first, second) => Number(!first.normalizedStore.startsWith(normalizedQuery)) - Number(!second.normalizedStore.startsWith(normalizedQuery)) || first.store.localeCompare(second.store, undefined, { sensitivity: 'base' }) || describeStoreProfile(first).localeCompare(describeStoreProfile(second), undefined, { sensitivity: 'base' }) || second.updatedAt - first.updatedAt)
    .slice(0, limit);
}
export const calendarReceiptDate = value => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return '';
  const [year, month, day] = match.slice(1).map(Number);
  const localDate = new Date(year, month - 1, day);
  return localDate.getFullYear() === year && localDate.getMonth() === month - 1 && localDate.getDate() === day ? `${match[1]}-${match[2]}-${match[3]}` : '';
};
const parseOptimizationBound = value => {
  const trimmed = String(value || '').trim();
  if (!trimmed) return null;
  const numeric = Number(trimmed.replace(/[^0-9.]/g, ''));
  return /\d/.test(trimmed) && Number.isFinite(numeric) ? Math.round(numeric * 100) : null;
};
const compareMissingLast = (first, second, direction = 1) => {
  if (!first && !second) return 0;
  if (!first) return 1;
  if (!second) return -1;
  return first < second ? -direction : first > second ? direction : 0;
};
export function buildOptimizationView(entries, state) {
  const status = ['available', 'consumed', 'all'].includes(state.status) ? state.status : 'available';
  const startDate = calendarReceiptDate(state.startDate);
  const endDate = calendarReceiptDate(state.endDate);
  const minAmount = parseOptimizationBound(state.minAmount);
  const maxAmount = parseOptimizationBound(state.maxAmount);
  const invalidStartDate = Boolean(String(state.startDate || '').trim() && !startDate);
  const invalidEndDate = Boolean(String(state.endDate || '').trim() && !endDate);
  const invalidMinAmount = Boolean(String(state.minAmount || '').trim() && minAmount === null);
  const invalidMaxAmount = Boolean(String(state.maxAmount || '').trim() && maxAmount === null);
  const invalidDateRange = Boolean(startDate && endDate && startDate > endDate);
  const invalidAmountRange = minAmount !== null && maxAmount !== null && minAmount > maxAmount;
  const messages = [];
  if (invalidStartDate || invalidEndDate) messages.push('Enter valid receipt dates.');
  if (invalidMinAmount || invalidMaxAmount) messages.push('Enter valid amount values.');
  if (invalidDateRange) messages.push('Start date must be on or before end date.');
  if (invalidAmountRange) messages.push('Minimum amount must not exceed maximum amount.');
  const query = normalizeOptimizationText(state.search);
  const visible = entries.filter(entry => {
    const { receipt } = entry;
    if (state.source === 'own' && receipt.receivedTransferId) return false;
    if (state.source === 'received' && (!receipt.receivedTransferId ||
        (state.sender && state.sender !== entry.sender))) return false;
    const matchesStatus = status === 'all' || normalizeReceiptStatus(receipt.status) === status;
    const matchesSearch = !query || [receipt.store, receipt.invoice, receipt.tin, receipt.address, entry.receiptId, `Receipt ${entry.receiptId}`].some(value => normalizeOptimizationText(value).includes(query));
    if (!matchesStatus || !matchesSearch || (state.store && normalizeOptimizationText(receipt.store) !== state.store)) return false;
    // Encoding uses these two optional filters. Optimization passes no such filters and remains unchanged.
    if (state.expenseAccount && receipt.expenseAccount !== state.expenseAccount) return false;
    if (state.classification && receipt.classification !== state.classification) return false;
    if (state.hold === 'held' && receipt.isOnHold !== true) return false;
    if (state.hold === 'unheld' && receipt.isOnHold === true) return false;
    if (!invalidDateRange && !invalidStartDate && !invalidEndDate && (startDate || endDate)) {
      if (!entry.date || (startDate && entry.date < startDate) || (endDate && entry.date > endDate)) return false;
    }
    if (!invalidAmountRange && !invalidMinAmount && !invalidMaxAmount && (minAmount !== null || maxAmount !== null)) {
      if ((minAmount !== null && entry.amount < minAmount) || (maxAmount !== null && entry.amount > maxAmount)) return false;
    }
    return true;
  });
  const compare = (first, second) => {
    let result = 0;
    switch (state.sort) {
      case 'receipt-asc': result = Number(first.receiptId) - Number(second.receiptId); break;
      case 'receipt-desc': result = Number(second.receiptId) - Number(first.receiptId); break;
      case 'date-asc': result = compareMissingLast(first.date, second.date); break;
      case 'date-desc': result = compareMissingLast(first.date, second.date, -1); break;
      case 'amount-asc': result = first.amount - second.amount; break;
      case 'amount-desc': result = second.amount - first.amount; break;
      case 'store-asc': result = compareMissingLast(normalizeOptimizationText(first.receipt.store), normalizeOptimizationText(second.receipt.store)); break;
      case 'store-desc': result = compareMissingLast(normalizeOptimizationText(first.receipt.store), normalizeOptimizationText(second.receipt.store), -1); break;
      default: result = first.index - second.index;
    }
    return result || first.index - second.index;
  };
  return { visible: visible.sort(compare), validation: { startDate, endDate, minAmount, maxAmount, invalidStartDate, invalidEndDate, invalidMinAmount, invalidMaxAmount, invalidDateRange, invalidAmountRange, message: messages.join(' ') } };
}
export const availableOptimizerReceipts = receipts => receipts.filter(receipt => normalizeReceiptStatus(receipt.status) === 'available' && receipt.isOnHold !== true && receipt.cents > 0);

export function createReceiptDeleteHandler({ row, triggerFallback, getSession = () => 0, getCurrentUser, getReceiptStatus, hasDraftContent, confirmAction, deleteReceipt, removeStoreSourceReceipt, clearSelection, refreshReceiptIds, refreshEncodingCards, refreshOptimizationCards, setFeedback, feedbackTarget }) {
  let deletePending = false;
  return async event => {
    const trigger = event.currentTarget;
    if (!trigger || trigger.disabled || deletePending) return;
    const id = row.dataset.receiptDbId;
    if (getReceiptStatus() === 'consumed') return;
    const nextFocus = row.nextElementSibling || row.previousElementSibling;
    const session = getSession(); // the session this delete belongs to (Issue #27): an answer for an earlier one changes nothing under the next account
    deletePending = true;
    try {
      if (id && getCurrentUser()) {
        if (!await confirmAction({ title: 'Delete saved receipt?', message: 'This cannot be undone.', confirmLabel: 'Delete receipt', cancelLabel: 'Keep receipt', danger: true, trigger })) return;
        if (getSession() !== session) return;
        trigger.disabled = true;
        setFeedback(feedbackTarget);
        await deleteReceipt(id);
        if (getSession() !== session) return;
      } else if (hasDraftContent() && !await confirmAction({ title: 'Discard unfinished receipt?', message: 'Its entered details will be lost.', confirmLabel: 'Discard receipt', cancelLabel: 'Keep editing', danger: true, trigger })) return;
      if (getSession() !== session) return; // a late Yes from an earlier session removes nothing, clears nothing and moves no focus under the next account
      row.remove();
      if (id) removeStoreSourceReceipt(id);
      clearSelection();
      refreshReceiptIds();
      refreshEncodingCards();
      refreshOptimizationCards();
      (nextFocus?.querySelector('summary') || triggerFallback).focus({ preventScroll: true });
    } catch (error) {
      if (getSession() !== session) return;
      setFeedback(feedbackTarget, `Could not delete this receipt: ${error.message}`, 'error');
    } finally {
      deletePending = false;
      trigger.disabled = false;
    }
  };
}
// Permanent deletion of a saved Consumed receipt. The row stays in the list until the database has confirmed the deletion.
export function createConsumedDeleteHandler({ row, triggerFallback, getSession = () => 0, getCurrentUser, getReceiptStatus, confirmAction, deleteConsumedReceipt, removeStoreSourceReceipt, clearSelection, refreshReceiptIds, refreshEncodingCards, refreshOptimizationCards, setFeedback, feedbackTarget }) {
  let deletePending = false;
  const visibleNeighbour = (start, step) => { let node = start; while (node && node.hidden) node = node[step]; return node; };
  return async event => {
    const trigger = event.currentTarget;
    if (!trigger || trigger.disabled || deletePending) return;
    const id = row.dataset.receiptDbId;
    if (!id || !getCurrentUser() || getReceiptStatus() !== 'consumed') return;
    const nextFocus = visibleNeighbour(row.nextElementSibling, 'nextElementSibling') || visibleNeighbour(row.previousElementSibling, 'previousElementSibling');
    const session = getSession();
    deletePending = true;
    try {
      if (!await confirmAction({ title: 'Permanently delete this Consumed receipt?', message: 'This permanently deletes the saved receipt. It cannot be undone. Receipts you already exported are not affected.', confirmLabel: 'Delete permanently', cancelLabel: 'Keep receipt', danger: true, trigger })) return;
      if (getSession() !== session) return;
      trigger.disabled = true;
      setFeedback(feedbackTarget);
      await deleteConsumedReceipt(id);
      if (getSession() !== session) return;
      row.remove();
      removeStoreSourceReceipt(id);
      clearSelection();
      refreshReceiptIds();
      refreshEncodingCards();
      refreshOptimizationCards();
      setFeedback(feedbackTarget, 'Consumed receipt deleted permanently.', 'success');
      (nextFocus?.querySelector('summary') || triggerFallback)?.focus?.({ preventScroll: true });
    } catch (error) {
      if (getSession() !== session) return;
      setFeedback(feedbackTarget, `Could not delete this Consumed receipt: ${String(error?.message || 'Unknown error').replace(/[.\s]+$/, '')}. It was not removed from your list.`, 'error');
    } finally {
      deletePending = false;
      trigger.disabled = false;
    }
  };
}
export const floatingAddVisibleForStatus = status => status !== 'consumed';
export async function persistReceiptsBeforeDirectoryPrompts(rows, persistRow) {
  const persisted = [];
  for (const row of rows) {
    try {
      const result = await persistRow(row);
      if (result) persisted.push(result);
    } catch (error) { return { persisted, candidates: [], error }; }
  }
  return { persisted, candidates: persisted.map(result => result.decision).filter(decision => decision?.status === 'new' || decision?.status === 'ambiguous'), error: undefined };
}
export function combineStoreProfiles(sharedProfiles, historyProfiles) {
  const shared = sharedProfiles.map(profile => ({ ...profile, source: 'shared', store: profile.storeName, normalizedStore: normalizeStoreText(profile.storeName), addressKey: normalizeStoreText(profile.address), tinKey: normalizeStoreTin(profile.tin) }));
  const identity = profile => `${profile.normalizedStore || normalizeStoreText(profile.store)}\u0000${profile.addressKey || normalizeStoreText(profile.address)}\u0000${profile.tinKey || normalizeStoreTin(profile.tin)}`;
  const sharedIds = new Set(shared.map(identity));
  return [...shared, ...historyProfiles.filter(profile => !sharedIds.has(identity(profile))).map(profile => ({ ...profile, source: 'history', normalizedStore: profile.normalizedStore || normalizeStoreText(profile.store) }))];
}

export function createReceiptUi({ studio, elements, findBest, optimizationStrategies, toCents, scanPrintedDetails, downloadSelectedReceipts, receiptService, sharedStoreService = {}, transferService, confirmAction = async () => false, modalFocus = null, poolOptimizer = createPoolOptimizerClient() }) {
  let currentUser;
  // The optimizer result: { entries: [{ dbId, receiptId, label, used }] } in export order, or null. Saved receipts are identified by database id.
  // An unsaved draft has no id yet: it is kept (by its receipt number) so export can explain why it is blocked instead of silently dropping it.
  // `used` is what the optimizer calculated with (workbook fields), kept to detect that the result no longer applies.
  let selection = null;
  // The exact large-pool Best Match calculation running in a Worker, if any (Issue #29). Its answer is applied only while this very run is still the current one.
  let calculationRun = null; let calculationGeneration = 0;
  // The temporary export order for the current selection: { selection, initial: [ids], order: [ids] }. Memory only; never stored anywhere.
  // One temporary export arrangement per mode, in memory only: a mode's review never replaces the other's.
  const arrangements = { 'best-match': null, manual: null };
  const activeArrangement = () => arrangements[exportSession?.mode ?? exportMode];
  // Export mode (CP10-C3E-4). Best Match keeps its own result (`selection` above); Manual Selection keeps an ordered list of saved receipt ids in click order.
  // The two never share state: switching modes changes only which one is shown and exported. Memory only; reset on logout, reload and user change.
  let exportMode = 'best-match';
  let manualIds = [];
  let manualSourceCache = null; // rebuilt whenever the ids change, so its identity stands for "this exact manual selection"
  // Receipts a snapshot has proven are gone from the database. Their local rows may still say Available (unsaved fields are never discarded), so they must not be pickable again. Memory only, per session.
  const knownMissingIds = new Set();
  // Eligibility is judged on the SAVED receipt (the local cache of what the database holds), never on the row's display status: that one is normalized to
  // Available/Consumed, so an unknown or empty saved status would otherwise look Available. Exactly 'available' is eligible.
  const manualEligibilityOf = (dbId, savedById = savedReceiptsById()) => {
    if (dbId && knownMissingIds.has(dbId)) return 'missing';
    const saved = dbId ? savedById.get(dbId) : null;
    return manualEligibility({ dbId: saved ? saved.dbId : null, status: saved?.status, isOnHold: saved?.isOnHold === true });
  };
  const setManualIds = ids => { manualIds = ids; manualSourceCache = null; arrangements.manual = null; };
  let toolbarState = defaultOptimizationToolbarState();
  let encodingDisplayState = { compartment: 'all' };
  let encodingFilterState = defaultEncodingFilterState();
  let encodingSearchDebounce;
  let searchDebounce;
  let storeSourceReceipts = [];
  let storeProfiles = [];
  let sharedStoreProfiles = [];
  let storeSuggestionSequence = 0;
  let receiptDomSequence = 0;
  let savePending = false;
  // Every sign-in, sign-out or account change starts a new save session: a save still in flight from an earlier one can no longer show progress, change the cache or
  // the controls, or clear state that belongs to a newer save.
  let saveGeneration = 0;
  // Advanced by every sign-in and sign-out: a load or import that started under an earlier value belongs to an ended session and is inert (Issue #27).
  let sessionGeneration = 0;
  // New receipts whose write failed: the database may have committed them even though the answer was lost, so they are checked before being created again.
  let uncertainCreates = new WeakMap();
  const resetSaveState = () => {
    saveGeneration += 1; savePending = false; uncertainCreates = new WeakMap();
    if (elements.saveDraft) { elements.saveDraft.disabled = false; elements.saveDraft.removeAttribute?.('aria-busy'); }
    if (elements.saveProgress) { elements.saveProgress.hidden = true; elements.saveProgress.dataset.busy = ''; }
    if (elements.saveProgressText) elements.saveProgressText.textContent = '';
    if (elements.saveProgressLive) elements.saveProgressLive.textContent = '';
  };
  let importPending = false;
  let editSavePending = false;
  const format = cents => money.format(cents / 100);
  // Severity is explicit: 'success' | 'warning' | 'error' | 'info' (no severity = a neutral note). It is exposed as data-severity for styling.
  const setFeedback = (target, text = '', severity = '') => {
    if (!target) return;
    target.textContent = text;
    if (text && severity) target.dataset.severity = severity; else delete target.dataset.severity;
  };
  const formatDate = value => {
    const date = calendarReceiptDate(value);
    if (!date) return 'Date not set';
    const [year, month, day] = date.split('-').map(Number);
    return dateFormatter.format(new Date(year, month - 1, day));
  };
  const receiptFieldKeys = ['amount', 'receiptDate', 'vat', 'invoice', 'store', 'address', 'tin', 'expenseAccount', 'classification'];
  const rowValues = row => Object.fromEntries(receiptFieldKeys.map(key => [key, row.querySelector(`.receipt-${key}`).value]));
  // Strict amount rules shared with the persistence boundary (domain/moneyAmount.js): a malformed non-blank amount is never guessed at.
  const amountProblem = row => { const parsed = parseMoneyAmount(row.querySelector('.receipt-amount').value); return parsed.valid === false ? parsed.message : ''; };
  const amountCents = row => { const parsed = parseMoneyAmount(row.querySelector('.receipt-amount').value); return parsed.valid ? parsed.cents : 0; };
  const rowAmountMessage = (row, problem) => `Receipt ${row.dataset.receiptId || ''}: ${problem}`.replace('Receipt : ', '');
  const rebuildStoreProfiles = () => { storeProfiles = buildStoreProfiles(storeSourceReceipts); };
  const sharedProfile = profile => ({ ...profile, storeName: profile.storeName || profile.store, address: profile.address || '', tin: profile.tin || '' });
  const profileIdentity = sharedProfileIdentity;
  const combinedStoreProfiles = () => combineStoreProfiles(sharedStoreProfiles, storeProfiles);
  const reloadSharedStores = async (generation = sessionGeneration) => {
    try { const loaded = await sharedStoreService.listActiveSharedStores(); if (generation !== sessionGeneration) return false; sharedStoreProfiles = loaded; return true; }
    catch { if (generation !== sessionGeneration) return false; setFeedback(elements.encodingFeedback, 'Company Store Directory is temporarily unavailable. Your receipt history is still available.', 'warning'); return false; }
  };
  const upsertStoreSourceReceipt = receipt => {
    if (!receipt?.dbId) return;
    const index = storeSourceReceipts.findIndex(candidate => candidate.dbId === receipt.dbId);
    if (index >= 0) storeSourceReceipts[index] = receipt;
    else storeSourceReceipts.push(receipt);
    rebuildStoreProfiles();
  };
  const removeStoreSourceReceipt = id => {
    if (!id) return;
    storeSourceReceipts = storeSourceReceipts.filter(receipt => receipt.dbId !== id);
    rebuildStoreProfiles();
  };
  const setUnsavedNotice = (text = '') => {
    const notice = elements.optimizationUnsavedNotice;
    if (!notice) return;
    notice.textContent = text;
    notice.hidden = !text;
  };
  // Clearing the Best Match result never touches the manual selection (or its arrangement).
  const clearSelection = () => { cancelCalculation('changed'); arrangements['best-match'] = null; selection = null; setUnsavedNotice(''); showExportBlockAction(null); updateExportAction(); };
  const selectionEntryMatchesRow = (entry, row) => entry.dbId ? row.dataset.receiptDbId === entry.dbId : row.dataset.receiptId === entry.receiptId;
  const bestIncludesRow = row => Boolean(selection?.entries.some(entry => selectionEntryMatchesRow(entry, row)));
  const manualPosition = row => row.dataset.receiptDbId ? manualIds.indexOf(row.dataset.receiptDbId) + 1 : 0;
  const selectionIncludesRow = row => exportMode === 'manual' ? manualPosition(row) > 0 : bestIncludesRow(row);
  // The selection the Export Selected button of the ACTIVE mode acts on, in the shape the export pipeline expects: { mode, entries: [{ dbId, receiptId, label, used }] }.
  const manualSource = () => {
    if (!manualIds.length) return null;
    if (!manualSourceCache) manualSourceCache = { mode: 'manual', entries: manualIds.map(id => { const number = [...elements.list.children].find(row => row.dataset.receiptDbId === id)?.dataset.receiptId ?? '?'; return { dbId: id, receiptId: number, label: `Receipt ${number}`, used: undefined }; }) };
    return manualSourceCache;
  };
  const exportSource = () => exportMode === 'manual' ? manualSource() : selection;
  const exportButton = () => exportMode === 'manual' ? elements.manualExportSelected : elements.exportSelected;
  const workspaceStorageKey = () => currentUser?.id ? `fsresibo-workspace-${currentUser.id}` : null;
  const toolbarStorageKey = () => currentUser?.id ? `fsresibo-optimization-toolbar-${currentUser.id}` : null;
  const encodingDisplayStorageKey = () => currentUser?.id ? `fsresibo-encoding-display-${currentUser.id}` : null;
  const strategyStorageKey = () => currentUser?.id ? `fsresibo-optimization-strategy-${currentUser.id}` : null;
  const { getActiveStrategy, setActiveStrategy, restoreActiveStrategy } = createOptimizationStrategyState({ select: elements.optimizationStrategy, helper: elements.optimizationStrategyHelper, optimizationStrategies, storage: sessionStorage, storageKey: strategyStorageKey });
  const hasActiveToolbarState = state => Object.entries(defaultOptimizationToolbarState()).some(([key, value]) => state[key] !== value);
  // Group accepted batches by sender email. Only opaque batch IDs enter toolbar storage.
  let senders = new Map();
  let historyReady = false;
  const onHistory = batches => {
    if (!batches) {
      senders.clear();
      historyReady = false;
      return;
    }
    const next = new Map(), groups = new Map();
    for (const batch of batches) {
      if (!batch.incoming || batch.state !== 'accepted' || !batch.peer) continue;
      const email = batch.peer.toLowerCase();
      // The transfer list is newest first. Retain the oldest batch key across new transfers.
      if (!groups.has(email)) groups.set(email, { label: batch.peerName ? batch.peerName + ' · ' + batch.peer : batch.peer });
      const group = groups.get(email);
      group.key = batch.id;
      next.set(batch.id, group);
    }
    if (historyReady && next.size === senders.size && [...next].every(([id, g]) =>
      senders.get(id)?.label === g.label && senders.get(id)?.key === g.key)) return;
    historyReady = true;
    senders = next;
    if (encodingFilterState.source === 'received') refreshEncodingCards();
    if (toolbarState.source === 'received') refreshOptimizationCards();
  };
  const readSource = mode => {
    const source = elements[mode + 'Source'].value || '';
    return { source, sender: source === 'received' ? elements[mode + 'Sender'].value || '' : '' };
  };
  const showSource = (mode, state, entries) => {
    const select = elements[mode + 'Sender'];
    elements[mode + 'Source'].value = state.source;
    elements[mode + 'SenderField'].hidden = state.source !== 'received';
    const counts = new Map();
    if (state.source === 'received') {
      for (const entry of entries) {
        if (!entry.sender || (toolbarState.status !== 'all' && entry.receipt.status !== toolbarState.status)) continue;
        counts.set(entry.sender, (counts.get(entry.sender) || 0) + 1);
      }
      if (state.sender && !counts.has(state.sender)) counts.set(state.sender, 0);
    }
    const options = [...counts].map(([key, count]) =>
      new Option((senders.get(key)?.label || 'Sender unavailable') + ' (' + count + ')', key));
    options.sort((a,b) => a.label.localeCompare(b.label));
    select.replaceChildren(new Option('All senders', ''), ...options);
    select.value = state.sender;
    select.disabled = !options.length;
  };
  const readToolbarState = () => ({
    ...readSource('optimization'),
    search: elements.optimizationSearch.value,
    store: elements.optimizationStoreFilter.value,
    startDate: elements.optimizationStartDate.value,
    endDate: elements.optimizationEndDate.value,
    minAmount: elements.optimizationMinAmount.value,
    maxAmount: elements.optimizationMaxAmount.value,
    sort: elements.optimizationSort.value || 'default',
    status: ['available', 'consumed', 'all'].includes(elements.receiptStatusFilter.value) ? elements.receiptStatusFilter.value : 'available'
  });
  const syncToolbarControls = () => {
    elements.optimizationSearch.value = toolbarState.search;
    elements.optimizationStartDate.value = toolbarState.startDate;
    elements.optimizationEndDate.value = toolbarState.endDate;
    elements.optimizationMinAmount.value = toolbarState.minAmount;
    elements.optimizationMaxAmount.value = toolbarState.maxAmount;
    elements.optimizationSort.value = toolbarState.sort;
    elements.receiptStatusFilter.value = toolbarState.status;
  };
  const readEncodingFilterState = () => ({
    ...readSource('encoding'),
    search: elements.encodingSearch.value,
    store: elements.encodingStoreFilter.value,
    startDate: elements.encodingStartDate.value,
    endDate: elements.encodingEndDate.value,
    minAmount: elements.encodingMinAmount.value,
    maxAmount: elements.encodingMaxAmount.value,
    expenseAccount: elements.encodingExpenseAccountFilter.value,
    classification: elements.encodingClassificationFilter.value,
    hold: elements.encodingHoldFilter.value
  });
  const syncEncodingFilterControls = () => {
    elements.encodingSearch.value = encodingFilterState.search;
    elements.encodingStoreFilter.value = encodingFilterState.store;
    elements.encodingStartDate.value = encodingFilterState.startDate;
    elements.encodingEndDate.value = encodingFilterState.endDate;
    elements.encodingMinAmount.value = encodingFilterState.minAmount;
    elements.encodingMaxAmount.value = encodingFilterState.maxAmount;
    elements.encodingExpenseAccountFilter.value = encodingFilterState.expenseAccount;
    elements.encodingClassificationFilter.value = encodingFilterState.classification;
    elements.encodingHoldFilter.value = encodingFilterState.hold;
  };
  const updateEncodingDisclosureLabel = () => {
    elements.encodingFilterToggleLabel.textContent = elements.encodingMoreFilters.open ? 'Hide Filter Options' : 'Show Filter Options';
  };
  const applyEncodingFilterChange = () => {
    encodingFilterState = readEncodingFilterState();
    refreshEncodingCards();
  };
  const clearEncodingFilters = () => {
    clearTimeout(encodingSearchDebounce);
    encodingFilterState = defaultEncodingFilterState();
    encodingDisplayState.compartment = 'all'; // Clear also resets the existing amount compartment, but never the shared Available/Consumed view.
    elements.encodingAmountCompartment.value = 'all';
    persistEncodingDisplayState();
    syncEncodingFilterControls();
    refreshEncodingCards();
  };
  const persistToolbarState = () => {
    const key = toolbarStorageKey();
    if (!key) return;
    try {
      if (hasActiveToolbarState(toolbarState)) sessionStorage.setItem(key, JSON.stringify(toolbarState));
      else sessionStorage.removeItem(key);
    } catch { /* Session storage can be unavailable in private browser contexts. */ }
  };
  const restoreToolbarState = () => {
    toolbarState = defaultOptimizationToolbarState();
    const key = toolbarStorageKey();
    if (!key) return;
    try {
      const stored = JSON.parse(sessionStorage.getItem(key));
      if (stored && typeof stored === 'object') toolbarState = { ...toolbarState, ...Object.fromEntries(Object.keys(toolbarState).map(keyName => [keyName, typeof stored[keyName] === 'string' ? stored[keyName] : toolbarState[keyName]])) };
    } catch { /* Ignore unavailable or malformed browser-session state. */ }
  };
  const persistEncodingDisplayState = () => {
    const key = encodingDisplayStorageKey();
    if (!key) return;
    try {
      if (encodingDisplayState.compartment === 'all') sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, JSON.stringify(encodingDisplayState));
    } catch { /* Session storage can be unavailable in private browser contexts. */ }
  };
  const restoreEncodingDisplayState = () => {
    encodingDisplayState = { compartment: 'all' };
    const key = encodingDisplayStorageKey();
    if (key) try {
      const stored = JSON.parse(sessionStorage.getItem(key));
      encodingDisplayState.compartment = normalizeEncodingAmountCompartment(stored?.compartment);
    } catch { /* Ignore unavailable or malformed browser-session state. */ }
    elements.encodingAmountCompartment.value = encodingDisplayState.compartment;
  };
  const renderEncodingClassificationOptions = () => {
    elements.encodingClassificationFilter.replaceChildren(new Option('All classifications', ''), ...classificationOptions.map(value => new Option(value, value)));
    elements.encodingClassificationFilter.value = '';
  };
  const renderEncodingAmountCompartmentOptions = () => {
    const selected = normalizeEncodingAmountCompartment(elements.encodingAmountCompartment.value);
    elements.encodingAmountCompartment.replaceChildren(...encodingAmountCompartments.map(compartment => new Option(compartment.label, compartment.value)));
    elements.encodingAmountCompartment.value = selected;
  };
  const updateResultSummary = ({ target, matched = null, difference = null, receiptCount = 0, strategy = getActiveStrategy() } = {}) => {
    const details = optimizationStrategyDetails[strategy];
    elements.optimizationResultSummary.hidden = target === undefined;
    if (target === undefined) return;
    elements.summaryTarget.textContent = format(target);
    elements.summaryMatched.textContent = matched === null ? 'No valid combination' : format(matched);
    elements.summaryDifference.textContent = difference === null ? '—' : format(Math.abs(difference));
    elements.summaryReceiptCount.textContent = String(receiptCount);
    elements.summaryStrategy.textContent = details.label;
  };
  const refreshToggle = row => {
    const summary = row.querySelector('summary');
    row.querySelector('.toggle-label').textContent = row.open ? 'Collapse' : 'Details';
    summary.title = `${row.open ? 'Collapse' : 'Show'} receipt details`;
    refreshSummaryAccessibleName(row);
  };
  // Each summary is named by its stable receipt identity, store, amount and state; kept in sync with edits, status and expansion.
  const refreshSummaryAccessibleName = row => {
    const amountValue = String(row.querySelector('.receipt-amount').value ?? '').trim();
    row.querySelector('summary').setAttribute('aria-label', receiptSummaryAccessibleName({
      id: row.dataset.receiptId || '1',
      store: row.querySelector('.receipt-store').value,
      amountCents: amountValue ? toCents(amountValue) : null,
      status: normalizeReceiptStatus(row.dataset.receiptStatus),
      onHold: receiptOnHold(row),
      transferred: Boolean(row.dataset.receivedTransferId),
      open: row.open,
      outsideRange: row.classList.contains('is-outside-range'),
      outsideFilters: row.dataset.encodingOutsideExtraFilters === '1',
      unsavedLabel: unsavedLabels[row.dataset.unsavedKind] ?? ''
    }));
  };
  const receiptStatus = row => normalizeReceiptStatus(row.dataset.receiptStatus);
  const receiptOnHold = row => row.dataset.receiptOnHold === '1';
  const addTransferBadge = container => {
    const badge = document.createElement('span');
    badge.className = 'transfer-origin';
    badge.textContent = 'Transferred';
    badge.title = 'Received by transfer. See Transfers for the sender and date.';
    const name = document.createElement('span');
    name.className = 'storeName';
    name.textContent = container.textContent;
    container.replaceChildren(name, badge);
  };
  const refreshSummary = row => {
    const id = row.dataset.receiptId || '1';
    const store = row.querySelector('.receipt-store').value.trim() || 'Store not set';
    const amount = toCents(row.querySelector('.receipt-amount').value);
    row.querySelector('.summary-id').textContent = `Receipt ${id}`;
    const summaryStore = row.querySelector('.summary-store');
    summaryStore.textContent = store;
    summaryStore.title = store;
    if (row.dataset.receivedTransferId) addTransferBadge(summaryStore);
    row.querySelector('.summary-amount').textContent = format(amount);
    refreshSummaryAccessibleName(row);
  };
  const updateExportAction = () => {
    const count = selection ? selection.entries.length : 0;
    if (elements.transferSelected) elements.transferSelected.disabled = count === 0;
    if (elements.manualTransferSelected) elements.manualTransferSelected.disabled = manualIds.length === 0;
    elements.exportSelected.disabled = count === 0;
    elements.exportSelected.textContent = `Export Selected (${count})`;
    if (elements.manualExportSelected) {
      elements.manualExportSelected.disabled = manualIds.length === 0;
      elements.manualExportSelected.textContent = `Export Selected (${manualIds.length})`;
    }
    renderManualSummary();
    if (studio) {
      const manual = exportMode === 'manual';
      const saved = manual ? savedReceiptsById() : null;
      // Use the active export snapshot, including rows hidden by the current filters.
      const rows = (exportSource()?.entries ?? []).map(entry => {
        const receipt = manual ? saved.get(entry.dbId) : entry.used;
        return {
          store: receipt?.store, amount: receipt?.amount, label: entry.label,
          remove: manual ? () => {
            if (manualIds.includes(entry.dbId)) toggleManualReceipt(entry.dbId, entry.label);
          } : null
        };
      });
      studio.renderSelection(rows, manual);
    }
  };
  // Edit pins (presentation only, never stored): a receipt being added or edited stays visible even when its amount is outside the selected
  // amount range. A pin overrides the amount range only, never the Available/Consumed view. Pins are released by collapsing the receipt, a successful
  // Save, changing the amount range or the view, Collapse all, and deleting the receipt.
  const pinReceipt = row => { row.dataset.filterPinned = '1'; };
  const releaseEditPins = (rows = [...elements.list.children]) => {
    const pinned = rows.filter(row => row.dataset.filterPinned);
    const outside = pinned.filter(row => row.classList.contains('is-outside-range'));
    pinned.forEach(row => { delete row.dataset.filterPinned; });
    return outside;
  };
  const rangeLabel = () => encodingAmountCompartments.find(compartment => compartment.value === encodingDisplayState.compartment)?.label ?? '';
  const renderFilterNotice = outsideRows => {
    if (!elements.encodingFilterNotice) return;
    elements.encodingFilterNotice.hidden = outsideRows.length === 0;
    if (outsideRows.length) {
      const labels = outsideRows.map(row => row.dataset.receiptId || '');
      const outsideExtraFilters = outsideRows.some(row => row.dataset.encodingOutsideExtraFilters === '1');
      elements.encodingFilterNoticeText.textContent = outsideExtraFilters
        ? (labels.length === 1 ? 'Receipt ' + labels[0] + ' is outside the current filters and stays visible only while you edit it.' : labels.length + ' receipts are outside the current filters and stay visible only while you edit them.')
        : outsideRangeNotice(labels, rangeLabel());
    }
  };
  const releasedEncodingHiddenNotice = ids => {
    if (!ids.length) return '';
    return encodingFilterCount(encodingFilterState)
      ? (ids.length === 1 ? 'Receipt ' + ids[0] + ' is now hidden by the current filters. Adjust or clear Filter Options to see it.' : ids.length + ' receipts are now hidden by the current filters. Adjust or clear Filter Options to see them.')
      : releasedHiddenNotice(ids);
  };
  const savedReceiptFor = row => row.dataset.receiptDbId ? storeSourceReceipts.find(receipt => receipt.dbId === row.dataset.receiptDbId) : undefined;
  // The summary card shows persisted Available receipts only (all amount ranges); pending edits are announced, never added in.
  // Receipts whose typed values differ from what is saved (new drafts with content count too). Uses the same comparison as before: amounts as exact centavos.
  const rowIsUnsaved = row => {
    if (receiptStatus(row) === 'consumed') return false;
    if (row.dataset.receiptDbId && !savedReceiptFor(row)) return false;
    return receiptHasUnsavedChanges(rowValues(row), savedReceiptFor(row));
  };
  // Export-specific: the workbook writes text untrimmed, so a saved receipt counts as changed when ANY workbook field differs exactly
  // (amounts by exact centavos). The Encoding indicator above keeps its own, trimmed comparison.
  const rowHasUnsavedExportChanges = row => {
    if (receiptStatus(row) === 'consumed') return false;
    if (!row.dataset.receiptDbId) return rowIsUnsaved(row);
    const saved = savedReceiptFor(row);
    return saved ? changedWorkbookFields(saved, rowValues(row), { includeUpdatedAt: false }).length > 0 : false;
  };
  // One definition of "unsaved" for the card flag, the global count and the export preflight: the Encoding comparison (trimmed, exact centavos) OR the export comparison
  // (every workbook field exactly). A receipt the export would refuse for unsaved edits therefore always shows the flag. Consumed receipts are never unsaved.
  const unsavedLabels = { new: 'New, unsaved', changes: 'Unsaved changes' };
  const unsavedKind = row => (rowIsUnsaved(row) || rowHasUnsavedExportChanges(row)) ? (row.dataset.receiptDbId ? 'changes' : 'new') : '';
  const applyUnsavedKind = (row, kind) => {
    if ((row.dataset.unsavedKind || '') === kind) return;
    if (kind) row.dataset.unsavedKind = kind; else delete row.dataset.unsavedKind;
    row.classList.toggle('is-unsaved', Boolean(kind));
    const flag = row.querySelector('.receipt-unsaved-flag');
    if (flag) { flag.textContent = unsavedLabels[kind] ?? ''; setReceiptStatusTooltip(flag, kind === 'new' ? statusTooltipText.newReceipt : statusTooltipText.unsaved); flag.hidden = !kind; }
    refreshSummaryAccessibleName(row);
  };
  const countUnsavedReceipts = () => [...elements.list.children].filter(row => unsavedKind(row)).length;
  const refreshUnsavedIndicator = () => {
    let count = 0;
    [...elements.list.children].forEach(row => { const kind = unsavedKind(row); applyUnsavedKind(row, kind); if (kind) count += 1; });
    if (!elements.encodingUnsavedIndicator) return;
    const text = count ? `${count} unsaved receipt${count === 1 ? '' : 's'}` : '';
    if (elements.encodingUnsavedText.textContent !== text) elements.encodingUnsavedText.textContent = text;
    elements.encodingUnsavedIndicator.hidden = count === 0;
  };
  const refreshAvailableSummary = () => {
    const availableSaved = storeSourceReceipts.filter(receipt => normalizeReceiptStatus(receipt.status) === 'available');
    const total = availableReceiptTotalCents(storeSourceReceipts.map(receipt => ({ status: receipt.status, cents: toCents(receipt.amount) })));
    elements.availableTotal.textContent = format(total);
    if (elements.availableCount) elements.availableCount.textContent = String(availableSaved.length);
    refreshUnsavedIndicator();
  };
  const refreshEncodingCards = () => {
    // Search/filter never changes DOM row order, receipt numbers, saved values, export selection or the optimizer's candidate pool.
    const entries = optimizationEntries();
    showSource('encoding', encodingFilterState, entries);
    updateEncodingStoreOptions(entries);
    const { visible, validation } = buildOptimizationView(entries, { ...encodingFilterState, status: toolbarState.status, sort: 'default' });
    const matchedRows = new Set(visible.map(entry => entry.row));
    const outsideRows = [];
    let shown = 0;
    [...elements.list.children].forEach(row => {
      const matchesStatus = toolbarState.status === 'all' || receiptStatus(row) === toolbarState.status;
      const matchesExtra = matchedRows.has(row);
      const matchesCompartment = receiptMatchesEncodingAmountCompartment(toCents(row.querySelector('.receipt-amount').value), encodingDisplayState.compartment);
      const keepVisible = Boolean(row.dataset.filterPinned) && matchesStatus;
      const outsideRange = (!matchesCompartment || !matchesExtra) && keepVisible;
      const wasOutsideExtraFilters = row.dataset.encodingOutsideExtraFilters === '1';
      if (!matchesExtra && keepVisible) row.dataset.encodingOutsideExtraFilters = '1';
      else delete row.dataset.encodingOutsideExtraFilters;
      row.hidden = !matchesStatus || ((!matchesCompartment || !matchesExtra) && !keepVisible);
      if (!row.hidden) shown += 1;
      row.querySelector('.receipt-range-flag').textContent = !matchesExtra && outsideRange ? 'Outside filters' : 'Outside range';
      setReceiptStatusTooltip(row.querySelector('.receipt-range-flag'), !matchesExtra && outsideRange ? statusTooltipText.outsideFilters : statusTooltipText.outsideRange);
      const outsideChanged = row.classList.contains('is-outside-range') !== outsideRange;
      if (outsideChanged) row.classList.toggle('is-outside-range', outsideRange);
      row.querySelector('.receipt-range-flag').hidden = !outsideRange;
      if (outsideChanged || wasOutsideExtraFilters !== (row.dataset.encodingOutsideExtraFilters === '1')) refreshSummaryAccessibleName(row);
      if (outsideRange) outsideRows.push(row);
    });
    renderFilterNotice(outsideRows);
    refreshAvailableSummary();
    elements.floatingAdd.hidden = !floatingAddVisibleForStatus(toolbarState.status);
    const count = encodingFilterCount(encodingFilterState) + Number(encodingDisplayState.compartment !== 'all');
    elements.encodingResultCount.textContent = 'Showing ' + shown + ' of ' + entries.length + ' receipt' + (entries.length === 1 ? '' : 's');
    elements.encodingFilterStatus.hidden = count === 0;
    elements.encodingFilterStatus.textContent = count ? count + ' active filter' + (count === 1 ? '' : 's') : '';
    elements.encodingFilterActiveCount.hidden = count === 0;
    elements.encodingFilterActiveCount.textContent = count ? ' (' + count + ' active)' : '';
    elements.clearEncodingFilters.hidden = count === 0 && encodingDisplayState.compartment === 'all';
    elements.clearEncodingSearch.hidden = !encodingFilterState.search;
    elements.encodingRangeValidation.hidden = !validation.message;
    elements.encodingRangeValidation.textContent = validation.message;
    updateEncodingDisclosureLabel();
  };
  const applyAmountRangeChange = () => {
    encodingDisplayState.compartment = normalizeEncodingAmountCompartment(elements.encodingAmountCompartment.value);
    persistEncodingDisplayState();
    releaseEditPins();
    refreshEncodingCards();
  };
  const showAllAmounts = () => {
    const target = [...elements.list.children].find(row => row.classList.contains('is-outside-range'));
    elements.encodingAmountCompartment.value = 'all';
    applyAmountRangeChange();
    (target && !target.hidden ? (target.open ? target.querySelector('.receipt-store') : target.querySelector('summary')) : elements.encodingAmountCompartment)?.focus?.({ preventScroll: false });
  };
  const visibleReceiptRows = () => [...elements.list.children].filter(row => !row.hidden);
  const expandAllReceipts = () => { visibleReceiptRows().forEach(row => { row.open = true; }); };
  const collapseAllReceipts = () => {
    const rows = visibleReceiptRows();
    const nowHidden = releaseEditPins(rows);
    rows.forEach(row => { row.open = false; });
    refreshEncodingCards();
    const hidden = nowHidden.filter(row => row.hidden).map(row => row.dataset.receiptId || '');
    if (hidden.length) setFeedback(elements.encodingFeedback, releasedEncodingHiddenNotice(hidden), 'warning');
  };
  // Collapsing a pinned receipt that is outside the range hides it again; keep keyboard focus on a receipt that is still visible.
  const releasePinAfterCollapse = row => {
    const wasOutside = row.classList.contains('is-outside-range');
    const focusedInside = Boolean(globalThis.document?.activeElement && row.contains?.(globalThis.document.activeElement));
    const visibleRows = visibleReceiptRows(); const position = visibleRows.indexOf(row);
    delete row.dataset.filterPinned;
    refreshEncodingCards();
    if (!wasOutside || !row.hidden) return;
    setFeedback(elements.encodingFeedback, releasedEncodingHiddenNotice([row.dataset.receiptId || '']), 'warning');
    if (!focusedInside) return;
    const next = visibleReceiptRows().find(candidate => visibleRows.indexOf(candidate) > position) || visibleReceiptRows().at(-1);
    (next ? next.querySelector('summary') : elements.encodingAmountCompartment)?.focus?.({ preventScroll: true });
  };
  const applyReceiptStatusState = row => {
    const consumed = receiptStatus(row) === 'consumed';
    const held = receiptOnHold(row);
    row.classList.toggle('is-on-hold', held && !consumed);
    row.querySelector('.receipt-hold-badge').hidden = !held || consumed;
    setReceiptStatusTooltip(row.querySelector('.receipt-hold-badge'), statusTooltipText.onHold);
    const holdButton = row.querySelector('.toggle-receipt-hold');
    holdButton.hidden = consumed;
    holdButton.disabled = consumed || !row.dataset.receiptDbId;
    holdButton.textContent = held ? 'Release Hold' : 'Put On Hold';
    row.classList.toggle('is-consumed', consumed);
    row.querySelector('.receipt-status-badge').hidden = !consumed;
    setReceiptStatusTooltip(row.querySelector('.receipt-status-badge'), statusTooltipText.consumed);
    row.querySelector('.delete-receipt').hidden = consumed;
    row.querySelector('.delete-consumed').hidden = !consumed;
    row.querySelector('.restore-receipt').hidden = !consumed;
    row.querySelector('.contribute-store').hidden = consumed;
    row.querySelectorAll('input, select').forEach(field => { field.disabled = consumed; });
    refreshSummaryAccessibleName(row);
  };
  const refreshReceiptIds = () => {
    const rows = [...elements.list.children];
    let highestId = rows.reduce((highest, row) => Math.max(highest, Number(row.dataset.receiptId) || 0), 0);
    rows.forEach(row => {
      if (!Number(row.dataset.receiptId)) row.dataset.receiptId = String(++highestId);
      refreshSummary(row);
    });
    elements.receiptCount.textContent = rows.length ? `${rows.length} receipt${rows.length === 1 ? '' : 's'}` : 'No receipts added';
  };
  const showEmpty = () => {
    elements.resultTitle.textContent = 'Add receipts to begin';
    elements.resultAmount.textContent = '₱0.00';
    elements.difference.textContent = 'Enter a target and receipt amounts.';
    elements.keptReceipts.replaceChildren();
    elements.adminContent.textContent = 'Run a calculation to view the selection logic.';
    setUnsavedNotice(''); showExportBlockAction(null);
    updateResultSummary();
  };
  const optimizationEntries = () => [...elements.list.children].map((row, index) => {
    const receipt = { ...rowValues(row), status: receiptStatus(row), isOnHold: receiptOnHold(row) };
    receipt.receivedTransferId = row.dataset.receivedTransferId;
    return { row, index, receipt, sender: senders.get(receipt.receivedTransferId)?.key, receiptId: row.dataset.receiptId || String(index + 1), date: calendarReceiptDate(receipt.receiptDate), amount: toCents(receipt.amount) };
  });
  const updateEncodingStoreOptions = entries => {
    const selected = encodingFilterState.store;
    const stores = new Map();
    entries.forEach(({ receipt }) => {
      const label = readableOptimizationText(receipt.store);
      const key = normalizeOptimizationText(label);
      if (key && !stores.has(key)) stores.set(key, label);
    });
    // Never silently clear a currently selected filter because an unsaved store name changed.
    if (selected && !stores.has(selected)) stores.set(selected, selected);
    const choices = [...stores.entries()].sort((a, b) => a[1].localeCompare(b[1], undefined, { sensitivity: 'base' }));
    elements.encodingStoreFilter.replaceChildren(new Option('All stores', ''), ...choices.map(([key, label]) => new Option(label, key)));
    elements.encodingStoreFilter.value = selected;
  };
  const updateStoreOptions = entries => {
    const selected = toolbarState.store;
    const stores = new Map();
    entries.forEach(({ receipt }) => {
      const label = readableOptimizationText(receipt.store);
      const key = normalizeOptimizationText(label);
      if (key && !stores.has(key)) stores.set(key, label);
    });
    const options = [...stores.entries()].sort(([, first], [, second]) => first.localeCompare(second, undefined, { sensitivity: 'base' }));
    elements.optimizationStoreFilter.replaceChildren(new Option('All stores', ''), ...options.map(([key, label]) => new Option(label, key)));
    toolbarState.store = stores.has(selected) ? selected : '';
    elements.optimizationStoreFilter.value = toolbarState.store;
  };
  // ---- Manual Selection (CP10-C3E-4): the rules live in domain/manualSelection.js; this is the screen side. ----
  const rowByDbId = id => [...elements.list.children].find(row => row.dataset.receiptDbId === id);
  const savedReceiptsById = () => new Map(storeSourceReceipts.map(receipt => [receipt.dbId, receipt]));
  const setManualFeedback = (text = '', severity = '') => setFeedback(elements.manualFeedback, text, severity);
  // Export messages go to the panel of the active mode: the recommendation panel for Best Match, the manual panel for Manual Selection.
  // `mode` is the export session's own mode: a late answer must report to the mode that started the export, not to whichever mode is active by then.
  const setExportFeedback = (text = '', severity = '', mode = exportMode) => mode === 'manual' ? setManualFeedback(text, severity) : setFeedback(elements.difference, text, severity);
  let lastVisibleEntries = [];
  let pendingPickFocus = null;
  const shownEligibleIds = () => { const savedById = savedReceiptsById(); return lastVisibleEntries.filter(entry => manualEligibilityOf(entry.row.dataset.receiptDbId, savedById) === 'ok').map(entry => entry.row.dataset.receiptDbId); };
  const renderManualSummary = () => {
    if (!elements.manualSelectedCount) return;
    const summary = summarizeManual(manualIds, savedReceiptsById()); // exact integer centavos; the amounts are the SAVED ones, which is what an export would contain
    elements.manualSelectedCount.textContent = `${summary.count} of ${maximumManualSelection}`;
    elements.manualSelectedTotal.textContent = format(summary.validCents);
    elements.manualNoAmountGroup.hidden = summary.withoutAmount === 0;
    elements.manualNoAmount.textContent = summary.withoutAmount ? `${summary.withoutAmount} (not counted in the total)` : '';
    const hidden = hiddenSelectedCount(manualIds, lastVisibleEntries.map(entry => entry.row.dataset.receiptDbId));
    elements.manualHiddenGroup.hidden = hidden === 0;
    elements.manualHidden.textContent = hidden ? String(hidden) : '';
    elements.manualClearSelection.disabled = manualIds.length === 0;
    // The label says what a click will do: how many receipts it adds (never more than the room left), or that the selection is full.
    const shownIds = shownEligibleIds(); const fresh = shownIds.filter(id => !manualIds.includes(id)).length; const room = Math.max(0, maximumManualSelection - manualIds.length);
    const button = elements.manualSelectShown;
    if (fresh && !room) { button.textContent = 'Select shown (full)'; button.setAttribute?.('aria-label', `Select shown: the selection is full (${maximumManualSelection} of ${maximumManualSelection}). Deselect a receipt to make room.`); }
    else if (fresh > room) { button.textContent = `Select shown (adds ${room} of ${fresh})`; button.setAttribute?.('aria-label', `Select shown: adds the first ${room} of ${fresh} shown receipts in the current order, up to the limit of ${maximumManualSelection}`); }
    else { button.textContent = `Select shown (${fresh})`; button.setAttribute?.('aria-label', `Select shown: adds ${fresh} shown receipt${fresh === 1 ? '' : 's'}`); }
  };
  const toggleManualReceipt = (dbId, label, pick) => {
    // A stale or forged change event can never add a receipt that is not eligible now; deselecting is always allowed.
    if (!manualIds.includes(dbId) && manualEligibilityOf(dbId) !== 'ok') { if (pick) pick.checked = false; setManualFeedback(`${label} cannot be selected: it must be saved, Available and not On Hold.`, 'warning'); return refreshOptimizationCards(); }
    const result = toggleManual(manualIds, dbId);
    if (result.rejected === 'limit') { if (pick) pick.checked = false; return setManualFeedback(manualLimitMessage(), 'warning'); }
    setManualIds(result.ids);
    setManualFeedback(result.action === 'added' ? `${label} selected: number ${manualIds.indexOf(dbId) + 1} in the export order, ${manualIds.length} of ${maximumManualSelection} selected.` : `${label} deselected. ${manualIds.length} of ${maximumManualSelection} selected.`);
    pendingPickFocus = dbId;
    refreshOptimizationCards();
  };
  const selectShownReceipts = () => {
    const ids = shownEligibleIds();
    if (!ids.length) return setManualFeedback('No selectable receipts are shown. Consumed or On-Hold receipts and unsaved drafts cannot be selected.', 'warning');
    // Fills the remaining capacity from the shown receipts, in the visible sort order; never past the limit and never reordering what is already selected.
    const result = fillShown(manualIds, ids, maximumManualSelection);
    if (!result.added.length) return setManualFeedback(fillShownMessage(result, maximumManualSelection), result.wasFull && result.notAdded ? 'warning' : 'info');
    setManualIds(result.ids);
    setManualFeedback(fillShownMessage(result, maximumManualSelection), result.notAdded ? 'warning' : 'success');
    refreshOptimizationCards();
  };
  const clearManualSelection = async event => {
    if (!manualIds.length) return;
    const session = sessionGeneration; // the confirmation belongs to the session that asked (Issue #27): a late Yes never clears another account's selection
    if (manualIds.length >= 25 && !await confirmAction({ title: 'Clear the manual selection?', message: `This deselects all ${manualIds.length} receipts. Your receipts themselves are not changed.`, confirmLabel: 'Clear selection', cancelLabel: 'Keep selection', danger: true, trigger: event?.currentTarget })) return;
    if (session !== sessionGeneration) return;
    setManualIds([]);
    setManualFeedback('Manual selection cleared.');
    refreshOptimizationCards();
    elements.manualSelectShown?.focus?.({ preventScroll: true });
  };
  // The mode only changes what is shown and exported; both selections stay exactly as they were.
  const applyExportModeView = () => {
    const manual = exportMode === 'manual';
    if (elements.exportModeBestMatch) elements.exportModeBestMatch.checked = !manual;
    if (elements.exportModeManual) elements.exportModeManual.checked = manual;
    if (elements.bestMatchCard) elements.bestMatchCard.hidden = manual;
    if (elements.bestMatchResult) elements.bestMatchResult.hidden = manual;
    if (elements.manualPanel) elements.manualPanel.hidden = !manual;
    if (elements.optimizationHeading) elements.optimizationHeading.textContent = studio ? 'Receipt optimization' : manual ? 'My Receipt Manual Selection' : 'My Receipt Optimization';
  };
  const setExportMode = mode => {
    exportMode = mode === 'manual' ? 'manual' : 'best-match';
    applyExportModeView();
    showExportBlockAction(null);
    refreshOptimizationCards();
  };
  const refreshOptimizationCards = () => {
    // Receipts that were deleted, Consumed elsewhere or removed from the list can no longer stay selected; say so instead of dropping them silently.
    const savedById = savedReceiptsById();
    const pruned = pruneManual(manualIds, id => Boolean(rowByDbId(id)) && manualEligibilityOf(id, savedById) === 'ok');
    if (pruned.removed.length) {
      setManualIds(pruned.ids);
      setManualFeedback(`${pruned.removed.length} selected receipt${pruned.removed.length === 1 ? ' is' : 's are'} no longer selectable (Consumed, On Hold or missing) and ${pruned.removed.length === 1 ? 'was' : 'were'} removed from the selection.`, 'warning');
    }
    const entries = optimizationEntries();
    showSource('optimization', toolbarState, entries);
    updateStoreOptions(entries);
    syncToolbarControls();
    const { visible, validation } = buildOptimizationView(entries, toolbarState);
    const fragment = document.createDocumentFragment();
    if (!entries.length) {
      const empty = document.createElement('p');
      empty.className = 'optimization-empty';
      empty.textContent = 'No receipts have been encoded yet.';
      fragment.append(empty);
    } else if (!visible.length) {
      const empty = document.createElement('p');
      empty.className = 'optimization-empty';
      empty.textContent = 'No receipts match the current search and filters.';
      fragment.append(empty);
    }
    lastVisibleEntries = visible;
    const manualMode = exportMode === 'manual';
    const picks = new Map();
    visible.forEach(entry => {
      const card = elements.optimizationTemplate.content.firstElementChild.cloneNode(true);
      const selected = selectionIncludesRow(entry.row);
      const consumed = entry.receipt.status === 'consumed';
      const held = entry.receipt.isOnHold === true && !consumed;
      card.querySelector('.compact-hold-status').hidden = !held;
      card.classList.toggle('is-on-hold', held);
      card.querySelector('.compact-store').textContent = entry.receipt.store.trim() || 'Store not set';
      if (entry.row.dataset.receivedTransferId) addTransferBadge(card.querySelector('.compact-store'));
      card.querySelector('.compact-date').textContent = formatDate(entry.receipt.receiptDate);
      // A blank amount is shown as "No amount" in Manual Selection (it is valid there and must never look like zero).
      card.querySelector('.compact-amount').textContent = manualMode && parseMoneyAmount(entry.receipt.amount).blank ? 'No amount' : format(entry.amount);
      card.querySelector('.compact-status').hidden = !consumed;
      card.querySelector('.selected-badge').hidden = !selected;
      if (manualMode && selected) card.querySelector('.selected-badge').textContent = `Selected · ${manualPosition(entry.row)}`;
      card.classList.toggle('has-manual-pick', manualMode);
      const pick = card.querySelector('.manual-select');
      pick.hidden = !manualMode;
      if (manualMode) {
        const dbId = entry.row.dataset.receiptDbId;
        const eligibility = manualEligibilityOf(dbId, savedById);
        const label = `Receipt ${entry.receiptId}`;
        pick.checked = selected;
        // At the limit, receipts that are not selected cannot be added (selected ones stay enabled so they can be deselected and re-open a slot).
        const atCapacity = eligibility === 'ok' && !selected && manualIds.length >= maximumManualSelection;
        pick.disabled = eligibility !== 'ok' || atCapacity;
        pick.setAttribute('aria-label', atCapacity ? `${label} cannot be selected: the limit of ${maximumManualSelection} receipts is reached. Deselect a receipt first` : eligibility === 'ok' ? `Select ${label}, ${entry.receipt.store.trim() || 'Store not set'}` : eligibility === 'consumed' ? `${label} is Consumed and cannot be selected` : eligibility === 'on-hold' ? `${label} is On Hold and cannot be selected until released` : eligibility === 'missing' ? `${label} no longer exists in your saved receipts and cannot be selected` : eligibility === 'unavailable' ? `${label} is not Available and cannot be selected` : `${label} is not saved yet. Save it before selecting it`);
        if (eligibility === 'ok') { pick.addEventListener('change', () => toggleManualReceipt(dbId, label, pick)); picks.set(dbId, pick); }
      }
      card.classList.toggle('is-selected', selected);
      card.classList.toggle('is-consumed', consumed);
      card.dataset.receiptIndex = String(entry.index);
      card.querySelector('.compact-edit').hidden = consumed;
      card.querySelector('.compact-restore').hidden = !consumed;
      if (consumed) card.querySelector('.compact-restore').addEventListener('click', event => restoreReceipt(entry.index, event.currentTarget));
      else card.querySelector('.compact-edit').addEventListener('click', event => openEditModal(entry.index, event.currentTarget));
      studio?.decorateRow(card, entry.receipt);
      fragment.append(card);
    });
    elements.optimizationList.replaceChildren(fragment);
    if (pendingPickFocus) { picks.get(pendingPickFocus)?.focus?.({ preventScroll: true }); pendingPickFocus = null; } // the list was rebuilt: keep keyboard focus on the same receipt
    const activeSource = exportSource();
    const hiddenSelected = activeSource ? activeSource.entries.filter(item => !visible.some(entry => selectionEntryMatchesRow(item, entry.row))).length : 0;
    elements.optimizationResultCount.textContent = `Showing ${visible.length} of ${entries.length} receipt${entries.length === 1 ? '' : 's'}`;
    elements.optimizationFilterStatus.hidden = !hasActiveToolbarState(toolbarState);
    elements.optimizationFilterStatus.textContent = hasActiveToolbarState(toolbarState) ? 'Filters active' : '';
    elements.clearOptimizationFilters.hidden = !hasActiveToolbarState(toolbarState);
    elements.clearOptimizationSearch.hidden = !toolbarState.search;
    elements.optimizationRangeValidation.hidden = !validation.message;
    elements.optimizationRangeValidation.textContent = validation.message;
    elements.optimizationHiddenSelected.hidden = hiddenSelected === 0;
    elements.optimizationHiddenSelected.textContent = hiddenSelected ? `${hiddenSelected} selected receipt${hiddenSelected === 1 ? ' is' : 's are'} hidden by the current filters.` : '';
    updateExportAction();
  };
  const setWorkspace = workspace => {
    const encoding = workspace !== 'optimization';
    if (encoding) cancelCalculation('left'); // the calculation belongs to Receipt Optimization: leaving it for Encoding stops it
    elements.encodingWorkspace.hidden = !encoding;
    elements.optimizationWorkspace.hidden = encoding;
    elements.encodingTab.setAttribute('aria-selected', String(encoding));
    elements.optimizationTab.setAttribute('aria-selected', String(!encoding));
    if (!encoding) refreshOptimizationCards();
  };
  const setModuleVisible = visible => {
    if (!visible) cancelCalculation('left');
    elements.receiptWorkspaceSwitcher.hidden = !visible;
    elements.receiptStatusControl.hidden = !visible;
    if (!visible) { elements.encodingWorkspace.hidden = true; elements.optimizationWorkspace.hidden = true; }
  };
  const closeEditModal = () => {
    elements.editModal.hidden = true;
    delete elements.editModal.dataset.receiptIndex;
    modalFocus?.close(elements.editModal, { fallback: elements.optimizationSearch });
  };
  // Optimization cards are rebuilt after a correction, so the original Edit button is replaced; focus returns to the same receipt's new Edit button.
  const restoreEditTriggerFocus = index => {
    const edit = elements.optimizationList.querySelector?.(`[data-receipt-index="${index}"] .compact-edit`);
    (edit && !edit.hidden ? edit : elements.optimizationSearch)?.focus?.({ preventScroll: true });
  };
  // The originating Edit button is passed explicitly: browsers do not focus a clicked button everywhere, so document.activeElement is not a reliable trigger.
  const openEditModal = (index, trigger = document.activeElement) => {
    const row = elements.list.children[index];
    if (!row || receiptStatus(row) === 'consumed') return;
    setFeedback(elements.editFeedback);
    const receipt = rowValues(row);
    elements.editModal.dataset.receiptIndex = String(index);
    elements.editAmount.value = receipt.amount;
    elements.editReceiptDate.value = receipt.receiptDate;
    elements.editVat.value = receipt.vat;
    elements.editInvoice.value = receipt.invoice;
    elements.editStore.value = receipt.store;
    elements.editAddress.value = receipt.address;
    elements.editTin.value = receipt.tin;
    elements.editModal.hidden = false;
    modalFocus?.open(elements.editModal, { trigger, fallback: elements.optimizationSearch, onEscape: closeEditModal });
    elements.editStore.focus();
  };
  const installStoreAutocomplete = row => {
    const input = row.querySelector('.receipt-store');
    const list = row.querySelector('.store-suggestions');
    const listId = `store-suggestions-${++storeSuggestionSequence}`;
    let suggestions = [];
    let activeIndex = -1;
    let closeTimer;
    list.id = listId;
    input.setAttribute('aria-controls', listId);
    const closeSuggestions = () => {
      suggestions = [];
      activeIndex = -1;
      list.replaceChildren();
      list.hidden = true;
      input.setAttribute('aria-expanded', 'false');
      input.removeAttribute('aria-activedescendant');
    };
    const selectSuggestion = profile => {
      if (receiptStatus(row) === 'consumed') return;
      const values = applyStoreProfileSnapshot(rowValues(row), profile);
      input.value = values.store;
      row.querySelector('.receipt-address').value = values.address;
      row.querySelector('.receipt-tin').value = formatTinForDisplay(values.tin);
      row.querySelector('.receipt-vat').value = values.vat;
      refreshSummary(row);
      refreshAvailableSummary(); // programmatic values emit no input event: refresh the unsaved flag and count here
      clearSelection();
      refreshOptimizationCards();
      closeSuggestions();
      input.focus({ preventScroll: true });
    };
    const renderSuggestions = () => {
      const fragment = document.createDocumentFragment();
      list.replaceChildren();
      if (!suggestions.length) return closeSuggestions();
      suggestions.forEach((profile, index) => {
        const option = document.createElement('li');
        option.id = `${listId}-option-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(index === activeIndex));
        option.className = 'store-suggestion';
        option.classList.toggle('is-active', index === activeIndex);
        const name = document.createElement('strong');
        name.textContent = profile.store;
        option.append(name);
        const details = [profile.source === 'shared' ? 'Company' : 'My receipt history', describeStoreProfile(profile)].filter(Boolean).join(' · ');
        if (details) { const meta = document.createElement('span'); meta.textContent = details; option.append(meta); }
        option.addEventListener('mousedown', event => { event.preventDefault(); selectSuggestion(profile); });
        fragment.append(option);
      });
      list.append(fragment);
      list.hidden = false;
      input.setAttribute('aria-expanded', 'true');
      if (activeIndex >= 0) input.setAttribute('aria-activedescendant', `${listId}-option-${activeIndex}`);
      else input.removeAttribute('aria-activedescendant');
    };
    const updateSuggestions = () => {
      activeIndex = -1;
      suggestions = findStoreSuggestions(combinedStoreProfiles(), input.value);
      renderSuggestions();
    };
    input.addEventListener('input', updateSuggestions);
    input.addEventListener('focus', () => { if (input.value.trim()) updateSuggestions(); });
    input.addEventListener('blur', () => { closeTimer = setTimeout(closeSuggestions, 120); });
    input.addEventListener('keydown', event => {
      if (event.key === 'Escape') { if (!list.hidden) { event.preventDefault(); closeSuggestions(); } return; }
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Enter') return;
      // Ctrl+Enter is the Add Receipt shortcut: it must never accept a highlighted suggestion (plain Enter still does).
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) return;
      if (!suggestions.length) updateSuggestions();
      if (!suggestions.length) return;
      if (event.key === 'Enter') {
        if (activeIndex >= 0) { event.preventDefault(); selectSuggestion(suggestions[activeIndex]); }
        return;
      }
      event.preventDefault();
      activeIndex = (activeIndex + (event.key === 'ArrowDown' ? 1 : -1) + suggestions.length) % suggestions.length;
      renderSuggestions();
    });
    list.addEventListener('mousedown', () => clearTimeout(closeTimer));
  };
  // The user may place a SAVED Available receipt On Hold without changing its
  // lifecycle status. Disallow toggles while this editor has unsaved fields, so
  // a stale-tab action cannot silently mask edits or an older timestamp.
  const toggleReceiptHold = async (row, trigger) => {
    const id = row.dataset.receiptDbId;
    if (!currentUser || !id || receiptStatus(row) !== 'available' || trigger.disabled) return;
    if (rowHasUnsavedExportChanges(row)) {
      setFeedback(elements.encodingFeedback, `Save Receipt ${row.dataset.receiptId} before changing its Hold status. Your unsaved edits were preserved.`, 'warning');
      return;
    }
    const expectedUpdatedAt = row.dataset.receiptUpdatedAt;
    if (!expectedUpdatedAt) {
      setFeedback(elements.encodingFeedback, 'Could not verify the last saved time. Reload this receipt before changing Hold.', 'warning');
      return;
    }
    const desired = !receiptOnHold(row);
    const generation = sessionGeneration;
    trigger.disabled = true;
    try {
      const saved = await receiptService.setReceiptOnHold(id, desired, expectedUpdatedAt);
      if (generation !== sessionGeneration || !currentUser) return;
      row.dataset.receiptOnHold = saved.isOnHold === true ? '1' : '0';
      row.dataset.receiptUpdatedAt = saved.updatedAt || '';
      upsertStoreSourceReceipt(saved);
      clearSelection(); // changing the candidate pool makes an old Best Match result stale
      showEmpty();
      applyReceiptStatusState(row);
      refreshEncodingCards();
      refreshOptimizationCards(); // prunes held Manual Selection IDs
      setFeedback(elements.encodingFeedback, `Receipt ${row.dataset.receiptId} ${desired ? 'placed On Hold and excluded from optimization, manual selection and export.' : 'released from Hold and available for optimization.'}`, 'success');
    } catch (error) {
      if (generation !== sessionGeneration) return;
      setFeedback(elements.encodingFeedback, `Could not change Receipt ${row.dataset.receiptId} Hold status: ${error.message}`, 'error');
    } finally {
      if (generation === sessionGeneration) applyReceiptStatusState(row);
    }
  };
  const addReceipt = (values = {}, { refresh = true } = {}) => {
    const row = elements.template.content.firstElementChild.cloneNode(true);
    makeTemplateIdsUnique(row, `receipt-${++receiptDomSequence}`);
    installReceiptSummaryTooltips(row);
    if (values.dbId) row.dataset.receiptDbId = values.dbId;
    if (values.receivedTransferId) row.dataset.receivedTransferId = values.receivedTransferId;
    if (values.updatedAt) row.dataset.receiptUpdatedAt = values.updatedAt;
    row.dataset.receiptStatus = normalizeReceiptStatus(values.status);
    row.dataset.receiptOnHold = values.isOnHold === true ? '1' : '0';
    if (values.dbId) row.dataset.persistedStoreFingerprint = persistedStoreFingerprint(values);
    for (const [key, value] of Object.entries(values)) { const field = row.querySelector(`.receipt-${key}`); if (field) field.value = value; }
    row.querySelector('.toggle-receipt-hold').addEventListener('click', event => toggleReceiptHold(row, event.currentTarget));
    row.querySelector('.receipt-photo').addEventListener('change', event => { const file = event.currentTarget.files[0]; if (file) { const session = sessionGeneration; scanPrintedDetails(file, row, target => { if (session !== sessionGeneration) return; refreshSummary(target); refreshAvailableSummary(); }); } }); // the scan fills fields after it returns: refresh the unsaved flag and count then
    row.querySelector('.delete-receipt').addEventListener('click', createReceiptDeleteHandler({
      row,
      triggerFallback: elements.floatingAdd,
      getSession: () => sessionGeneration,
      getCurrentUser: () => currentUser,
      getReceiptStatus: () => receiptStatus(row),
      hasDraftContent: () => Object.values(rowValues(row)).some(value => String(value || '').trim()) || row.querySelector('.receipt-photo').files.length > 0,
      confirmAction,
      deleteReceipt: id => receiptService.deleteReceipt(id),
      removeStoreSourceReceipt,
      clearSelection,
      refreshReceiptIds,
      refreshEncodingCards,
      refreshOptimizationCards,
      setFeedback,
      feedbackTarget: elements.encodingFeedback
    }));
    row.querySelector('.contribute-store').addEventListener('click', async event => {
      if (receiptStatus(row) === 'consumed') return;
      const values = rowValues(row);
      if (!currentUser || !values.store.trim() || (!values.address.trim() && !values.tin.trim())) return setFeedback(elements.encodingFeedback, 'Add a Store Name and either an Address or TIN before contributing.', 'warning');
      const candidate = { storeName: values.store, address: values.address, tin: values.tin, vat: values.vat };
      const resolution = resolveSharedContributionCandidate(candidate, sharedStoreProfiles);
      if (resolution.status === 'existing') return setFeedback(elements.encodingFeedback, 'This store already exists in the Company Store Directory.', 'info');
      if (resolution.status === 'ambiguous') return setFeedback(elements.encodingFeedback, 'Multiple Company profiles match. Add an Address or TIN before contributing.', 'warning');
      event.currentTarget.disabled = true;
      const generation = sessionGeneration; // an answer for an earlier session says nothing under the next account
      const contributor = currentUser;
      try {
        await sharedStoreService.contributeSharedStore(candidate, contributor.id);
        if (generation !== sessionGeneration) return;
        await reloadSharedStores(generation);
        if (generation !== sessionGeneration) return;
        setFeedback(elements.encodingFeedback, 'Store added to the Company Store Directory.', 'success');
      } catch (error) {
        if (generation !== sessionGeneration) return;
        if (error?.name === 'SharedStoreDuplicateError') { await reloadSharedStores(generation); if (generation !== sessionGeneration) return; resolveSharedContributionCandidate(candidate, sharedStoreProfiles); setFeedback(elements.encodingFeedback, 'This store was already added to the Company Store Directory.', 'info'); }
        else setFeedback(elements.encodingFeedback, `Could not add this store: ${error.message}`, 'error');
      } finally { event.currentTarget.disabled = false; }
    });
    row.querySelector('.restore-receipt').addEventListener('click', event => restoreReceipt([...elements.list.children].indexOf(row), event.currentTarget));
    row.querySelector('.delete-consumed').addEventListener('click', createConsumedDeleteHandler({
      row,
      triggerFallback: elements.receiptStatusFilter,
      getSession: () => sessionGeneration,
      getCurrentUser: () => currentUser,
      getReceiptStatus: () => receiptStatus(row),
      confirmAction,
      deleteConsumedReceipt: id => receiptService.deleteConsumedReceipt(id),
      removeStoreSourceReceipt,
      clearSelection,
      refreshReceiptIds,
      refreshEncodingCards,
      refreshOptimizationCards,
      setFeedback,
      feedbackTarget: elements.encodingFeedback
    }));
    installStoreAutocomplete(row);
    attachTinFormatter(row.querySelector('.receipt-tin')); // before the field's other input listeners, so they see the formatted value
    attachOptionCombobox({ input: row.querySelector('.receipt-expenseAccount'), list: row.querySelector('.receipt-expenseAccount-options'), options: expenseAccountOptions, label: expenseFieldLabels.expenseAccount });
    attachOptionCombobox({ input: row.querySelector('.receipt-classification'), list: row.querySelector('.receipt-classification-options'), options: classificationOptions, label: expenseFieldLabels.classification });
    const storeInput = row.querySelector('.receipt-store');
    row.querySelectorAll('input, select').forEach(field => {
      const refreshView = () => { clearSaveSummary(); if (!row.hidden) pinReceipt(row); refreshSummary(row); clearSelection(); refreshEncodingCards(); refreshOptimizationCards(); };
      // Typing in Store keeps the existing "no clearSelection until blur" behavior, but it must still stop a calculation that is running on the old values.
      field.addEventListener('input', field === storeInput ? () => { cancelCalculation('changed'); clearSaveSummary(); if (!row.hidden) pinReceipt(row); refreshSummary(row); refreshAvailableSummary(); } : refreshView);
      field.addEventListener('change', refreshView);
    });
    row.addEventListener('toggle', () => { refreshToggle(row); if (!row.open && row.dataset.filterPinned) releasePinAfterCollapse(row); });
    elements.list.append(row);
    applyReceiptStatusState(row);
    if (refresh) { refreshReceiptIds(); refreshEncodingCards(); refreshOptimizationCards(); }
    return row;
  };
  const isBlankUnsavedReceipt = row => !row.dataset.receiptDbId && Object.values(rowValues(row)).every(value => !String(value || '').trim());
  const prefersReducedMotion = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  // Store name is the first field of a new receipt (same order as Monthly Filing): expand it, bring it into view, then focus Store (focus never scrolls on its own).
  const focusReceiptForEncoding = row => {
    row.open = true;
    requestAnimationFrame(() => {
      row.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      row.querySelector('.receipt-store').focus({ preventScroll: true });
    });
  };
  // Reuse a blank unsaved receipt (visible ones first) instead of stacking up blanks. The receipt is pinned so it stays visible while it is edited,
  // even outside the selected amount range (a notice explains this). Only the Available/Consumed view can still hide it, and then it is not focused.
  const addReceiptForEncoding = () => {
    const rows = [...elements.list.children];
    const row = rows.find(candidate => isBlankUnsavedReceipt(candidate) && !candidate.hidden) || rows.find(isBlankUnsavedReceipt) || addReceipt();
    pinReceipt(row); refreshEncodingCards();
    if (row.hidden) return setFeedback(elements.encodingFeedback, 'The new receipt is hidden by the current view. Choose Available or All in View receipts to see it.', 'warning');
    setFeedback(elements.encodingFeedback);
    focusReceiptForEncoding(row);
  };
  const candidateMessage = candidate => {
    const details = [candidate.address && `Address: ${candidate.address}`, candidate.tin && `TIN: ${candidate.tin}`].filter(Boolean);
    return `“${candidate.storeName}” is not currently in the Company Directory. Adding it will make its store details available to other users.${details.length ? ` ${details.join(' · ')}` : ''}`;
  };
  // The save's own user and liveness check (mine) are passed in: a prompt, contribution or message that belongs to an ended session never reaches the next account.
  const contributeAfterReceiptSave = async (candidate, user, mine) => {
    try {
      await sharedStoreService.contributeSharedStore(candidate, user.id);
      if (!mine()) return;
      await reloadSharedStores();
      if (!mine()) return;
      setFeedback(elements.encodingFeedback, 'Receipt saved. Store added to the Company Directory.', 'success');
    } catch (error) {
      if (!mine()) return;
      if (error?.name === 'SharedStoreDuplicateError') {
        await reloadSharedStores();
        if (!mine()) return;
        setFeedback(elements.encodingFeedback, 'Receipt saved. This store is already in the Company Directory.', 'success');
      } else {
        setFeedback(elements.encodingFeedback, `Receipt saved, but the store could not be added to the Company Directory: ${error.message}`, 'warning');
      }
    }
  };
  const processPostSaveDirectoryCandidates = async (candidates, user, mine) => {
    for (const decision of deduplicateDirectoryCandidates(candidates)) {
      if (!mine()) return;
      if (decision.status === 'ambiguous') {
        setFeedback(elements.encodingFeedback, 'Receipt saved. Multiple Company profiles match this store; add more identifying information before adding it to the directory.', 'warning');
        continue;
      }
      if (decision.status !== 'new') continue;
      const confirmed = await confirmAction({
        title: 'Add store to Company Directory?',
        message: candidateMessage(decision.candidate),
        confirmLabel: 'Add to Company Directory',
        cancelLabel: 'Keep in My Receipt History',
        trigger: elements.saveDraft
      });
      if (!mine()) return;
      if (!confirmed) {
        setFeedback(elements.encodingFeedback, 'Receipt saved. Store kept in My Receipt History.', 'success');
        continue;
      }
      await contributeAfterReceiptSave(decision.candidate, user, mine);
    }
  };
  // ---- Save: dirty-only persistence with real progress (Issue #24) ----
  // The Save progress is shown twice: a visible counter that follows every real write, and a screen-reader line that only speaks at the start, at each quarter and at the end.
  const pluralReceipts = count => `${count} receipt${count === 1 ? '' : 's'}`;
  const showSaveProgress = (text, { speak = '', busy = false } = {}) => {
    if (elements.saveProgress) { elements.saveProgress.hidden = !text; elements.saveProgress.dataset.busy = busy ? '1' : ''; if (elements.saveProgressText) elements.saveProgressText.textContent = text; }
    if (speak && elements.saveProgressLive) elements.saveProgressLive.textContent = speak;
    elements.saveDraft.setAttribute?.('aria-busy', String(Boolean(savePending && text)));
  };
  const clearSaveSummary = () => { if (!savePending && elements.saveProgress && !elements.saveProgress.hidden) showSaveProgress(''); };
  // What Save must write: modified saved receipts and new receipts with content, judged by the same authoritative comparison as the unsaved flags and the export preflight
  // (unsavedKind). A saved receipt whose saved record is unknown cannot be proven unchanged, so it is written. Unchanged, blank and Consumed receipts are never written.
  // Saved receipts that are unchanged but whose store details were never offered to the Company Directory (an earlier batch failed before its prompts) still get a decision.
  const planSave = () => {
    const work = []; const directoryOnly = [];
    [...elements.list.children].forEach(row => {
      if (receiptStatus(row) === 'consumed' || isBlankUnsavedReceipt(row)) return;
      const dbId = row.dataset.receiptDbId;
      const values = rowValues(row); // an immutable snapshot: edits made while the save runs are never written by this save, and stay flagged as unsaved
      if (!dbId || !savedReceiptFor(row) || unsavedKind(row)) { work.push({ row, values, dbId, previousFingerprint: row.dataset.persistedStoreFingerprint }); return; }
      const decision = postSaveDirectoryDecision({ values, previousFingerprint: row.dataset.persistedStoreFingerprint, profiles: sharedStoreProfiles });
      if (decision.status === 'new' || decision.status === 'ambiguous') directoryOnly.push({ row, fingerprint: decision.fingerprint, decision });
    });
    return { work, directoryOnly };
  };
  // A failed create may still have been committed (the answer can be lost after the insert), so before such a receipt is created again the account is read once.
  // Equal content is NOT proof that a receipt in the account is this one: it could be a separate identical receipt added elsewhere. So a receipt is never linked silently:
  //   - nothing matches: the check found no copy at that moment, and the receipt is saved again (said plainly afterwards);
  //   - exactly one Available match: the user is asked whether it is the same receipt (link) or a separate one (save as new), or to leave it unsaved;
  //   - several matches, or a match that is not Available (Consumed or another status): it is never linked or edited; the user may only save a new receipt or leave it.
  // A receipt the user leaves unsaved stays unconfirmed and is asked about again at the next Save.
  const reconcileUncertainCreates = async mine => {
    const pending = [...elements.list.children].filter(row => uncertainCreates.has(row) && !row.dataset.receiptDbId);
    if (!pending.length) return { ok: true, adopted: [], recreated: [] };
    let everything;
    try { everything = await receiptService.loadReceipts(); } catch (error) { return { ok: false, severity: 'error', message: `Could not check whether an earlier attempt already saved a new receipt: ${String(error?.message || 'Unknown error').replace(/[.\s]+$/, '')}. Nothing was saved; try again.` }; }
    if (!mine()) return { aborted: true };
    const known = new Set(storeSourceReceipts.map(receipt => receipt.dbId)); const claimed = new Set(); const adopted = []; const recreated = []; const decidedNew = [];
    const stop = (row, why) => ({ ok: false, severity: 'warning', message: `Nothing was saved. Receipt ${row.dataset.receiptId} is still unsaved${why ? ` (${why})` : ''}; save again when you are ready to decide.` });
    for (const row of pending) {
      const label = `Receipt ${row.dataset.receiptId}`;
      const values = uncertainCreates.get(row);
      const matches = everything.filter(candidate => !known.has(candidate.dbId) && !claimed.has(candidate.dbId) && changedWorkbookFields(candidate, values, { includeUpdatedAt: false }).length === 0);
      if (!matches.length) { recreated.push(row.dataset.receiptId); decidedNew.push(row); continue; }
      const onlyAvailable = matches.length === 1 && matches[0].status === 'available';
      if (onlyAvailable) {
        const link = await confirmAction({ title: 'Is this the same receipt?', message: `An earlier attempt to save ${label} did not report success. Your account already holds a receipt with exactly the same details that this page did not know about. It may be the earlier attempt, or it may be a separate identical receipt (for example added from another device). Link ${label} to it, or save ${label} as a new receipt.`, confirmLabel: `Link ${label} to the saved receipt`, cancelLabel: 'Do not link', trigger: elements.saveDraft });
        if (!mine()) return { aborted: true };
        if (link) {
          const [match] = matches; claimed.add(match.dbId);
          row.dataset.receiptDbId = match.dbId;
          if (match.updatedAt) row.dataset.receiptUpdatedAt = match.updatedAt;
          upsertStoreSourceReceipt(match);
          applyUnsavedKind(row, unsavedKind(row));
          uncertainCreates.delete(row);
          adopted.push(row.dataset.receiptId);
          continue;
        }
      }
      const reason = onlyAvailable ? 'it matches a receipt already in your account' : matches.length > 1 ? `${matches.length} receipts in your account look identical to it` : `an identical receipt in your account is ${matches[0].status === 'consumed' ? 'Consumed' : 'not Available'}`;
      const saveNew = await confirmAction({ title: 'Save as a new receipt?', message: `${label}: ${reason.charAt(0).toUpperCase()}${reason.slice(1)}. ${onlyAvailable ? '' : 'It cannot be linked or edited from here. '}Saving it as a new receipt will create another receipt with the same details; leaving it unsaved keeps your entry on screen and changes nothing in your account.`, confirmLabel: 'Save as a new receipt', cancelLabel: 'Leave unsaved', trigger: elements.saveDraft });
      if (!mine()) return { aborted: true };
      if (!saveNew) return stop(row, reason);
      decidedNew.push(row);
    }
    decidedNew.forEach(row => uncertainCreates.delete(row)); // only now: a Save the user abandoned part-way leaves every undecided receipt unconfirmed
    return { ok: true, adopted, recreated };
  };
  const adoptedNotice = adopted => adopted.length ? `${adopted.length === 1 ? `Receipt ${adopted[0]} was` : `Receipts ${adopted.join(', ')} were`} linked to ${adopted.length === 1 ? 'the matching receipt' : 'the matching receipts'} already in your account, as you chose, so ${adopted.length === 1 ? 'it was' : 'they were'} not saved twice.` : '';
  const recreatedNotice = recreated => recreated.length ? `A check of your account just now found no matching copy of ${recreated.length === 1 ? `Receipt ${recreated[0]}` : `Receipts ${recreated.join(', ')}`}, so ${recreated.length === 1 ? 'it was' : 'they were'} saved again.` : '';
  const removedNotice = count => count ? `${count === 1 ? 'A receipt you removed from the list was' : `${count} receipts you removed from the list were`} already being saved and ${count === 1 ? 'was' : 'were'} saved anyway; refresh the page to see ${count === 1 ? 'it' : 'them'}.` : '';
  const saveDraft = async () => {
    if (savePending) return;
    if (!currentUser) return setFeedback(elements.encodingFeedback, 'Please sign in before saving receipts.', 'warning');
    savePending = true;
    elements.saveDraft.disabled = true;
    const generation = saveGeneration; const mine = () => generation === saveGeneration;
    const user = currentUser; // a save belongs to the account and session that started it
    try {
      const invalidRow = [...elements.list.children].find(row => receiptStatus(row) !== 'consumed' && !isBlankUnsavedReceipt(row) && amountProblem(row));
      if (invalidRow) {
        invalidRow.open = true; pinReceipt(invalidRow); refreshEncodingCards();
        setFeedback(elements.encodingFeedback, `Could not save receipt changes. ${rowAmountMessage(invalidRow, amountProblem(invalidRow))} Nothing was saved; correct the amount and save again.${invalidRow.hidden ? ' This receipt is hidden by the View receipts filter (your filter was not changed); choose Available or All to see it.' : ''}`, 'error');
        // A receipt hidden by the Available/Consumed view cannot take focus: send focus to the control that explains why instead.
        (invalidRow.hidden ? elements.receiptStatusFilter : invalidRow.querySelector('.receipt-amount')).focus?.({ preventScroll: false });
        return;
      }
      const reconciled = await reconcileUncertainCreates(mine);
      if (reconciled.aborted || !mine()) return;
      if (!reconciled.ok) { showSaveProgress(''); setFeedback(elements.encodingFeedback, reconciled.message, reconciled.severity || 'error'); return; }
      const { work, directoryOnly } = planSave();
      const total = work.length;
      if (!total && !directoryOnly.length) {
        showSaveProgress('');
        if (reconciled.adopted.length) setFeedback(elements.encodingFeedback, adoptedNotice(reconciled.adopted), 'success');
        else setFeedback(elements.encodingFeedback, 'No changes to save.', 'info');
        return;
      }
      const itemByRow = new Map(work.map(item => [item.row, item]));
      const inList = row => [...elements.list.children].includes(row);
      let completed = 0; let removed = 0; let orphaned = 0; let nextAnnouncement = Math.max(1, Math.ceil(total / 4));
      if (total) showSaveProgress(`Saving 0 of ${total}`, { speak: `Saving ${pluralReceipts(total)}.`, busy: true });
      const { persisted, candidates, error } = await persistReceiptsBeforeDirectoryPrompts(work.map(item => item.row), async row => {
        const item = itemByRow.get(row);
        if (!mine()) throw new Error('You were signed out or switched accounts, so the remaining receipts were not saved.');
        if (!inList(row)) { removed += 1; return undefined; } // taken off the list before its turn: never write it
        let saved;
        try { saved = item.dbId ? await receiptService.updateReceipt(item.dbId, item.values, user.id) : await receiptService.createReceipt(item.values, user.id); }
        catch (failure) { if (!item.dbId && mine()) uncertainCreates.set(row, item.values); throw failure; } // a failed create may still have been committed
        if (!mine()) throw new Error('You were signed out or switched accounts while saving; the remaining receipts were not saved.'); // never apply this answer to another session
        completed += 1;
        if (!inList(row)) { orphaned += 1; return undefined; } // removed while its write was in flight: the write happened, but nothing is applied to a card that is gone
        row.dataset.receiptDbId = saved.dbId;
        if (saved.updatedAt) row.dataset.receiptUpdatedAt = saved.updatedAt;
        upsertStoreSourceReceipt(saved);
        applyUnsavedKind(row, unsavedKind(row)); // only a write the database confirmed clears this card; edits made meanwhile keep it flagged
        showSaveProgress(`Saving ${completed} of ${total}`, { busy: true, ...(completed >= nextAnnouncement && completed < total ? { speak: `Saved ${completed} of ${total}.` } : {}) });
        if (completed >= nextAnnouncement) nextAnnouncement += Math.max(1, Math.ceil(total / 4));
        const fingerprint = persistedStoreFingerprint(item.values);
        return { row, fingerprint, decision: postSaveDirectoryDecision({ values: item.values, previousFingerprint: item.previousFingerprint, profiles: sharedStoreProfiles }) };
      });
      if (!mine()) return; // the session changed: nothing here may touch the new session's screen
      const notices = [adoptedNotice(reconciled.adopted), removedNotice(orphaned)].filter(Boolean).join(' '); // the feedback line keeps its wording; what the check established is stated in the progress status
      if (error) {
        // Earlier rows may already be saved: refresh the saved total, count and unsaved indicator (edit pins and drafts stay as they are).
        refreshEncodingCards();
        refreshOptimizationCards();
        const left = total - completed - removed;
        const unconfirmed = [...elements.list.children].filter(row => uncertainCreates.has(row)).length;
        // The counts live in the progress status (visible and spoken); the error line keeps its wording.
        const detail = unconfirmed ? ` (${unconfirmed} new receipt${unconfirmed === 1 ? '' : 's'} may already be in your account; the next Save checks first)` : '';
        showSaveProgress(`Saved ${completed} of ${total} · ${left} still unsaved${detail}`, { speak: `Saved ${completed} of ${total}. ${pluralReceipts(left)} still unsaved.${detail}` });
        setFeedback(elements.encodingFeedback, `Could not save receipt changes: ${error.message}${unconfirmed ? ' The outcome of a failed new receipt could not be confirmed; the next Save checks the database before creating it again.' : ''}${notices ? ` ${notices}` : ''}`, 'error');
        return;
      }
      finalizeDirectoryPromptFingerprints([...persisted, ...directoryOnly]);
      candidates.push(...directoryOnly.map(result => result.decision));
      if (total) showSaveProgress(`Saved ${pluralReceipts(completed - orphaned)}${reconciled.recreated.length ? ` (${recreatedNotice(reconciled.recreated).replace(/\.$/, '').replace(/^A check/, 'a check')})` : ''}`, { speak: `Saved ${pluralReceipts(completed)}.${reconciled.recreated.length ? ` ${recreatedNotice(reconciled.recreated)}` : ''}` });
      else if (reconciled.adopted.length) showSaveProgress(`${pluralReceipts(reconciled.adopted.length)} linked to the matching saved receipt`, { speak: adoptedNotice(reconciled.adopted) }); // stays visible even if a Company Directory prompt replaces the message below
      const released = releaseEditPins();
      refreshEncodingCards();
      refreshOptimizationCards();
      const nowHidden = releasedHiddenNotice(released.filter(row => row.hidden).map(row => row.dataset.receiptId || ''));
      setFeedback(elements.encodingFeedback, `Receipt changes saved.${nowHidden ? ` ${nowHidden}` : ''}${notices ? ` ${notices}` : ''}`, 'success');
      await processPostSaveDirectoryCandidates(candidates, user, mine);
    } catch (error) { if (!mine()) return; refreshEncodingCards(); refreshOptimizationCards(); setFeedback(elements.encodingFeedback, `Could not save receipt changes: ${error.message}`, 'error'); }
    finally { if (mine()) { savePending = false; elements.saveDraft.disabled = false; elements.saveDraft.removeAttribute?.('aria-busy'); } } // a stale save never touches a newer save's controls
  };
  // Keyboard-first encoding (CP10-C3E-3K): Ctrl+Enter = Add receipt, Ctrl+S = Save changes, nothing else. The listener sits on the Receipt Encoding workspace
  // only, so it never sees keys typed in other workspaces or in dialogs (those are outside this element), and it reuses the buttons' own handlers.
  const handleEncodingShortcut = event => {
    if (!event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return; // Ctrl is required and is the only modifier
    const key = String(event.key).toLowerCase();
    if (key !== 'enter' && key !== 's') return;
    if (!currentUser || elements.encodingWorkspace.hidden || modalFocus?.isOpen?.()) return;
    if (event.isComposing || event.keyCode === 229) return; // an input method is composing text
    event.preventDefault(); // Ctrl+S must not open the browser's Save Page dialog; Ctrl+Enter has no useful default here
    if (event.repeat) return; // holding the keys down does not repeat the action
    if (key === 's') { if (!elements.saveDraft.disabled) void saveDraft(); return; }
    addReceiptForEncoding();
  };
  // Renders the one Best Match result (or the no-match state) exactly as before; used for small pools (synchronous) and finished long-pool runs.
  const applyBestMatch = (best, { receipts, rows, targetCents, strategy }) => {
      // Informational only: unsaved values may take part in the calculation, but they can never be exported.
      const unsavedLabels = receipts.filter(receipt => rowHasUnsavedExportChanges(rows[receipt.index])).map(receipt => receipt.label);
      if (!best) {
        clearSelection();
        setUnsavedNotice(unsavedValuesNotice({ considered: unsavedLabels }));
        elements.resultTitle.textContent = strategy === optimizationStrategies.withoutExceeding ? 'No non-zero match without exceeding' : 'No valid match found';
        elements.resultAmount.textContent = '₱0.00';
        elements.difference.textContent = strategy === optimizationStrategies.withoutExceeding ? 'No non-zero receipt combination is at or below your requested amount.' : 'No valid receipt combination is available.';
        elements.keptReceipts.replaceChildren();
        elements.adminContent.textContent = 'Adjust the target or choose a different optimization strategy.';
        updateResultSummary({ target: targetCents, strategy });
        refreshOptimizationCards();
        return;
      }
      const chosen = best.items.map(index => receipts[index]);
      const difference = best.total - targetCents;
      arrangements['best-match'] = null; showExportBlockAction(null);
      selection = { mode: 'best-match', entries: chosen.map(receipt => ({ dbId: receipt.dbId || null, receiptId: receipt.receiptId, label: receipt.label, used: workbookFields(receipt) })) };
      setUnsavedNotice(unsavedValuesNotice({ selected: chosen.filter(receipt => unsavedLabels.includes(receipt.label)).map(receipt => receipt.label), considered: unsavedLabels }));
      elements.resultTitle.textContent = difference === 0 ? 'Exact match found' : strategy === optimizationStrategies.withoutExceeding ? 'Best match without exceeding' : 'Best available match';
      elements.resultAmount.textContent = format(best.total);
      elements.difference.textContent = difference === 0 ? 'This selection matches your requested amount exactly.' : `${difference > 0 ? 'Over' : 'Under'} by ${format(Math.abs(difference))}.`;
      updateResultSummary({ target: targetCents, matched: best.total, difference, receiptCount: chosen.length, strategy });
      const groupedReceipts = document.createDocumentFragment();
      groupSelectedReceiptsByCompartment(chosen).forEach(group => {
        const section = document.createElement('section');
        section.className = 'selected-compartment-group';
        const heading = document.createElement('h4');
        heading.textContent = group.label;
        const receipts = document.createElement('div');
        receipts.className = 'selected-compartment-receipts';
        group.receipts.forEach(receipt => {
          const item = document.createElement('div');
          item.className = 'selected-compartment-receipt';
          const title = document.createElement('strong');
          title.textContent = `${receipt.label} · ${format(receipt.cents)}`;
          item.append(title);
          const identity = [receipt.store?.trim(), receipt.invoice?.trim() && `Invoice ${receipt.invoice.trim()}`, calendarReceiptDate(receipt.receiptDate) && formatDate(receipt.receiptDate)].filter(Boolean);
          if (identity.length) {
            const details = document.createElement('span');
            details.textContent = identity.join(' · ');
            item.append(details);
          }
          receipts.append(item);
        });
        section.append(heading, receipts);
        groupedReceipts.append(section);
      });
      elements.keptReceipts.replaceChildren(groupedReceipts);
      elements.adminContent.replaceChildren();
      const details = document.createElement('p');
      details.innerHTML = `<strong>Selection:</strong> ${chosen.map(receipt => receipt.label).join(' + ')} = <strong>${format(best.total)}</strong>`;
      const rules = document.createElement('ul');
      const strategyMeta = optimizationStrategyDetails[strategy];
      const rule = optimizationStrategyRules[strategy];
      ['Strategy: ' + strategyMeta.label, 'Target: ' + format(targetCents), 'Difference: ' + (difference === 0 ? 'Exact' : format(Math.abs(difference)) + (difference > 0 ? ' over' : ' under')), rule].forEach(text => { const item = document.createElement('li'); item.textContent = text; rules.append(item); });
      elements.adminContent.append(details, rules);
      refreshOptimizationCards();
  };
  const poolStopMessages = {
    changed: 'The calculation was stopped because your receipts or settings changed. No recommendation was produced. Run Find Best Match again.',
    cancelled: 'Calculation cancelled. No recommendation was produced.',
    left: 'The calculation was stopped when you left Receipt Optimization. No recommendation was produced. Run Find Best Match again.',
    timeout: 'The calculation took too long and was stopped. No recommendation was produced.',
    error: 'The calculation could not be completed. No recommendation was produced.',
    overBudget: 'Exact result cannot be computed safely with these values on this device; no recommendation was produced.',
    unavailable: 'Exact result cannot be computed safely on this device: it cannot run the background calculation this many receipts need. No recommendation was produced.'
  };
  // The signature of everything a long-pool answer depends on: the account, the strategy, the target, and every receipt's identity, status and amount.
  // Every workbook-relevant value of every row (the raw amount text included), so a metadata edit that fires no stop event is still caught.
  const poolSignature = () => [currentUser?.id ?? '', getActiveStrategy(), elements.target.value.trim(), ...[...elements.list.children].map(row => `${row.dataset.receiptDbId ?? ''}|${row.dataset.receiptId ?? ''}|${receiptStatus(row)}|${JSON.stringify(rowValues(row))}`)].join('\n');
  const setCalculationBusy = (busy, fraction = 0) => {
    elements.calculate.disabled = busy;
    if (busy) elements.calculate.setAttribute?.('aria-busy', 'true'); else elements.calculate.removeAttribute?.('aria-busy');
    if (elements.calculationProgress) elements.calculationProgress.hidden = !busy;
    if (elements.calculationProgressBar) elements.calculationProgressBar.value = Math.round(fraction * 100);
    if (elements.calculationProgressText) elements.calculationProgressText.textContent = busy ? 'Calculating the exact best match… 0%' : '';
  };
  const updateCalculationProgress = (run, fraction) => {
    const percent = Math.max(0, Math.min(100, Math.floor(fraction * 100)));
    if (elements.calculationProgressBar) elements.calculationProgressBar.value = percent;
    // Announce in 10% steps only, so a screen reader is not flooded.
    if (Math.floor(percent / 10) !== run.announced && elements.calculationProgressText) { run.announced = Math.floor(percent / 10); elements.calculationProgressText.textContent = `Calculating the exact best match… ${percent}%`; }
  };
  const showNoRecommendation = (reason, detail = '') => {
    clearSelection(); showEmpty();
    elements.resultTitle.textContent = 'No recommendation';
    elements.difference.textContent = poolStopMessages[reason];
    if (detail) elements.adminContent.textContent = detail;
    refreshOptimizationCards();
  };
  const restoreFocusAfterCalculation = () => {
    const active = document.activeElement;
    if (!active || active === document.body || active === elements.cancelCalculation) elements.calculate.focus?.({ preventScroll: true });
  };
  const overBudgetDetail = plan => {
    const million = value => `${Math.max(1, Math.round(value / 1e6)).toLocaleString('en-US')} million`;
    const parts = [`Searching all ${plan.receipts} Available receipts exactly would need about ${million(plan.cells)} steps and ${Math.max(1, Math.round(plan.bytes / 1048576)).toLocaleString('en-US')} MB of memory on this device.`];
    parts.push('That is above the safe limit, so nothing was calculated. Your receipts were not changed.');
    return parts.join(' ');
  };
  // Stops the running long-pool calculation (if any). reason: shown to the user; omitted for a silent stop (a newer calculation, sign-in or sign-out).
  const cancelCalculation = reason => {
    if (!calculationRun) return false;
    const run = calculationRun; calculationRun = null; calculationGeneration += 1;
    run.cancel(); setCalculationBusy(false);
    if (reason) { showNoRecommendation(reason); restoreFocusAfterCalculation(); }
    return true;
  };
  const startPoolCalculation = context => {
    const { receipts, targetCents, strategy } = context;
    clearSelection(); showEmpty(); // a previous result must never stay on screen under a new calculation
    const run = { generation: ++calculationGeneration, signature: poolSignature(), user: currentUser, announced: 0, cancel: () => {} };
    calculationRun = run;
    elements.resultTitle.textContent = 'Calculating the exact best match…';
    elements.difference.textContent = `Searching all ${receipts.length} Available receipts. Changing a receipt or a setting, or leaving Receipt Optimization, stops the calculation.`;
    const hadFocus = document.activeElement === elements.calculate;
    setCalculationBusy(true);
    if (hadFocus) elements.cancelCalculation?.focus?.({ preventScroll: true });
    const job = poolOptimizer.run({ cents: receipts.map(receipt => receipt.cents), target: targetCents, strategy, onProgress: fraction => { if (calculationRun === run) updateCalculationProgress(run, fraction); } });
    run.cancel = job.cancel;
    job.promise.then(outcome => {
      // Anything but the current run for the same account and the very same pool, target and strategy is discarded without a word on screen.
      if (calculationRun !== run || run.generation !== calculationGeneration) return;
      calculationRun = null; setCalculationBusy(false);
      if (currentUser !== run.user || poolSignature() !== run.signature) { showNoRecommendation('changed'); restoreFocusAfterCalculation(); return; }
      try {
        if (outcome.status === 'exact') applyBestMatch(outcome.result, context);
        else if (outcome.status === 'over-budget') showNoRecommendation('overBudget', overBudgetDetail(outcome.plan));
        else if (outcome.status === 'unavailable') showNoRecommendation('unavailable', overBudgetDetail(outcome.plan));
        else if (outcome.status === 'timeout') showNoRecommendation('timeout');
        else if (outcome.status === 'cancelled') showNoRecommendation('cancelled');
        else showNoRecommendation('error');
      } catch (error) { elements.difference.textContent = error.message || 'Could not calculate a receipt combination.'; }
      restoreFocusAfterCalculation();
    });
  };
  const calculate = () => {
    cancelCalculation(); // a newer calculation silently supersedes an earlier one
    const targetCents = toCents(elements.target.value);
    const invalidRow = [...elements.list.children].find(row => receiptStatus(row) === 'available' && !receiptOnHold(row) && amountProblem(row));
    if (invalidRow) { clearSelection(); refreshOptimizationCards(); showEmpty(); elements.difference.textContent = `${rowAmountMessage(invalidRow, amountProblem(invalidRow))} Correct it before running Find Best Match.`; return; }
    const rows = [...elements.list.children];
    const receipts = availableOptimizerReceipts(rows.map((row, index) => ({ index, dbId: row.dataset.receiptDbId, receiptId: row.dataset.receiptId, label: `Receipt ${row.dataset.receiptId}`, cents: amountCents(row), status: receiptStatus(row), isOnHold: receiptOnHold(row), ...rowValues(row) })));
    if (!targetCents || !receipts.length) { clearSelection(); refreshOptimizationCards(); showEmpty(); return; }
    try {
      const strategy = setActiveStrategy(getActiveStrategy());
      const context = { receipts, rows, targetCents, strategy };
      if (receipts.length > ENGINE_RECEIPT_LIMIT) return startPoolCalculation(context);
      applyBestMatch(findBest(receipts, targetCents, strategy), context);
    } catch (error) { elements.difference.textContent = error.message || 'Could not calculate a receipt combination.'; }
  };
  const importLegacyDraft = async user => {
    if (importPending) return false;
    const draft = localStorage.getItem(draftKey);
    const migrationKey = `${draftKey}-imported-for-${user.id}`;
    if (!draft || localStorage.getItem(migrationKey)) return false;
    let data;
    try { data = JSON.parse(draft); } catch { return false; }
    const generation = sessionGeneration;
    if (!data.receipts?.length || !await confirmAction({ title: 'Import saved browser receipts?', message: `Import ${data.receipts.length} saved browser receipt${data.receipts.length === 1 ? '' : 's'} into your account? Your local draft will be kept as a backup.`, confirmLabel: 'Import receipts', cancelLabel: 'Not now', trigger: document.activeElement })) return false;
    if (generation !== sessionGeneration) return false; // the account changed while the question was open: nothing is imported for it
    importPending = true;
    try {
      const imported = await receiptService.importReceipts(data.receipts, user.id);
      localStorage.setItem(migrationKey, 'true'); // the import itself happened for that account, so it is recorded as done for that account only
      if (generation !== sessionGeneration) return false; // ...but its receipts are never drawn under the next account
      if (data.target) elements.target.value = data.target;
      imported.forEach(receipt => { addReceipt(receipt); upsertStoreSourceReceipt(receipt); });
      setFeedback(elements.encodingFeedback, 'Import completed. Your original browser draft was kept as a backup.', 'success');
      return true;
    } catch (error) {
      if (generation !== sessionGeneration) return false;
      setFeedback(elements.encodingFeedback, `Could not import saved browser receipts: ${error.message}`, 'error');
      return false;
    } finally { importPending = false; }
  };
  let exportPending = false;
  // ---- Review & Arrange (CP10-C3E-2). The view only presents; the order lives in `arrangement`, the dialog's data in `exportSession`. ----
  // The value a receipt would have if the dialog were confirmed now: the user's edit when there is one, otherwise the saved database value.
  const effectiveExpense = (session, savedRow, key) => { const edit = session.edits.get(savedRow.dbId); return edit && key in edit ? edit[key] : savedRow[key] ?? ''; };
  const sessionSaved = session => new Map(session.baseline.rows.map(row => [row.dbId, row]));
  const expenseValid = { expenseAccount: isExpenseAccount, classification: isClassification };
  const expenseIncompleteIds = session => { const saved = sessionSaved(session); return session.entries.map(entry => entry.dbId).filter(id => saved.get(id) && Object.keys(expenseValid).some(key => !expenseValid[key](effectiveExpense(session, saved.get(id), key)))); };
  const expenseDirtyIds = session => { const saved = sessionSaved(session); return session.entries.map(entry => entry.dbId).filter(id => saved.get(id) && Object.keys(expenseValid).some(key => effectiveExpense(session, saved.get(id), key) !== (saved.get(id)[key] ?? ''))); };
  const focusFirstIncomplete = session => {
    const first = expenseIncompleteIds(session).map(id => arrangementOrder(session).indexOf(id)).filter(index => index >= 0).sort((a, b) => a - b)[0];
    if (first === undefined) return false;
    const parts = [...elements.exportReviewList.children].find(item => item.dataset?.receiptId === arrangementOrder(session)[first])?.reviewParts;
    parts?.activate?.();
    const target = [parts?.account, parts?.classification].find(select => select?.getAttribute?.('aria-invalid')) ?? parts?.account;
    if (!target || target.disabled) return false;
    target.focus?.({ preventScroll: false });
    return true;
  };
  const arrangementOrder = session => { const arrangement = arrangements[session.mode]; return arrangement?.selection === session.selection ? arrangement.order : session.entries.map(entry => entry.dbId); };
  const showReviewState = () => {
    if (!exportSession) return;
    elements.confirmExport.disabled = exportPending || (exportSession.needsAck && !exportSession.acknowledged);
    if (!exportPending) elements.confirmExport.textContent = expenseDirtyIds(exportSession).length ? 'Save Details & Export' : 'Export & Mark Consumed';
    if (elements.cancelExport) elements.cancelExport.disabled = exportPending; // Cancel must not race a running save or export
  };
  const unsavedFieldText = value => value === '' ? '(empty)' : `"${value}"`;
  const changeNotes = (softProblems, reference, snapshotRows) => {
    const byId = new Map(snapshotRows.map(row => [row.dbId, row]));
    return new Map(softProblems.map(problem => {
      const shown = problem.fields.filter(field => field !== 'updatedAt');
      const detail = shown.length ? describeFieldChanges(reference.get(problem.dbId), byId.get(problem.dbId), shown).map(change => `${change.label}: ${unsavedFieldText(change.before)} to ${unsavedFieldText(change.after)}`).join('; ') : 'saved again in another session; the receipt values are unchanged';
      return [problem.dbId, `Updated since selection — ${detail}.`];
    }));
  };
  const renderReview = () => {
    const session = exportSession;
    const arrangement = activeArrangement();
    if (!session || !arrangement) return;
    const saved = new Map(session.baseline.rows.map(row => [row.dbId, row]));
    const entries = new Map(session.entries.map(entry => [entry.dbId, entry]));
    const sums = summarizeAmounts(arrangement.order.map(id => saved.get(id)));
    const changed = session.notes.size;
    const problemText = (check, value) => check(value) ? '' : String(value ?? '').trim() ? 'Not an approved value' : 'Required';
    const complete = session.entries.length - expenseIncompleteIds(session).length;
    reviewView.render({
      rows: arrangement.order.map(id => {
        const row = buildReviewRow(entries.get(id), saved.get(id), session.notes.get(id), { format, formatDate });
        const account = effectiveExpense(session, saved.get(id), 'expenseAccount'); const classification = effectiveExpense(session, saved.get(id), 'classification');
        return { ...row, expense: { account, classification, accountProblem: problemText(isExpenseAccount, account), classificationProblem: problemText(isClassification, classification), locked: exportPending } };
      }),
      readinessText: `Export readiness: ${complete} of ${session.entries.length} receipt${session.entries.length === 1 ? '' : 's'} complete`,
      readinessComplete: complete === session.entries.length,
      locked: exportPending,
      totalText: format(sums.validCents),
      withoutAmount: sums.withoutAmount,
      canReset: arrangement.order.some((id, index) => id !== arrangement.initial[index]),
      acknowledgement: session.needsAck ? { text: `${changed} receipt${changed === 1 ? ' was' : 's were'} changed in the database after ${changed === 1 ? 'it was' : 'they were'} selected. The values below are the current saved values. Review the highlighted receipt${changed === 1 ? '' : 's'}, then confirm that you have reviewed ${changed === 1 ? 'it' : 'them'} to enable the export.`, checked: session.acknowledged } : null
    });
  };
  const reviewView = createExportReview({
    list: elements.exportReviewList,
    announcer: elements.exportReviewAnnouncer,
    summary: { count: elements.exportReviewCount, total: elements.exportReviewTotal, noAmountGroup: elements.exportReviewNoAmountGroup, noAmount: elements.exportReviewNoAmount },
    acknowledgement: { group: elements.exportReviewAck, text: elements.exportReviewAckText, input: elements.exportReviewAckInput },
    reset: elements.exportReviewReset,
    readiness: elements.exportReviewReadiness,
    expenseOptions: { expenseAccount: expenseAccountOptions, classification: classificationOptions },
    onExpenseChange: (id, key, value) => {
      const session = exportSession;
      if (!session || exportPending) return;
      const saved = sessionSaved(session).get(id);
      if (!saved) return;
      const edit = { ...(session.edits.get(id) ?? {}), [key]: value };
      if (edit[key] === (saved[key] ?? '')) delete edit[key]; // back to the saved value: not an edit any more
      if (Object.keys(edit).length) session.edits.set(id, edit); else session.edits.delete(id);
      renderReview(); showReviewState();
      const total = session.entries.length; const complete = total - expenseIncompleteIds(session).length;
      reviewView.announce(`${complete} of ${total} receipts ready to export.`);
    },
    onMove: (id, toIndex) => { const arrangement = activeArrangement(); if (arrangement) { arrangement.order = moveId(arrangement.order, id, toIndex); renderReview(); } },
    onReset: () => { const arrangement = activeArrangement(); if (arrangement) { arrangement.order = [...arrangement.initial]; renderReview(); } },
    onAcknowledge: checked => { if (exportSession) { exportSession.acknowledged = checked; showReviewState(); } },
    // On a phone the action buttons are pinned over the bottom of the scrolling sheet: the drag's auto-scroll edge is where they start.
    pointerOptions: { obstructions: () => [elements.confirmExport?.parentElement].filter(Boolean) }
  });
  // Unsaved edits, drafts and amounts typed but not saved are fixed in Encoding: say which receipts, and offer the shortcut.
  const blockForEncoding = problems => {
    const fixable = problems.filter(problem => ['unsaved', 'draft', 'resultStale', 'invalidAmount', 'missingExpense'].includes(problem.type));
    showExportBlockAction(exportSource().entries.filter(entry => fixable.some(problem => problem.label === entry.label)).map(rowForSelectionEntry).filter(Boolean));
    return setExportFeedback(preflightMessage(problems, { mode: exportMode }));
  };
  // "Go to Encoding": offered when unsaved edits (or drafts) block an export. It only navigates and focuses; nothing is saved or discarded.
  let exportBlockRows = [];
  const showExportBlockAction = rows => {
    exportBlockRows = rows ?? [];
    const show = exportBlockRows.length > 0;
    if (elements.exportGoToEncoding) elements.exportGoToEncoding.hidden = !(show && exportMode !== 'manual');
    if (elements.manualGoToEncoding) elements.manualGoToEncoding.hidden = !(show && exportMode === 'manual');
  };
  const goToEncoding = () => {
    const row = exportBlockRows.find(candidate => candidate.isConnected !== false);
    if (!row) return;
    elements.encodingTab.click?.();
    setWorkspace('encoding');
    pinReceipt(row); refreshEncodingCards();
    if (row.hidden) return setFeedback(elements.encodingFeedback, `Receipt ${row.dataset.receiptId || ''} is hidden by the current view. Choose Available or All in View receipts to see it.`, 'warning');
    focusReceiptForEncoding(row);
  };
  // Escape belongs to an active receipt drag first (it cancels the drag and keeps the dialog open); otherwise it closes the dialog as before.
  const escapeReview = () => { if (reviewView.cancelDrag()) return; closeExportConfirmation(); };
  const closeExportConfirmation = ({ force = false } = {}) => {
    if (exportPending && !force) return;
    exportSession = null;
    reviewView.clear();
    elements.exportConfirmModal.hidden = true;
    modalFocus?.close(elements.exportConfirmModal, { fallback: exportMode === 'manual' ? elements.manualSelectShown : elements.calculate });
    elements.confirmExport.disabled = false;
    elements.confirmExport.removeAttribute('aria-busy');
    elements.confirmExport.textContent = 'Export & Mark Consumed';
    if (elements.cancelExport) elements.cancelExport.disabled = false;
  };
  // ---- Export (CP10-C3E-1): the workbook is built from database snapshots, never from the values typed on screen. ----
  // Review (Snapshot A) happens before the confirmation dialog opens; the final read (Snapshot B) happens when the user confirms.
  let exportReviewPending = false;
  let exportSession = null; // { selection, entries, baseline } while the confirmation dialog is open
  // A runner belongs to the session that created it (Issue #27): once that session has ended, none of its steps may start a read, generate a workbook or send a
  // status update. A step already sent cannot be recalled; its answer is ignored by the continuation, and its server-side effect stays owner-scoped.
  const newExportRunner = () => {
    const generation = sessionGeneration; const live = () => generation === sessionGeneration;
    const ended = () => new Error('The signed-in account changed, so this export was stopped.');
    return createReceiptExportRunner({
      fetchSnapshot: async ids => { if (!live()) throw ended(); const rows = await receiptService.loadReceiptsByIds(ids); if (!live()) throw ended(); return rows; },
      generateWorkbook: rows => { if (!live()) throw ended(); return downloadSelectedReceipts(rows); },
      consume: async ids => { if (!live()) throw ended(); return receiptService.consumeReceipts(ids); }
    });
  };
  let exportRunner = newExportRunner();
  // Everything an earlier account's review, export and dialogs left behind. Every new session runs it BEFORE its first await, so nothing of the previous account
  // (an open Review & Arrange or Edit dialog, a pending export or review, a manual selection) is ever visible, or blocking, under the next one.
  const endTransientAccountState = () => {
    exportPending = false; exportReviewPending = false; editSavePending = false; exportSession = null; exportRunner = newExportRunner();
    exportMode = 'best-match'; knownMissingIds.clear(); setManualIds([]); setManualFeedback(''); applyExportModeView();
    const editSubmit = elements.editForm?.querySelector?.('button[type="submit"]'); if (editSubmit) editSubmit.disabled = false; // the shared button belongs to the session that disabled it: a new session starts with it free
    if (!elements.editModal.hidden) closeEditModal(); // only an open dialog is closed: an idle one has nothing to hand focus back from
    if (!elements.exportConfirmModal.hidden) closeExportConfirmation({ force: true });
  };
  const joinLabels = labels => labels.length <= 1 ? labels.join('') : `${labels.slice(0, -1).join(', ')} and ${labels.at(-1)}`;
  const errorText = error =>String(error?.message || 'Unknown error').replace(/[.\s]+$/, '');
  const rowForSelectionEntry = entry => [...elements.list.children].find(row => selectionEntryMatchesRow(entry, row));
  const exportEntries = () => exportSource().entries.map(({ dbId, label, used }) => ({ dbId, label, used }));
  // Everything that can be checked from the screen alone. A saved receipt must not carry unsaved edits, and nothing is ever saved or discarded here.
  // Missing Expense Account / Classification of Expense never blocks here (Issue #56): they are completed inside Review & Arrange and checked when the user confirms.
  const preflightSelection = () => preflightExport(exportSource().entries.map(entry => {
    const row = rowForSelectionEntry(entry);
    return {
      label: entry.label,
      dbId: entry.dbId,
      savedSinceResult: Boolean(row?.dataset.receiptDbId),
      present: Boolean(row),
      status: row ? receiptStatus(row) : 'consumed',
      isOnHold: row ? receiptOnHold(row) : false,
      unsaved: row ? rowHasUnsavedExportChanges(row) : false,
      amountProblem: row ? amountProblem(row) : ''
    };
  }));
  // The database is the truth: refresh the on-screen rows that it reports as changed or Consumed. Selected rows have no unsaved edits at this point
  // (the preflight guarantees it), so nothing the user typed is overwritten.
  const applySavedToScreen = saved => {
    const row = [...elements.list.children].find(candidate => candidate.dataset.receiptDbId === saved.dbId);
    if (row) {
      receiptFieldKeys.forEach(key => { row.querySelector(`.receipt-${key}`).value = saved[key] ?? ''; });
      row.dataset.receiptStatus = normalizeReceiptStatus(saved.status); // display state only; the saved record keeps the exact database status
      row.dataset.receiptOnHold = saved.isOnHold === true ? '1' : '0';
      row.dataset.receiptUpdatedAt = saved.updatedAt || '';
      row.dataset.persistedStoreFingerprint = persistedStoreFingerprint(saved);
      applyReceiptStatusState(row);
      refreshSummary(row);
    }
    upsertStoreSourceReceipt(saved);
  };
  const syncRowsFromSnapshot = (snapshotRows, problems) => {
    const affected = new Set(problems.filter(problem => ['changed', 'unavailable', 'optimizerChanged', 'onHold'].includes(problem.type)).map(problem => problem.dbId));
    snapshotRows.filter(saved => affected.has(saved.dbId)).forEach(applySavedToScreen);
  };
  // The optimizer result no longer matches the database: refresh what changed, drop the result and say exactly what to do.
  // `note` carries facts the snapshot message cannot know, e.g. that some Expense details were already saved before the check failed.
  const rejectStaleResult = (snapshotRows, problems, stage, mode = exportMode, note = '') => {
    problems.filter(problem => problem.type === 'missing' && problem.dbId).forEach(problem => knownMissingIds.add(problem.dbId));
    if (mode === 'manual') return rejectManualSelection(snapshotRows, problems, stage, note);
    syncRowsFromSnapshot(snapshotRows, problems);
    clearSelection();
    refreshEncodingCards();
    refreshOptimizationCards();
    showEmpty();
    elements.resultTitle.textContent = 'Result out of date';
    setFeedback(elements.difference, `${snapshotProblemMessage(problems, { stage })}${note ? ` ${note}` : ''}`);
  };
  // Manual Selection: the affected receipts now show their saved values; receipts that are gone or Consumed leave the selection, everything else stays.
  const rejectManualSelection = (snapshotRows, problems, stage, note = '') => {
    syncRowsFromSnapshot(snapshotRows, problems);
    const gone = new Set(problems.filter(problem => ['missing', 'unavailable', 'onHold'].includes(problem.type)).map(problem => problem.dbId));
    if (gone.size) setManualIds(manualIds.filter(id => !gone.has(id)));
    refreshEncodingCards();
    refreshOptimizationCards();
    setManualFeedback(`${snapshotProblemMessage(problems, { stage, mode: 'manual' })}${note ? ` ${note}` : ''}`, 'warning');
  };
  const transferBusy = () => savePending || editSavePending || exportReviewPending || exportPending ||
    Boolean(exportSession || calculationRun || importPending) || !elements.editModal.hidden;
  const removeTransferred = ids => {
    const removed = new Set(ids);
    for (const row of [...elements.list.children]) {
      if (removed.has(row.dataset.receiptDbId)) row.remove();
    }
    storeSourceReceipts = storeSourceReceipts.filter(item => !removed.has(item.dbId));
    rebuildStoreProfiles();
    setManualIds(manualIds.filter(id => !removed.has(id)));
    clearSelection();
    showEmpty();
    refreshReceiptIds();
    refreshEncodingCards();
    refreshOptimizationCards();
  };
  const transferSelection = () => {
    const source = exportSource();
    const generation = sessionGeneration;
    if (transferBusy() || !source) return setExportFeedback('Finish the current operation and select saved receipts first.', 'warning');
    if (!preflightSelection().ok) return setExportFeedback('Save any edits and select only Available receipts that are not On Hold.', 'warning');
    const reference = savedReceiptsById();
    const entries = exportEntries();
    let rows;
    try { rows = validateTransfer(entries, reference, entries.map(entry => reference.get(entry.dbId)).filter(Boolean)); }
    catch (error) { return setExportFeedback(error.message, 'warning'); }
    return {
      rows,
      current: () => sessionGeneration === generation && source === exportSource() && !transferBusy() &&
        preflightSelection().ok && rows.every(row => savedReceiptsById().get(row.dbId)?.updatedAt === row.updatedAt),
      remove: () => removeTransferred(rows.map(row => row.dbId))
    };
  };
  const reconcileTransfers = async (ids, current) => {
    if (transferBusy()) return false;
    const generation = sessionGeneration;
    const found = new Map();
    for (let i = 0; i < ids.length; i += 50) {
      const chunk = await receiptService.loadReceiptsByIds(ids.slice(i, i + 50));
      if (!current() || generation !== sessionGeneration || transferBusy()) return false;
      for (const row of chunk) found.set(row.dbId, row);
    }
    const existing = new Map([...elements.list.children].map(row => [row.dataset.receiptDbId, row]));
    const removed = [];
    let added = false;
    for (const id of ids) {
      const row = existing.get(id);
      const saved = found.get(id);
      if (!saved && row) {
        if (unsavedKind(row)) {
          setFeedback(elements.encodingFeedback, 'A transferred receipt has local edits. Copy those edits before refreshing. The original is locked.', 'warning');
          knownMissingIds.add(id);
          continue;
        }
        removed.push(id);
      } else if (saved && !row) {
        knownMissingIds.delete(id);
        upsertStoreSourceReceipt(saved);
        addReceipt(saved, { refresh: false });
        added = true;
      } else if (saved && row && !unsavedKind(row)) {
        if (saved.receivedTransferId) row.dataset.receivedTransferId = saved.receivedTransferId;
        applySavedToScreen(saved);
      }
    }
    if (removed.length || added) removeTransferred(removed);
    return true;
  };
  const transfers = elements.transferDialog?.showModal ? createTransferUi({
    dialog: elements.transferDialog, onHistory, center: studio?.center, service: transferService, selection: transferSelection, reconcile: reconcileTransfers
  }) : null;
  const openExportConfirmation = async () => {
    if (exportPending || exportReviewPending) return;
    const source = exportSource();
    if (!source) return setExportFeedback(exportMode === 'manual' ? 'Select at least one receipt before exporting.' : 'Run Find Best Match with saved Available receipts before exporting.');
    showExportBlockAction(null);
    const local = preflightSelection();
    if (!local.ok) return blockForEncoding(local.problems);
    const reviewed = source;
    const mode = exportMode; // the mode and selection this review belongs to: checked again after every await
    const generation = sessionGeneration; // and the session: an answer for an earlier account opens nothing and says nothing
    const button = studio?.exportTrigger?.() ?? exportButton();
    const entries = exportEntries();
    exportReviewPending = true;
    button.setAttribute('aria-busy', 'true');
    try {
      let baseline;
      try { baseline = await exportRunner.loadBaseline(entries.map(entry => entry.dbId)); }
      catch (error) { if (generation !== sessionGeneration) return; return setExportFeedback(`Could not load the latest saved receipt values: ${errorText(error)}. Nothing was exported.`, '', mode); }
      if (generation !== sessionGeneration) return;
      if (exportMode !== mode || exportSource() !== reviewed) return setExportFeedback('The selection changed while the receipts were being checked. Nothing was exported; choose Export Selected again.', '', mode);
      const reference = new Map(storeSourceReceipts.map(receipt => [receipt.dbId, receipt]));
      const verdict = classifyExportSnapshot({ entries, snapshotRows: baseline.rows, reference });
      // Missing, Consumed, invalid or an amount that differs from the optimizer's: never acknowledgeable, the result must be recalculated.
      // A missing Expense Account / Classification of Expense is completed in this very dialog, so it never keeps the dialog from opening.
      const openProblems = verdict.problems.filter(problem => problem.type !== 'missingExpense');
      const { hard, soft } = partitionExportProblems(openProblems);
      if (hard.length) return rejectStaleResult(baseline.rows, openProblems, 'review', mode);
      const notes = changeNotes(soft, reference, baseline.rows);
      if (soft.length) { syncRowsFromSnapshot(baseline.rows, soft); refreshEncodingCards(); refreshOptimizationCards(); }
      const ids = entries.map(entry => entry.dbId);
      const kept = arrangements[mode];
      if (!kept || kept.selection !== reviewed || !sameMembers(kept.order, ids)) arrangements[mode] = { selection: reviewed, initial: ids, order: [...ids] };
      // edits: id -> { expenseAccount?, classification? } typed in this dialog only; nothing is written until "Save Details & Export".
      exportSession = { selection: reviewed, mode, entries, baseline, notes, needsAck: soft.length > 0, acknowledged: false, edits: new Map() };
      const alreadyPrepared = exportRunner.uncertainIds().some(id => entries.some(entry => entry.dbId === id));
      const incomplete = expenseIncompleteIds(exportSession).length;
      elements.exportConfirmMessage.textContent = studio && !alreadyPrepared
        ? 'Receipt Optimization · Consumed receipts are excluded from future matches.'
        : `${incomplete ? `${incomplete} receipt${incomplete === 1 ? ' needs' : 's need'} an Expense Account and a Classification of Expense. Complete them below; they are saved when you choose Save Details & Export. ` : ''}Export ${entries.length} selected receipt${entries.length === 1 ? '' : 's'}? After the export is prepared, these receipts will be marked as Consumed and excluded from future optimization.${alreadyPrepared ? ' A workbook for some of them was already prepared earlier and its status update could not be confirmed. The database now confirms they are still Available. Exporting again downloads another workbook.' : ''}`;
      elements.exportConfirmModal.hidden = false;
      renderReview();
      showReviewState();
      modalFocus?.open(elements.exportConfirmModal, { trigger: button, fallback: mode === 'manual' ? elements.manualSelectShown : elements.calculate, onEscape: escapeReview });
      if (exportSession.needsAck) elements.exportReviewAckInput.focus();
      else if (!focusFirstIncomplete(exportSession)) elements.confirmExport.focus();
    } finally {
      if (generation === sessionGeneration) { exportReviewPending = false; button.removeAttribute('aria-busy'); }
    }
  };
  const exportAndConsume = async () => {
    if (exportPending) return;
    if (exportSession?.needsAck && !exportSession.acknowledged) return reviewView.announce('Review the updated values and tick the box before exporting.');
    // Every selected receipt needs both expense fields before anything is saved or exported. Checked on the values in the dialog, before any database call.
    if (exportSession) {
      const incomplete = expenseIncompleteIds(exportSession);
      if (incomplete.length) {
        const labels = new Map(exportSession.entries.map(entry => [entry.dbId, entry.label]));
        const text = `${incomplete.map(id => labels.get(id)).join(', ')} still ${incomplete.length === 1 ? 'needs' : 'need'} an Expense Account and a Classification of Expense. Nothing was saved or exported.`;
        elements.exportConfirmMessage.textContent = text;
        reviewView.announce(text);
        focusFirstIncomplete(exportSession);
        return;
      }
    }
    exportPending = true;
    elements.confirmExport.disabled = true;
    elements.confirmExport.setAttribute('aria-busy', 'true');
    elements.confirmExport.textContent = 'Preparing export…';
    if (elements.cancelExport) elements.cancelExport.disabled = true;
    const stop = message => { exportPending = false; closeExportConfirmation(); return setExportFeedback(message, '', session?.mode ?? exportMode); };
    const session = exportSession;
    const source = exportSource();
    if (!session || !source || session.selection !== source || session.mode !== exportMode) return stop((session?.mode ?? exportMode) === 'manual' ? 'The selection changed. Nothing was exported; choose Export Selected again.' : 'The selected result is no longer exportable. Run Find Best Match again.');
    const local = preflightSelection();
    if (!local.ok) { exportPending = false; closeExportConfirmation(); return blockForEncoding(local.problems); }
    const generation = sessionGeneration;
    // Another session changed the receipts, or a save step failed: stay in the dialog with what the database holds now, or close it when the result cannot be used any more.
    const reconcile = (problems, snapshotRows, announcement, savedNote = '') => {
      const { hard, soft } = partitionExportProblems(problems);
      if (hard.length) { exportPending = false; closeExportConfirmation(); return rejectStaleResult(snapshotRows, problems, 'confirm', session.mode, savedNote); }
      // Only other workbook fields changed since the reviewed snapshot: stay in the dialog, show the new values and ask for a fresh acknowledgement.
      if (soft.length) {
        session.notes = changeNotes(soft, sessionSaved(session), snapshotRows);
        syncRowsFromSnapshot(snapshotRows, soft); refreshEncodingCards(); refreshOptimizationCards();
        session.needsAck = true; session.acknowledged = false;
      }
      session.baseline = { rows: snapshotRows, generation: session.baseline.generation };
      exportPending = false;
      elements.confirmExport.removeAttribute('aria-busy');
      renderReview(); showReviewState();
      reviewView.announce(announcement);
      return (soft.length ? elements.exportReviewAckInput : elements.confirmExport).focus?.();
    };
    // Phase 1 (only when the dialog holds expense edits): save exactly those fields, receipt by receipt, each guarded by the receipt's last known update time,
    // then read the receipts back. A failure stops at once; what was already saved stays saved and is reported as such.
    const dirty = expenseDirtyIds(session);
    if (dirty.length) {
      const labels = new Map(session.entries.map(entry => [entry.dbId, entry.label]));
      const savedLabels = [];
      const savedNote = () => savedLabels.length ? `${joinLabels(savedLabels)} ${savedLabels.length === 1 ? 'was' : 'were'} already saved and stay${savedLabels.length === 1 ? 's' : ''} saved.` : '';
      const failSave = async text => {
        const note = savedNote();
        const message = `${text}${note ? ` ${note}` : ''} Nothing was exported and no receipt was marked Consumed.`;
        let fresh;
        try { fresh = await exportRunner.loadBaseline(session.entries.map(entry => entry.dbId)); }
        catch { if (generation !== sessionGeneration) return; exportPending = false; elements.confirmExport.removeAttribute('aria-busy'); renderReview(); showReviewState(); elements.exportConfirmMessage.textContent = `${message} The current database values could not be reloaded: close this dialog and choose Export Selected again.`; return reviewView.announce(message); }
        if (generation !== sessionGeneration) return;
        const problems = classifyExportSnapshot({ entries: session.entries, snapshotRows: fresh.rows, reference: sessionSaved(session) }).problems.filter(problem => problem.type !== 'missingExpense');
        elements.exportConfirmMessage.textContent = message;
        // Receipts saved by this attempt are already in the baseline; the others show what the database holds now, with the user's edits kept on top.
        return reconcile(problems, fresh.rows, message, note);
      };
      const wanted = id => ({ expenseAccount: effectiveExpense(session, sessionSaved(session).get(id), 'expenseAccount'), classification: effectiveExpense(session, sessionSaved(session).get(id), 'classification') });
      renderReview(); // locks the fields while the save runs
      const intended = new Map();
      for (const id of dirty) {
        const values = wanted(id); intended.set(id, values);
        let updated;
        try { updated = await receiptService.updateReceiptExpenseFields(id, values, sessionSaved(session).get(id).updatedAt); }
        catch (error) {
          if (generation !== sessionGeneration) return;
          return failSave(error?.code === 'RECEIPT_CONFLICT' ? `${labels.get(id)} was changed in another session, so its details were not saved.` : `Could not save the details of ${labels.get(id)}: ${errorText(error)}.`);
        }
        if (generation !== sessionGeneration) return;
        session.baseline = { ...session.baseline, rows: session.baseline.rows.map(row => row.dbId === id ? updated : row) };
        session.edits.delete(id);
        applySavedToScreen(updated); savedLabels.push(labels.get(id));
      }
      refreshEncodingCards(); refreshOptimizationCards();
      // The database must now hold exactly what was saved, on receipts that are still Available with unchanged amounts.
      let fresh;
      try { fresh = await exportRunner.loadBaseline(session.entries.map(entry => entry.dbId)); }
      catch (error) { if (generation !== sessionGeneration) return; return failSave(`The saved details could not be confirmed: ${errorText(error)}.`); }
      if (generation !== sessionGeneration) return;
      const freshById = new Map(fresh.rows.map(row => [row.dbId, row]));
      const unconfirmed = dirty.filter(id => { const row = freshById.get(id); return !row || row.expenseAccount !== intended.get(id).expenseAccount || row.classification !== intended.get(id).classification; });
      if (unconfirmed.length) return failSave(`The saved details of ${joinLabels(unconfirmed.map(id => labels.get(id)))} could not be confirmed in the database.`);
      const problems = classifyExportSnapshot({ entries: session.entries, snapshotRows: fresh.rows, reference: sessionSaved(session) }).problems;
      if (problems.length) return reconcile(problems, fresh.rows, `Receipt values changed after the details were saved. ${savedNote()} Review the updated values and confirm again. Nothing was exported.`, savedNote());
      session.baseline = { rows: fresh.rows, generation: fresh.generation };
      if (exportSource() !== session.selection || exportMode !== session.mode) return stop(`The selection changed after the details were saved. ${savedNote()} Nothing was exported; choose Export Selected again.`);
    }
    // The confirmed order decides the order of the receipts handed to the workbook; membership is the reviewed selection.
    const byId = new Map(session.entries.map(entry => [entry.dbId, entry]));
    const arrangement = arrangements[session.mode];
    const confirmedOrder = arrangement && arrangement.selection === session.selection && sameMembers(arrangement.order, session.entries.map(entry => entry.dbId)) ? arrangement.order : session.entries.map(entry => entry.dbId);
    const result = await exportRunner.run({ entries: confirmedOrder.map(id => byId.get(id)), baseline: session.baseline });
    if (generation !== sessionGeneration) return; // the account changed while this export ran: nothing is applied, announced or unlocked for the next account
    if (result.state === 'busy') return stop('An export is already in progress.');
    if (result.state === 'verification-required') return stop('Receipt status changed since this review. Choose Export Selected again so the receipts are verified with the database first. Nothing was exported.');
    if (result.state === 'snapshot-failed') return stop(`Could not verify the latest saved receipt values: ${errorText(result.error)}. Nothing was exported or marked Consumed.`);
    if (result.state === 'blocked') return reconcile(result.problems, result.snapshotRows, 'Receipt values changed while you were reviewing. Review the updated values, tick the box and confirm again. Nothing was exported.');
    if (result.state === 'generation-failed') return stop(`Could not prepare the XLSX export: ${errorText(result.error)}. No receipt was marked Consumed.`);
    // The outcome is unknown: the update may have failed, or been committed with only the answer lost.
    if (result.state === 'consume-failed') return stop(`The XLSX export was prepared, but the receipt status update could not be confirmed: ${errorText(result.error)}. The workbook may already have been downloaded, and some or all of these receipts may already be Consumed. Check each receipt's status before exporting again; the next export is verified against the database first.`);
    const consumed = result.consumed;
    consumed.forEach(saved => {
      const row = [...elements.list.children].find(candidate => candidate.dataset.receiptDbId === saved.dbId);
      if (row) { row.dataset.receiptStatus = saved.status; row.dataset.receiptUpdatedAt = saved.updatedAt || ''; applyReceiptStatusState(row); }
      upsertStoreSourceReceipt(saved);
    });
    exportPending = false;
    closeExportConfirmation();
    const driftLabels = result.drift.map(item => session.entries.find(entry => entry.dbId === item.dbId)?.label).filter(Boolean);
    const doneText = `${consumed.length} receipt${consumed.length === 1 ? '' : 's'} exported and marked as Consumed.${driftLabels.length ? ` Warning: ${driftLabels.join(', ')} changed in another session while the export was being prepared. Check the workbook against your saved receipts.` : ''}`;
    if (session.mode === 'manual') {
      // Exactly the confirmed receipts are Consumed; the manual selection and its arrangement are finished. A Best Match result that contained any of them is stale now.
      const exported = new Set(consumed.map(saved => saved.dbId));
      const staleBest = Boolean(selection?.entries.some(entry => entry.dbId && exported.has(entry.dbId)));
      setManualIds([]);
      if (staleBest) clearSelection();
      refreshReceiptIds();
      refreshEncodingCards();
      refreshOptimizationCards();
      if (staleBest) { showEmpty(); elements.resultTitle.textContent = 'Result out of date'; elements.difference.textContent = 'Some receipts in this result were exported with Manual Selection. Run Find Best Match again.'; }
      setManualFeedback(doneText, 'success');
      elements.manualSelectShown?.focus?.({ preventScroll: true });
      return;
    }
    clearSelection();
    refreshReceiptIds();
    refreshEncodingCards();
    refreshOptimizationCards(); // also removes any of these receipts from the manual selection (with a message)
    showEmpty();
    elements.resultTitle.textContent = 'Export complete';
    elements.difference.textContent = doneText;
    // The Export button is disabled once the selection is cleared, so keep keyboard focus on a control that still works.
    (elements.exportSelected.disabled ? elements.calculate : elements.exportSelected).focus?.({ preventScroll: true });
  };
  const restoreReceipt = async (index, trigger) => {
    const row = elements.list.children[index];
    if (!row || receiptStatus(row) !== 'consumed' || !row.dataset.receiptDbId) return;
    const generation = sessionGeneration; // an answer for an earlier session must not put its receipt into the next account's history, or speak on its screen (Issue #27)
    if (!await confirmAction({ title: 'Mark receipt Available?', message: 'It will return to normal editing and optimization.', confirmLabel: 'Mark Available', cancelLabel: 'Keep Consumed', trigger })) return;
    if (generation !== sessionGeneration) return;
    if (trigger) trigger.disabled = true;
    try {
      const saved = await receiptService.updateReceiptStatus(row.dataset.receiptDbId, 'available');
      if (generation !== sessionGeneration) return;
      row.dataset.receiptStatus = saved.status;
      row.dataset.receiptUpdatedAt = saved.updatedAt || '';
      applyReceiptStatusState(row);
      upsertStoreSourceReceipt(saved);
      refreshEncodingCards();
      refreshOptimizationCards();
      setFeedback(elements.encodingFeedback, 'Receipt marked as Available.', 'success');
    } catch (error) { if (generation !== sessionGeneration) return; setFeedback(elements.encodingFeedback, `Could not restore this receipt: ${error.message}`, 'error'); if (trigger) trigger.disabled = false; }
  };
  const saveModalCorrection = async event => {
    event.preventDefault();
    if (editSavePending) return;
    const index = Number(elements.editModal.dataset.receiptIndex);
    const row = elements.list.children[index];
    if (!row) return closeEditModal();
    if (receiptStatus(row) === 'consumed') return closeEditModal();
    const values = { amount: elements.editAmount.value, receiptDate: elements.editReceiptDate.value, vat: elements.editVat.value, invoice: elements.editInvoice.value, store: elements.editStore.value, address: elements.editAddress.value, tin: elements.editTin.value, expenseAccount: row.querySelector('.receipt-expenseAccount').value, classification: row.querySelector('.receipt-classification').value };
    const parsedAmount = parseMoneyAmount(values.amount);
    if (parsedAmount.valid === false) return setFeedback(elements.editFeedback, `Could not save correction: ${parsedAmount.message}`, 'error');
    editSavePending = true;
    const generation = sessionGeneration; const owner = currentUser;
    const submitButton = event.submitter;
    if (submitButton) submitButton.disabled = true;
    if (row.dataset.receiptDbId && currentUser) {
      try {
        const saved = await receiptService.updateReceipt(row.dataset.receiptDbId, values, owner.id);
        if (generation !== sessionGeneration) return; // an earlier account's correction: nothing is applied or said under the next one, and the shared button is not touched (the new session reset it)
        if (saved.updatedAt) row.dataset.receiptUpdatedAt = saved.updatedAt;
        upsertStoreSourceReceipt(saved);
      } catch (error) { if (generation !== sessionGeneration) return; setFeedback(elements.editFeedback, `Could not save correction: ${error.message}`, 'error'); editSavePending = false; if (submitButton) submitButton.disabled = false; return; }
    }
    cancelCalculation('changed'); // a correction to any receipt stales a calculation that is still running
    // A correction to a receipt in the current Find Best Match result makes that result stale: clear it and say why, rather than exporting different values.
    const staleResultLabel = bestIncludesRow(row) ? `Receipt ${row.dataset.receiptId}` : '';
    Object.entries(values).forEach(([key, value]) => { row.querySelector(`.receipt-${key}`).value = value; });
    refreshSummary(row);
    closeEditModal();
    if (staleResultLabel) {
      clearSelection();
      showEmpty();
      elements.resultTitle.textContent = 'Result out of date';
      setFeedback(elements.difference, `${staleResultLabel} was corrected after Find Best Match ran, so the previous result was cleared. Run Find Best Match again.`);
    }
    refreshEncodingCards();
    refreshOptimizationCards();
    restoreEditTriggerFocus(index);
    editSavePending = false;
    if (submitButton) submitButton.disabled = false; // released by the session that disabled it: every await above was checked against `generation`, and nothing below awaits, so this is still that session (Issue #33)
  };
  const applyToolbarChange = () => {
    toolbarState = readToolbarState();
    persistToolbarState();
    refreshEncodingCards();
    refreshOptimizationCards();
  };
  const clearFilters = () => {
    toolbarState = defaultOptimizationToolbarState();
    const key = toolbarStorageKey();
    if (key) try { sessionStorage.removeItem(key); } catch { /* Ignore unavailable session storage. */ }
    syncToolbarControls();
    refreshEncodingCards();
    refreshOptimizationCards();
  };
  return {
    // Every sign-in is a new session (the same account again included). Whatever an earlier session left on screen is wiped first, and an earlier session's late
    // answers (its load, its Company Directory list, its legacy import) are stale: they render nothing and say nothing under the next account (Issue #27, AUTH-10).
    async loadForUser(user) {
      transfers?.stop();
      cancelCalculation();
      resetSaveState();
      const generation = ++sessionGeneration;
      endTransientAccountState();
      currentUser = user;
      clearTimeout(encodingSearchDebounce); encodingFilterState = defaultEncodingFilterState(); elements.encodingMoreFilters.open = false; syncEncodingFilterControls();
      elements.list.replaceChildren(); storeSourceReceipts = []; sharedStoreProfiles = []; rebuildStoreProfiles(); clearSelection(); refreshReceiptIds(); refreshEncodingCards(); refreshOptimizationCards(); showEmpty();
      let receipts;
      try { receipts = await receiptService.loadReceipts(); } catch (error) { if (generation !== sessionGeneration) return; throw error; }
      if (generation !== sessionGeneration) return;
      storeSourceReceipts = receipts;
      rebuildStoreProfiles();
      await reloadSharedStores(generation);
      if (generation !== sessionGeneration) return;
      elements.list.replaceChildren();
      exportRunner = newExportRunner(); exportSession = null;
      exportMode = 'best-match'; knownMissingIds.clear(); setManualIds([]); setManualFeedback(''); applyExportModeView(); // a different user starts with nothing selected
      clearSelection();
      receipts.forEach(receipt => addReceipt(receipt, { refresh: false }));
      refreshReceiptIds();
      restoreToolbarState();
      syncToolbarControls();
      restoreEncodingDisplayState();
      refreshEncodingCards();
      restoreActiveStrategy();
      showEmpty();
      setWorkspace('encoding');
      transfers?.start(user);
    },
    consumeLegacyWorkspace() {
      const key = workspaceStorageKey();
      if (!key) return 'encoding';
      try {
        const workspace = sessionStorage.getItem(key) === 'optimization' ? 'optimization' : 'encoding';
        sessionStorage.removeItem(key);
        return workspace;
      } catch { return 'encoding'; }
    },
    setWorkspace,
    setModuleVisible,
    clearForLogout() { transfers?.stop(); cancelCalculation(); sessionGeneration += 1; resetSaveState(); currentUser = undefined; sharedStoreProfiles = []; toolbarState = defaultOptimizationToolbarState(); encodingDisplayState = { compartment: 'all' }; encodingFilterState = defaultEncodingFilterState(); clearTimeout(encodingSearchDebounce); elements.encodingMoreFilters.open = false; syncEncodingFilterControls(); storeSourceReceipts = []; rebuildStoreProfiles(); syncToolbarControls(); elements.encodingAmountCompartment.value = 'all'; setActiveStrategy(optimizationStrategies.closest, { persist: false }); elements.list.replaceChildren(); elements.target.value = ''; endTransientAccountState(); clearSelection(); refreshReceiptIds(); refreshEncodingCards(); refreshOptimizationCards(); showEmpty(); closeEditModal(); closeExportConfirmation({ force: true }); },
    importLegacyDraft,
    start() {
      renderEncodingAmountCompartmentOptions();
      renderEncodingClassificationOptions();
      syncEncodingFilterControls();
      elements.encodingMoreFilters.open = false;
      updateEncodingDisclosureLabel();
      elements.encodingMoreFilters.addEventListener('toggle', updateEncodingDisclosureLabel);
      elements.encodingSearch.addEventListener('input', () => {
        clearTimeout(encodingSearchDebounce);
        const generation = sessionGeneration;
        encodingSearchDebounce = setTimeout(() => { if (generation === sessionGeneration) applyEncodingFilterChange(); }, 120);
      });
      [elements.encodingSource, elements.encodingSender, elements.encodingStoreFilter, elements.encodingStartDate, elements.encodingEndDate, elements.encodingMinAmount, elements.encodingMaxAmount, elements.encodingExpenseAccountFilter, elements.encodingClassificationFilter, elements.encodingHoldFilter].forEach(field => field.addEventListener('change', applyEncodingFilterChange));
      [elements.encodingMinAmount, elements.encodingMaxAmount].forEach(field => field.addEventListener('input', applyEncodingFilterChange));
      elements.clearEncodingSearch.addEventListener('click', () => { clearTimeout(encodingSearchDebounce); elements.encodingSearch.value = ''; applyEncodingFilterChange(); elements.encodingSearch.focus(); });
      elements.clearEncodingFilters.addEventListener('click', clearEncodingFilters);
      elements.calculate.addEventListener('click', calculate);
      elements.cancelCalculation?.addEventListener('click', () => cancelCalculation('cancelled'));
      // A different target or strategy would make a running answer stale: stop rather than apply it.
      elements.target.addEventListener('input', () => cancelCalculation('changed'));
      elements.optimizationStrategy.addEventListener('input', () => cancelCalculation('changed'));
      elements.optimizationStrategy.addEventListener('change', () => cancelCalculation('changed'));
      reviewView.start();
      elements.exportGoToEncoding?.addEventListener('click', goToEncoding);
      elements.manualGoToEncoding?.addEventListener('click', goToEncoding);
      elements.exportModeBestMatch?.addEventListener('change', () => { if (elements.exportModeBestMatch.checked) setExportMode('best-match'); });
      elements.exportModeManual?.addEventListener('change', () => { if (elements.exportModeManual.checked) setExportMode('manual'); });
      elements.manualExportSelected?.addEventListener('click', openExportConfirmation);
      elements.manualSelectShown?.addEventListener('click', selectShownReceipts);
      elements.manualClearSelection?.addEventListener('click', clearManualSelection);
      elements.exportSelected.addEventListener('click', openExportConfirmation);
      elements.confirmExport.addEventListener('click', exportAndConsume);
      elements.cancelExport.addEventListener('click', closeExportConfirmation);
      elements.exportConfirmBackdrop.addEventListener('click', closeExportConfirmation);
      elements.saveDraft.addEventListener('click', saveDraft);
      elements.clearAll.addEventListener('click', async event => {
        const session = sessionGeneration; // a late Yes from an earlier session never erases the next account's form
        if (!elements.list.children.length || await confirmAction({ title: 'Clear receipts from this form?', message: 'Saved receipts remain in your account and return after a refresh.', confirmLabel: 'Clear form', cancelLabel: 'Keep receipts', danger: true, trigger: event.currentTarget })) { if (session !== sessionGeneration) return; elements.list.replaceChildren(); clearSelection(); refreshReceiptIds(); refreshEncodingCards(); refreshOptimizationCards(); showEmpty(); }
      });
      elements.floatingAdd.addEventListener('click', addReceiptForEncoding);
      attachTinFormatter(elements.editTin);
      elements.editForm.addEventListener('submit', saveModalCorrection);
      elements.closeEditModal.addEventListener('click', closeEditModal);
      elements.cancelEditModal.addEventListener('click', closeEditModal);
      elements.editModalBackdrop.addEventListener('click', closeEditModal);
      const synchronizeStrategy = () => setActiveStrategy(getActiveStrategy());
      elements.optimizationStrategy.addEventListener('input', synchronizeStrategy);
      elements.optimizationStrategy.addEventListener('change', synchronizeStrategy);
      window.addEventListener('pageshow', synchronizeStrategy);
      elements.optimizationSearch.addEventListener('input', () => { clearTimeout(searchDebounce); searchDebounce = setTimeout(applyToolbarChange, 120); });
      [elements.optimizationSource, elements.optimizationSender, elements.optimizationStoreFilter, elements.optimizationStartDate, elements.optimizationEndDate, elements.optimizationMinAmount, elements.optimizationMaxAmount, elements.optimizationSort].forEach(field => field.addEventListener('change', applyToolbarChange));
      [elements.optimizationMinAmount, elements.optimizationMaxAmount].forEach(field => field.addEventListener('input', applyToolbarChange));
      elements.clearOptimizationSearch.addEventListener('click', () => { clearTimeout(searchDebounce); elements.optimizationSearch.value = ''; applyToolbarChange(); elements.optimizationSearch.focus(); });
      elements.clearOptimizationFilters.addEventListener('click', clearFilters);
      elements.receiptStatusFilter.addEventListener('change', () => { releaseEditPins(); applyToolbarChange(); });
      elements.encodingAmountCompartment.addEventListener('change', applyAmountRangeChange);
      elements.showAllAmounts?.addEventListener('click', showAllAmounts);
      elements.expandAllReceipts?.addEventListener('click', expandAllReceipts);
      elements.collapseAllReceipts?.addEventListener('click', collapseAllReceipts);
      // The same two handlers are reachable from the sticky action bar, so long sessions never need a scroll back to the list header.
      elements.barExpandAllReceipts?.addEventListener('click', expandAllReceipts);
      elements.barCollapseAllReceipts?.addEventListener('click', collapseAllReceipts);
      document.addEventListener('keydown', event => { if (modalFocus) return; if (event.key === 'Escape' && !elements.editModal.hidden) closeEditModal(); else if (event.key === 'Escape' && !elements.exportConfirmModal.hidden) escapeReview(); });
      collapseKeptReceiptsOnShortWindows(elements.keptReceipts);
      trackTextEntry(elements.encodingWorkspace);
      elements.encodingWorkspace.addEventListener('keydown', handleEncodingShortcut);
      refreshReceiptIds();
      setActiveStrategy(getActiveStrategy(), { persist: false });
      refreshOptimizationCards();
      refreshEncodingCards();
      showEmpty();
    }
  };
}

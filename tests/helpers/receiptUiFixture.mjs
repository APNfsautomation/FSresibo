// Behavioral fixture: the real createReceiptUi driven against a minimal fake DOM and an in-memory receipts database (CP10-C3E-1).
import { createReceiptUi } from '../../ui/receiptUi.js';
import { findBest, optimizationStrategies } from '../../services/optimizationService.js';
import { parseMoneyAmount } from '../../domain/moneyAmount.js';
import { fromDatabaseReceipt } from '../../services/receiptService.js';

export const storage = new Map();
globalThis.sessionStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.Option = class { constructor(label, value) { this.label = label; this.value = value; } };

export const settle = () => new Promise(resolve => setTimeout(resolve, 5));
// viaServiceMapping: every read goes through the REAL receipt service mapper (database row shape in, application receipt out), so a status the service
// rewrites or drops is visible to the UI exactly as in production. The default keeps handing the UI ready-made receipts.
export async function receiptFixture({ studio, transferService, loaded = [], confirm = async () => true, modalFocus = null, viaServiceMapping = false, scan = null, latencyMs = 0, poolOptimizer, sharedStoreList = async () => [], sharedStore = null } = {}) {
  storage.clear(); // toolbar filters are kept in session storage per user: every fixture starts from a clean browser session
  globalThis.window = { addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout };
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.requestAnimationFrame = callback => { callback(); return 0; };
  const state = { activeElement: null }; const focusLog = [];
  const node = (extra = {}) => {
    const self = {
      hidden: false, value: '', disabled: false, textContent: '', title: '', dataset: {}, style: {}, getBoundingClientRect: () => ({ top: 0, bottom: 0, height: 0, left: 0, right: 0 }), children: [], files: [], open: false, listeners: {}, attrs: {},
      classList: { classes: new Set(), add(name) { this.classes.add(name); }, remove(...names) { names.forEach(name => this.classes.delete(name)); }, toggle(name, on) { on ? this.classes.add(name) : this.classes.delete(name); }, contains(name) { return this.classes.has(name); } },
      addEventListener(name, listener) { (self.listeners[name] ??= []).push(listener); },
      emit(name, event = {}) { return Promise.all((self.listeners[name] ?? []).map(listener => listener({ currentTarget: self, target: self, preventDefault() {}, ...event }))); },
      setAttribute(name, value) { self.attrs[name] = String(value); }, getAttribute: name => self.attrs[name] ?? null, removeAttribute(name) { delete self.attrs[name]; },
      prepend(...nodes) { self.children.unshift(...nodes); },
      append(...nodes) { self.children.push(...nodes); }, replaceChildren(...nodes) { self.children = nodes; },
      focus(options) { focusLog.push(self); state.activeElement = self; }, scrollIntoView() {}, closest: () => null, contains: () => false, querySelectorAll: () => [], querySelector: () => null,
      ...extra
    };
    return self;
  };
  const fieldSelectors = ['.receipt-amount', '.receipt-receiptDate', '.receipt-vat', '.receipt-invoice', '.receipt-store', '.receipt-address', '.receipt-tin', '.receipt-expenseAccount', '.receipt-classification', '.receipt-photo'];
  const makeRow = () => {
    const parts = new Map();
    const part = selector => { if (!parts.has(selector)) parts.set(selector, node({ value: '', files: [] })); return parts.get(selector); };
    const row = node({ open: false, querySelector: part, querySelectorAll: selector => selector === 'input, select' ? fieldSelectors.map(part) : [], part, remove() { list.children = list.children.filter(item => item !== row); } });
    return row;
  };
  globalThis.document = { createDocumentFragment: () => ({ children: [], append(...nodes) { this.children.push(...nodes); } }), createElement: () => node({ className: '' }), addEventListener() {}, get activeElement() { return state.activeElement; } };
  const list = node({ append(row) { list.children.push(row); }, replaceChildren(...rows) { list.children = rows; } });
  const overrides = {
    list, template: { content: { firstElementChild: { cloneNode: () => makeRow() } } }, optimizationTemplate: { content: { firstElementChild: { cloneNode: () => makeRow() } } },
    receiptStatusFilter: node({ value: 'available' }), optimizationSort: node({ value: 'default' }), optimizationStrategy: node({ value: optimizationStrategies.closest }), encodingAmountCompartment: node({ value: 'all' })
  };
  const elements = new Proxy(overrides, { get: (target, key) => key in target ? target[key] : (target[key] = node()) });
  if (transferService) {
    document.getElementById = key => elements[key];
    elements.transferDialog.showModal = () => { elements.transferDialog.open = true; };
    elements.transferDialog.close = () => { elements.transferDialog.open = false; void elements.transferDialog.emit('close'); };
    elements.transferForm.reset = () => { elements.transferEmail.value = elements.transferPassword.value = ''; };
  }
  const calls = { create: [], update: [], hold: [], consume: [], download: [], snapshot: [], load: [] }; let sequence = 0; let clock = 0;
  // An in-memory receipts table. Tests change `db` directly to simulate another session, and set `fails.*` to inject failures.
  const stamp = () => `2026-10-18T00:00:${String(++clock).padStart(2, '0')}Z`;
  const db = new Map(loaded.map(item => [item.dbId, { amount: '', receiptDate: '', vat: '', invoice: '', store: '', address: '', tin: '', expenseAccount: 'Day to day', classification: 'Others', status: 'available', isOnHold: false, ...item, updatedAt: item.updatedAt ?? stamp() }]));
  const fails = { loadGates: [], importGate: null, restoreGate: null, deleteGate: null, snapshotHold: null, snapshot: null, snapshotGate: null, saveAfter: null, saveGate: null, saveGateOnce: null, createResponseLost: null, load: null, consume: null, download: null, afterDownload: null, consumeResponseLost: null, gate: null, save: null };
  const databaseShape = row => { const raw = { id: row.dbId, amount: row.amount === '' ? null : row.amount, receipt_date: row.receiptDate, vat_status: row.vat, invoice_number: row.invoice, store_name: row.store, address: row.address, tin: row.tin, expense_account: row.expenseAccount || null, classification_of_expense: row.classification || null, updated_at: row.updatedAt }; if ('status' in row) raw.status = row.status; raw.is_on_hold = row.isOnHold === true; return raw; };
  const copy = row => viaServiceMapping ? fromDatabaseReceipt(databaseShape(row)) : { ...row };
  const storedAmount = raw => { const parsed = parseMoneyAmount(raw); return parsed.blank ? '' : parsed.valid ? parsed.amount : raw; };
  const receiptService = {
    // The answer is the table AT THE MOMENT OF THE REQUEST; a queued gate (fails.loadGates) holds it back, so a test can make a load slow or out of order (Issue #27).
    loadReceipts: async () => { calls.load.push(db.size); if (fails.load) throw fails.load; const snapshot = [...db.values()].map(copy); const gate = fails.loadGates.shift(); if (gate) await gate; return snapshot; },
    importReceipts: async receipts => { calls.import = [...(calls.import ?? []), receipts.length]; if (fails.importGate) await fails.importGate; return receipts.map((receipt, index) => { const row = { ...receipt, dbId: `imported-${index}`, status: 'available', updatedAt: stamp() }; db.set(row.dbId, row); return copy(row); }); },
    // snapshotHold, unlike snapshotGate, holds back an answer that was already READ at the moment of the request (as a real database answers), so a late answer
    // still carries the data of the account that asked (Issue #27).
    loadReceiptsByIds: async ids => { calls.snapshot.push([...ids]); const hold = fails.snapshotHold; const early = hold ? ids.filter(id => db.has(id)).map(id => copy(db.get(id))) : null; if (hold) { await hold; return early; } if (fails.snapshotGate) await fails.snapshotGate; if (fails.snapshot) throw fails.snapshot; return ids.filter(id => db.has(id)).map(id => copy(db.get(id))); },
    // Like a database, the answer is READ at the moment of the request; restoreGate only holds it back (Issue #27).
    updateReceiptStatus: async (id, status) => { const row = { ...db.get(id), status, updatedAt: stamp() }; db.set(id, row); const answer = copy(row); if (fails.restoreGate) await fails.restoreGate; return answer; },
    deleteReceipt: async id => { calls.deleted = [...(calls.deleted ?? []), id]; if (fails.deleteGate) await fails.deleteGate; db.delete(id); },
    deleteConsumedReceipt: async id => { calls.deleted = [...(calls.deleted ?? []), id]; if (fails.deleteGate) await fails.deleteGate; db.delete(id); },
    createReceipt: async values => { calls.create.push({ ...values }); if (latencyMs) await new Promise(resolve => setTimeout(resolve, latencyMs)); if (fails.saveGate) await fails.saveGate; if (fails.saveGateOnce) { const gate = fails.saveGateOnce; fails.saveGateOnce = null; await gate; } if (fails.save) throw fails.save; if (fails.saveAfter != null && calls.create.length + calls.update.length > fails.saveAfter) throw new Error('Simulated save failure'); const row = { ...values, amount: storedAmount(values.amount), dbId: `new-${++sequence}`, status: 'available', updatedAt: stamp() }; db.set(row.dbId, row); if (fails.createResponseLost) throw fails.createResponseLost; /* the insert was committed, the answer never arrived */ return copy(row); },
    updateReceipt: async (id, values) => { calls.update.push([id, { ...values }]); if (latencyMs) await new Promise(resolve => setTimeout(resolve, latencyMs)); if (fails.saveGate) await fails.saveGate; if (fails.saveGateOnce) { const gate = fails.saveGateOnce; fails.saveGateOnce = null; await gate; } if (fails.save) throw fails.save; if (fails.saveAfter != null && calls.create.length + calls.update.length > fails.saveAfter) throw new Error('Simulated save failure'); const row = { ...db.get(id), ...values, amount: storedAmount(values.amount), dbId: id, status: 'available', updatedAt: stamp() }; db.set(id, row); return copy(row); },
    // Targeted, optimistic-concurrency write (Issue #56): matches no row when the receipt is gone, not Available, or has a different updated_at. fails.expenseSave injects a write failure.
    updateReceiptExpenseFields: async (id, { expenseAccount, classification }, expectedUpdatedAt) => {
      calls.expenseSave = [...(calls.expenseSave ?? []), [id, { expenseAccount, classification }, expectedUpdatedAt]];
      if (fails.expenseSaveGate) await fails.expenseSaveGate;
      if (fails.expenseSave && (fails.expenseSave.when?.(id, calls.expenseSave.length) ?? true)) throw fails.expenseSave.error ?? fails.expenseSave;
      const current = db.get(id);
      if (!current || current.status !== 'available' || current.updatedAt !== expectedUpdatedAt) { const conflict = new Error('The receipt was changed in another session, so its details were not saved.'); conflict.code = 'RECEIPT_CONFLICT'; throw conflict; }
      const row = { ...current, expenseAccount, classification, updatedAt: stamp() }; db.set(id, row); return copy(row);
    },
    setReceiptOnHold: async (id, isOnHold, expectedUpdatedAt) => {
      calls.hold.push({ id, isOnHold, expectedUpdatedAt });
      if (fails.holdGate) await fails.holdGate;
      if (fails.hold) throw fails.hold;
      const old = db.get(id);
      if (!old || old.status !== 'available' || old.updatedAt !== expectedUpdatedAt) {
        const conflict = new Error('Receipt details changed in another session.');
        conflict.code = 'RECEIPT_CONFLICT';
        throw conflict;
      }
      const next = { ...old, isOnHold, updatedAt: stamp() };
      db.set(id, next);
      return copy(next);
    },
    consumeReceipts: async ids => {
      calls.consume.push([...ids]);
      if (fails.gate) await fails.gate;
      if (fails.consume) throw fails.consume;
      if (ids.some(id => db.get(id)?.status !== 'available' || db.get(id)?.isOnHold === true)) throw new Error('One or more selected receipts are not Available or are On Hold. Nothing was consumed.');
      const updated = ids.map(id => { const row = { ...db.get(id), status: 'consumed', updatedAt: stamp() }; db.set(id, row); return copy(row); });
      if (fails.consumeResponseLost) throw fails.consumeResponseLost; // the update was committed, the answer never arrived
      return updated;
    }
  };
  elements.exportConfirmModal.hidden = true; elements.editModal.hidden = true;
  const ui = createReceiptUi({ elements, studio, transferService, findBest, optimizationStrategies, toCents: value => Math.round(Number(String(value || 0).replace(/[^0-9.]/g, '')) * 100), scanPrintedDetails: scan ?? (async () => ({})), downloadSelectedReceipts: receipts => { if (fails.download) throw fails.download; calls.download.push(receipts.map(item => ({ ...item }))); fails.afterDownload?.(); }, receiptService, sharedStoreService: sharedStore ?? { listActiveSharedStores: sharedStoreList }, confirmAction: confirm, modalFocus, ...(poolOptimizer ? { poolOptimizer } : {}) });
  ui.start(); await ui.loadForUser({ id: 'user-1' });
  const rows = () => list.children;
  const field = (row, name) => row.part(`.receipt-${name}`);
  const type = (row, name, value) => { const input = field(row, name); input.value = value; return input.emit('input'); };
  const click = async target => { await target.emit('click'); await settle(); };
  const cards = () => elements.optimizationList.children[0]?.children ?? [];
  return { elements, ui, rows, field, type, click, calls, focusLog, db, fails, stamp, list, cards };
}

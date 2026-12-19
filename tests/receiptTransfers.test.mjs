import assert from 'node:assert/strict';
import test from 'node:test';
import { createTransferService, validateTransfer } from '../services/transferService.js';
import { fromDatabaseReceipt, toDatabaseReceipt } from '../services/receiptService.js';

const a = { dbId: 'a', updatedAt: 'v1', amount: '10', status: 'available', store: 'Market' };
const b = { ...a, dbId: 'b', amount: '' };
const reference = new Map([['a', a], ['b', b]]);
const manual = [{ dbId: 'b' }, { dbId: 'a' }];
test('Transfer preserves selection order, optional classification and empty amounts', () => {
  assert.deepEqual(validateTransfer(manual, reference, [a, b]), [b, a]);
  assert.deepEqual(validateTransfer([{ dbId: 'a', used: { amount: '10.00' } }], reference, [a]), [a]);
});
test('Transfer rejects an obsolete optimizer result and every invalid member atomically', () => {
  for (const changes of [{ status: 'consumed' }, { status: '' }, { isOnHold: true }, { updatedAt: 'v2' }, { amount: 'oops' }])
    assert.throws(() => validateTransfer(manual, reference, [a, { ...b, ...changes }]));
  assert.throws(() => validateTransfer([{ dbId: 'a', used: { amount: 25 } }], reference, [a]));
  assert.throws(() => validateTransfer(manual, reference, [a]));
  assert.throws(() => validateTransfer([manual[0], manual[0]], reference, [b]));
  assert.throws(() => validateTransfer([], reference, []));
  assert.throws(() => validateTransfer(Array.from({ length: 101 }, (_, dbId) => ({ dbId })), reference, []));
});
test('Provenance comes from the database, ordinary edits never write it', () => {
  const row = fromDatabaseReceipt({ id: 'a', received_transfer_id: 'origin', status: 'available' });
  assert.equal(row.receivedTransferId, 'origin');
  const write = toDatabaseReceipt(row, 'sender');
  assert.ok(!('pending_transfer_id' in write || 'received_transfer_id' in write));
});
const fixture = (id = 'sender', failure = false) => {
  const calls = [];
  const service = createTransferService(async () => ({
    async rpc(name, args) { calls.push(args); return { data: 'nonce' }; }
  }), () => ({
    auth: {
      async signInWithPassword({ email }) { calls.push(email); return { error: failure, data: { session: {}, user: { id } } }; },
      async signOut(opts) { calls.push(opts); }
    },
    async rpc(name, args) { calls.push(args); return { data: { state: 'pending' } }; }
  }));
  const send = overrides => service.send({ user: { email: 'a@example.test', id: 'sender' }, email: 'B@example.test',
    password: 'mock-only', rows: [a], current: () => true, ...overrides });
  return { send, calls };
};
test('Only the detached password session submits the exact IDs and timestamps, then signs out locally', async () => {
  const f = fixture();
  assert.equal((await f.send()).state, 'pending');
  assert.deepEqual(f.calls, [{ action:'challenge', payload:{} },'a@example.test',
    { action:'send', payload:{ email:'b@example.test', nonce:'nonce', items:[{ id:'a', updatedAt:'v1' }] } },
    { scope:'local' }]);
});
test('Wrong password, mismatched identity and session changes never submit a transfer', async () => {
  for (const f of [fixture('other'), fixture('sender', true)]) {
    await assert.rejects(f.send());
    assert.equal(f.calls.length, 3);
    assert.deepEqual(f.calls.at(-1), { scope:'local' });
  }
  let checks = 0;
  const f = fixture();
  await assert.rejects(f.send({ current: () => ++checks === 1 }));
  assert.equal(f.calls.some(x => x.action === 'send'), false);
});
test('Self transfer and missing password stop before any request', async () => {
  const f = fixture();
  await assert.rejects(f.send({email:' A@example.test '}));
  await assert.rejects(f.send({password:''}));
  assert.deepEqual(f.calls, []);
});

import { receiptFixture, settle } from './helpers/receiptUiFixture.mjs';
for (const mode of ['manual', 'best-match']) test(mode + ' transfer uses the actual selected rows and preserves other drafts', async t => {
  let sent;
  const transferService = {
    async list() { return []; },
    async send(request) {
      assert.ok(request.current());
      sent = request.rows.map(r => r.dbId);
      return { count: sent.length, state: 'pending' };
    }
  };
  const f = await receiptFixture({ transferService, loaded: [a, { ...b, amount: 200 }] });
  t.after(() => f.ui.clearForLogout());
  const e = f.elements;
  await f.type(f.rows()[1], 'store', 'Unsaved');
  f.ui.setWorkspace('optimization');
  if (mode === 'manual') {
    e.exportModeManual.checked = true;
    await e.exportModeManual.emit('change');
    await f.cards()[0].part('.manual-select').emit('change');
    await f.click(e.manualTransferSelected);
  } else {
    e.target.value = '10';
    await f.click(e.calculate);
    await f.click(e.transferSelected);
  }
  assert.equal(e.transferDialog.open, true);
  e.transferEmail.value = 'b@example.test';
  e.transferPassword.value = 'mock';
  await e.transferForm.emit('submit');
  assert.deepEqual(sent, ['a']);
  assert.equal(e.transferPassword.value, '');
  assert.equal(f.rows().length, 1);
  assert.equal(f.field(f.rows()[0], 'store').value, 'Unsaved');
  assert.deepEqual(f.calls.consume, []);
  assert.deepEqual(f.calls.download, []);
});
test('Incoming notice, confirmed acceptance, badge and logout cleanup', async t => {
  const batch = { id:'batch', incoming:true, state:'pending', count:1, amount:10, peer:'other@example.test', ids:['a'], sentAt:'2026-12-18T09:00:00Z' };
  const transferService = {
    async list() { return [{ ...batch }]; },
    async resolve(id, action) {
      assert.equal(id, batch.id);
      assert.equal(action, 'accept');
      f.db.set('a', { ...a, receivedTransferId: id });
      batch.state = 'accepted';
      return batch;
    }
  };
  const f = await receiptFixture({ transferService });
  t.after(() => f.ui.clearForLogout());
  const e = f.elements;
  await settle();
  assert.equal(e.transferNotice.hidden, false);
  assert.equal(f.rows().length, 0);
  await f.click(e.transferNotice);
  const actions = e.transferHistory.children[0].children.at(-1);
  await f.click(actions.children[0]);
  await f.click(actions.children.at(-1));
  assert.equal(e.transferNotice.hidden, true);
  assert.equal(f.rows().length, 1);
  assert.equal(f.rows()[0].part('.summary-store').children[0].textContent, 'Market');
  assert.equal(f.rows()[0].part('.summary-store').children[1].textContent, 'Transferred');
  assert.equal(f.rows()[0].dataset.receivedTransferId, 'batch');
  f.ui.clearForLogout();
  assert.equal(e.transferDialog.open, false);
  assert.equal(e.transferHistory.children.length, 0);
});

test('Source and sender filters group accepted batches, combine with search and clear independently', async t => {
  const transferService = { list: async () => ['new', 'other', 'old'].map(id => ({
    id, incoming: true, state: 'accepted', peerName: 'Alex', peer: (id === 'other' ? 'b' : 'a') + '@example.invalid'
  })) };
  const loaded = [a, ...['old','new','other'].map(id => ({ ...a, dbId: id, store: id, receivedTransferId: id }))];
  const f = await receiptFixture({ transferService, loaded });
  t.after(() => f.ui.clearForLogout());
  await settle();
  const e = f.elements;
  const change = async (field, value) => { field.value = value; await field.emit('change'); };
  const shown = () => f.rows().filter(row => !row.hidden).map(row => row.dataset.receiptDbId);
  await change(e.encodingSource, 'own');
  assert.deepEqual(shown(), ['a']);
  await change(e.encodingSource, 'received');
  assert.equal(e.encodingSenderField.hidden, false);
  assert.equal(shown().length, 3);
  assert.match(e.encodingSender.children[1].label, /a@example.invalid .*2/);
  await change(e.encodingSender, 'old');
  assert.deepEqual(shown(), ['old','new']);
  await change(e.optimizationSource, 'received');
  await change(e.optimizationSender, 'other');
  assert.equal(e.optimizationList.children.length, 1);
  await change(e.encodingStoreFilter, 'new');
  assert.deepEqual(shown(), ['new']);
  await f.click(e.clearEncodingFilters);
  assert.equal(shown().length, 4);
  assert.equal(e.encodingSenderField.hidden, true);
  assert.equal(e.optimizationSender.value, 'other');
  await f.click(e.clearOptimizationFilters);
  assert.equal(e.optimizationSender.value, '');
});

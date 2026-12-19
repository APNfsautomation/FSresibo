import { createTransferService } from '../services/transferService.js';
import { summarizeAmounts } from '../domain/exportArrangement.js';

const pesos = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' });
const time = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short' });
const label = count => count + (count === 1 ? ' receipt' : ' receipts');
const node = (tag, text, className) => {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  return element;
};

export function createTransferUi({ dialog, center, selection, reconcile, onHistory, service = createTransferService() }) {
  const byId = id => document.getElementById(id);
  const inbox = byId('transferInbox'), notice = byId('transferNotice'), title = byId('transferTitle');
  const form = byId('transferForm'), password = byId('transferPassword'), email = byId('transferEmail');
  const list = byId('transferList'), message = byId('transferMessage'), history = byId('transferHistory');
  const refresh = byId('transferRefresh'), submit = byId('transferSend'), close = byId('transferClose');
  let user, timer, generation = 0, view = 0, request = 0, busy = false, draft, previous;
  let batches = [];
  const report = (text, error = false) => {
    message.textContent = text;
    message.classList.toggle('is-error', error);
  };
  const lock = value => {
    busy = value;
    for (const field of [submit, close, email, password, refresh]) field.disabled = value;
    history.inert = value;
  };
  const actionButton = (text, action, primary = false) => {
    const button = node('button', text, primary ? 'primary' : 'secondary');
    button.type = 'button';
    button.addEventListener('click', action);
    return button;
  };
  const renderItems = (container, items) => {
    container.replaceChildren();
    for (const item of items) {
      const row = node('li', '');
      const name = node('div', item.store || 'Store not set');
      name.append(node('small', [item.date, item.invoice && 'Invoice ' + item.invoice].filter(Boolean).join(' · ')));
      row.append(name, node('strong', item.amount == null || item.amount === '' ? 'No amount' : pesos.format(item.amount)));
      container.append(row);
    }
  };
  const renderHistory = () => {
    history.replaceChildren();
    const review = center?.render(history, batches, () => {
      report('');
      renderHistory();
    });
    if (review && !review.current) return;
    if (!batches.length) history.append(node('p', 'No transfers yet.'));
    for (const batch of review ? [review.current] : batches) {
      const card = node('article', '', 'transfer-card');
      const header = node('div', '', 'transfer-line');
      header.append(node('strong', (batch.incoming ? 'From ' : 'To ') + (batch.peerName || batch.peer)),
        node('span', batch.state, 'transfer-state ' + batch.state));
      const meta = node('small', (batch.peerName ? batch.peer + ' · ' : '') + time.format(new Date(batch.sentAt)));
      if (batch.resolvedAt) meta.textContent += ' · ' + batch.state + ' ' + time.format(new Date(batch.resolvedAt));
      const details = node('details', '');
      const items = node('ul', '', 'transfer-items');
      details.append(node('summary', label(batch.count) + ' · ' + pesos.format(batch.amount)), items);
      details.addEventListener('toggle', async () => {
        if (!details.open || items.dataset.loaded) return;
        const token = view;
        items.textContent = 'Loading receipts…';
        try {
          const rows = await service.details(batch.id);
          if (token !== view || !card.isConnected) return;
          renderItems(items, rows);
          items.dataset.loaded = 'yes';
        } catch { items.textContent = 'Could not load receipts. Close and reopen to retry.'; }
      });
      card.append(header, meta, details);
      if (batch.state === 'pending') {
        const actions = node('div', '', 'transfer-actions');
        const choices = batch.incoming ? [['accept', 'Accept'], ['decline', 'Decline']] : [['cancel', 'Cancel transfer']];
        const choose = () => actions.replaceChildren(...choices.map(([action, text]) => actionButton(text, () => {
          actions.replaceChildren(node('span', text + ' · ' + label(batch.count) + '?'),
            actionButton('Back', choose), actionButton('Confirm', () => decide(batch, action), true));
        }, action === 'accept')));
        choose();
        card.append(actions);
      }
      (review?.detail ?? history).append(card);
      if (review) details.open = true;
    }
  };
  const update = async (force = false) => {
    if (!user || busy) return;
    const ticket = ++request;
    try {
      const next = await service.list();
      if (ticket !== request) return;
      const changed = next.filter(b => previous?.get(b.id) !== b.state);
      const hasChanges = Boolean(previous && changed.length);
      const count = next.filter(b => b.incoming && b.state === 'pending').reduce((n, b) => n + b.count, 0);
      inbox.textContent = count ? 'Transfers (' + count + ')' : 'Transfers';
      notice.hidden = !count;
      const pending = next.filter(b => b.incoming && b.state === 'pending');
      const from = pending.length === 1 && pending[0].peerName ? ' from ' + pending[0].peerName : '';
      notice.textContent = count ? label(count) + from + ' waiting for you · Review transfers' : '';
      batches = next;
      onHistory?.(next);
      if (dialog.open && !draft && (hasChanges || force)) renderHistory();
      // Only reconcile batches that actually changed. Never reload the workspace or discard drafts.
      if (hasChanges) {
        const ids = [...new Set(changed.filter(b => !b.incoming || b.state === 'accepted').flatMap(b => b.ids))];
        if (ids.length && !await reconcile(ids, () => ticket === request)) return;
      }
      if (ticket === request) previous = new Map(next.map(b => [b.id, b.state]));
    } catch {
      if (ticket !== request) return;
      inbox.textContent = 'Transfers · Retry';
      if (dialog.open && !draft) report('Could not refresh transfers. Check your connection and refresh.', true);
    }
  };
  const open = sending => {
    if (!user || busy || dialog.open) return;
    view++;
    form.reset();
    report('');
    draft = sending ? selection() : null;
    if (sending && !draft) return;
    center?.reset();
    title.textContent = sending ? 'Transfer receipts' : 'Transfer Center';
    form.hidden = !sending;
    history.hidden = refresh.hidden = sending;
    if (sending) {
      const { count, validCents, withoutAmount } = summarizeAmounts(draft.rows);
      submit.textContent = 'Send ' + label(count);
      byId('transferTotal').textContent = label(count) + ' · ' + pesos.format(validCents / 100) +
        (withoutAmount ? ' · ' + withoutAmount + ' without amount' : '');
      renderItems(list, draft.rows.map(row => ({ ...row, date: row.receiptDate })));
    } else {
      renderHistory();
      void update(true);
    }
    dialog.showModal();
    (sending ? email : close).focus();
  };
  const decide = async (batch, action) => {
    if (busy) return;
    const token = view;
    request++;
    lock(true);
    report('Updating transfer…');
    try {
      const result = await service.resolve(batch.id, action);
      if (token !== view) return;
      if (!previous) previous = new Map();
      previous.set(batch.id, 'pending');
      report(label(result.count) + ' · ' + result.state + (action === 'accept' ? '. Added to My Receipts.' : '.'));
    } catch (error) { if (token === view) report(error.message, true); }
    finally {
      if (token === view) { lock(false); await update(true); }
    }
  };
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !draft || !user) return;
    const token = view;
    const selected = draft;
    const current = () => token === view && selected.current();
    request++;
    lock(true);
    report('Verifying your password…');
    try {
      if (!current()) throw new Error('Selection changed. Close and select again.');
      const result = await service.send({ user, email: email.value, password: password.value, rows: selected.rows, current,
        confirmRecipient: recipient => window.confirm([
          'Transfer ' + label(selected.rows.length) + ' to this account?',
          recipient.peerName, recipient.email
        ].filter(Boolean).join('\n'))
      });
      if (token !== view) return;
      if (!previous) previous = new Map();
      selected.remove();
      draft = null;
      form.reset();
      list.replaceChildren();
      form.hidden = true;
      history.hidden = refresh.hidden = false;
      center?.reset(true);
      title.textContent = 'Transfer Center';
      report(label(result.count) + ' sent. Waiting for acceptance.');
      renderHistory();
    } catch (error) { if (token === view) report(error.message, true); }
    finally {
      if (token === view) { password.value = ''; lock(false); if (!draft) { close.focus(); await update(true); } }
    }
  });
  const resetDialog = () => {
    view++;
    draft = null;
    form.reset();
    list.replaceChildren();
    history.replaceChildren();
    report('');
  };
  const stop = () => {
    generation++;
    request++;
    clearInterval(timer);
    user = previous = undefined;
    batches = [];
    onHistory?.(null);
    center?.reset();
    lock(false);
    if (dialog.open) dialog.close();
    resetDialog();
    notice.hidden = true;
    notice.textContent = '';
    inbox.textContent = 'Transfers';
  };
  dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
  dialog.addEventListener('close', () => { if (!dialog.open) resetDialog(); });
  close.addEventListener('click', () => { if (!busy) dialog.close(); });
  inbox.addEventListener('click', () => open(false));
  notice.addEventListener('click', () => open(false));
  refresh.addEventListener('click', () => { report(''); void update(true); });
  for (const id of ['transferSelected','manualTransferSelected']) byId(id).addEventListener('click', () => open(true));
  window.addEventListener('focus', () => { if (user && !dialog.open) void update(); });
  return {
    stop,
    start(account) {
      stop();
      user = account;
      const active = generation;
      void update();
      timer = setInterval(() => { if (generation === active && !document.hidden && !dialog.open) void update(); }, 20000);
    }
  };
}

import { getSupabaseClient, supabaseConfig } from '../config/supabase.js';
import { classifyExportSnapshot } from '../domain/exportArrangement.js';

export function validateTransfer(entries, reference, snapshot) {
  if (!entries.length || entries.length > 100 || new Set(entries.map(x => x.dbId)).size !== entries.length)
    throw new Error('Select between 1 and 100 different saved receipts.');
  const rows = new Map(snapshot.map(row => [row.dbId, row]));
  const { problems } = classifyExportSnapshot({ entries, reference, snapshotRows: snapshot });
  // Expense classification is only mandatory at workbook export.
  if (problems.some(p => p.type !== 'missingExpense') ||
      entries.some(e => !reference.has(e.dbId) || !rows.get(e.dbId)?.updatedAt))
    throw new Error('A receipt changed or is no longer available. Refresh your receipts and select them again.');
  return entries.map(entry => rows.get(entry.dbId));
}

const verificationClient = () => globalThis.supabase.createClient(supabaseConfig.url, supabaseConfig.anonKey, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false,
    storageKey: 'transfer-proof-' + crypto.randomUUID() }
});

async function call(client, action, payload = {}) {
  const { data, error } = await client.rpc('receipt_transfer_action', { action, payload });
  if (error) {
    const messages = {
      'Recipient unavailable': 'Enter another active user’s confirmed email address.',
      'Selection changed or unavailable': 'A receipt changed or is no longer available. Refresh before trying again.',
      'Fresh password confirmation required': 'Password confirmation expired. Try again.',
      'Transfer unavailable or already resolved': 'This transfer has already changed. Refresh the list.'
    };
    throw new Error(messages[error.message] || 'Could not confirm the result. Check Transfers before retrying.');
  }
  return data;
}

export function createTransferService(resolveClient = getSupabaseClient, createProof = verificationClient) {
  return {
    async list() { return call(await resolveClient(), 'list'); },
    async details(id) { return call(await resolveClient(), 'details', { id }); },
    async resolve(id, action) {
      if (!['accept', 'decline', 'cancel'].includes(action)) throw new Error('Invalid transfer decision.');
      return call(await resolveClient(), action, { id });
    },
    async send({ user, email, password, rows, current, confirmRecipient }) {
      const recipient = email.trim().toLowerCase();
      if (!recipient || recipient === user.email.trim().toLowerCase()) throw new Error('Enter another user’s email address.');
      if (!password) throw new Error('Enter your password.');
      const items = rows.map(({ dbId, updatedAt }) => ({ id: dbId, updatedAt }));
      const nonce = await call(await resolveClient(), 'challenge');
      if (!current()) throw new Error('Selection or account changed.');
      const proof = createProof();
      try {
        // Only Supabase Auth sees the password. The database requires a new, one-use
        // password session for this sender, created after the original session's challenge.
        const { data, error } = await proof.auth.signInWithPassword({ email: user.email, password });
        if (error || !data?.session || data.user?.id !== user.id) throw new Error('Could not verify your password. Try again.');
        if (!current()) throw new Error('Selection or account changed.');
        if (confirmRecipient) {
          const peer = await call(proof, 'preview', { email: recipient, nonce, items });
          if (!current() || !confirmRecipient(peer)) throw new Error('Transfer canceled. No receipts were sent.');
        }
        return await call(proof, 'send', { email: recipient, nonce, items });
      } finally {
        try { await proof.auth.signOut({ scope: 'local' }); } catch { /* The proof is memory-only. */ }
      }
    }
  };
}

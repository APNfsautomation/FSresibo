// FSResibo | Supabase JS v2. Use the existing signed-in browser client.
// Save this module in ui/ and import { profileName, editProfile } from './ui/FSResibo_profile.js'.
// At login or user change, set your greeting name with:
//   nameElement.textContent = profileName(user);
// From the Edit profile button, run:
//   await editProfile(await getSupabaseClient(), user => { nameElement.textContent = profileName(user); });
// Keep the signed-in email visible. Never use a display name to identify a transfer recipient.
// This needs no admin credential and can only edit the signed-in user's profile.
const clean = value => typeof value === 'string' ? value.trim() : '';
export function profileName(user) {
  const m = user?.user_metadata || {};
  const first = [m.given_name, m.first_name, m.full_name, m.name].map(clean).find(Boolean);
  return clean(m.display_name) || first?.split(/\s+/)[0] || clean(user?.email).split('@')[0] || '';
}

export async function editProfile(client, onSaved = () => {}) {
  if (document.querySelector('#editMyProfile')) return;
  const dialog = document.createElement('dialog');
  dialog.id = 'editMyProfile';
  dialog.setAttribute('aria-labelledby', 'profileTitle');
  dialog.style.cssText = 'width:min(420px,94vw);box-sizing:border-box;margin:auto;padding:22px;border-radius:14px;background:var(--surface,Canvas);color:var(--text,CanvasText);border:1px solid var(--border,GrayText);box-shadow:0 16px 60px #0003';
  dialog.innerHTML = `<form style="display:grid;gap:16px">
    <header><h2 id="profileTitle" style="margin:0;font-size:1.4rem">Edit profile</h2>
    <div style="overflow-wrap:anywhere;font-size:.9rem;color:var(--muted,inherit)" id="profileEmail"></div></header>
    <label style="display:grid;gap:5px">Display name
      <input name="nickname" autocomplete="nickname" maxlength="50" required disabled style="font-size:1rem;min-height:44px;width:100%;box-sizing:border-box;padding:8px;border-radius:8px">
      <small style="font-weight:400">Used in your greeting. Your login email stays the same.</small>
    </label>
    <div role="status">Loading profile…</div>
    <div style="display:flex;justify-content:flex-end;gap:8px">
      <button class="ghost" type="button">Cancel</button>
      <button class="primary" type="submit" disabled>Save changes</button>
    </div></form>`;
  const form = dialog.querySelector('form');
  const input = form.elements.nickname;
  const status = form.querySelector('[role=status]');
  const cancel = form.querySelector('[type=button]');
  const save = form.querySelector('[type=submit]');
  let busy = false;
  let id;
  dialog.onclose = () => dialog.remove();
  dialog.oncancel = e => { if (busy) e.preventDefault(); };
  cancel.onclick = () => dialog.close();
  form.onsubmit = async event => {
    event.preventDefault();
    if (busy || !id) return;
    const display_name = clean(input.value);
    if (!display_name || display_name.length > 50 || /[\x00-\x1f\x7f]/.test(display_name)) {
      status.textContent = 'Enter a name of 1 to 50 characters.';
      input.focus();
      return;
    }
    busy = cancel.disabled = input.disabled = save.disabled = true;
    status.textContent = 'Saving…';
    try {
      const current = await client.auth.getUser();
      if (current.error || current.data?.user?.id !== id) {
        status.textContent = 'Your session changed. Close this window and reopen your profile.';
        return;
      }
      const {data, error} = await client.auth.updateUser({data:{display_name}});
      if (error || data?.user?.id !== id || data.user.user_metadata?.display_name !== display_name) throw new Error();
      dialog.close();
      onSaved(data.user);
    } catch {
      status.textContent = 'Could not confirm the change. Check your profile and try again.';
    } finally {
      busy = cancel.disabled = save.disabled = input.disabled = false;
    }
  };
  document.body.append(dialog);
  dialog.showModal();
  try {
    const {data,error} = await client.auth.getUser();
    if (!dialog.open) return;
    if (error || !data?.user?.id) throw new Error();
    id = data.user.id;
    dialog.querySelector('#profileEmail').textContent = data.user.email || '';
    input.value = profileName(data.user);
    input.disabled = save.disabled = false;
    status.textContent = '';
    input.focus();
    input.select();
  } catch { status.textContent = 'Unable to load your profile. Check your sign-in and try again.'; }
}

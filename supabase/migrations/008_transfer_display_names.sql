-- Bind a password-confirmed preview to one recipient until send or challenge renewal.
alter table receipt_transfer.challenges add column preview_recipient uuid;
create or replace function receipt_transfer.act(action text, payload jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  sid uuid := (auth.jwt()->>'session_id')::uuid;
  challenge receipt_transfer.challenges%rowtype;
  batch receipt_transfer.batches%rowtype;
  destination uuid;
  destination_email text;
  origin_email text;
  requested jsonb := payload->'items';
  snapshot jsonb;
  total numeric;
  changed int;
  result jsonb;
begin
  if actor is null or sid is null or not exists (
    select 1 from auth.sessions s join auth.users u on u.id=s.user_id
    where s.id=sid and s.user_id=actor and (s.not_after is null or s.not_after>now())
      and u.deleted_at is null and coalesce(u.banned_until, '-infinity') <= now()
  ) then raise exception 'Sign in again to use transfers'; end if;

  if action='list' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id',b.id, 'incoming',b.recipient=actor, 'state',b.state, 'sentAt',b.sent_at,
      'resolvedAt',b.resolved_at, 'amount',b.amount, 'count',jsonb_array_length(b.items),
      'peerName',(select nullif(left(btrim(u.raw_user_meta_data->>'display_name'),50),'')
        from auth.users u where u.id=case when b.sender=actor then b.recipient else b.sender end
        and u.deleted_at is null),
      'peer',case when b.sender=actor then b.recipient_email else b.sender_email end,
      'ids',(select jsonb_agg(i->'id') from jsonb_array_elements(b.items) i)
    ) order by (b.state='pending') desc, b.sent_at desc,b.id), '[]') into result
    from receipt_transfer.batches b where b.sender=actor or b.recipient=actor;
    return result;
  elsif action='details' then
    select b.items into result from receipt_transfer.batches b
    where b.id=(payload->>'id')::uuid and (b.sender=actor or b.recipient=actor);
    if not found then raise exception 'Transfer unavailable'; end if;
    return result;
  elsif action='challenge' then
    insert into receipt_transfer.challenges(sender,original_session) values(actor,sid)
      on conflict(sender) do update set preview_recipient=null, nonce=gen_random_uuid(), original_session=sid, started_at=clock_timestamp()
      returning * into challenge;
    return to_jsonb(challenge.nonce);
  elsif action in ('send','preview') then
    select c.* into challenge from receipt_transfer.challenges c where c.sender=actor and c.nonce=(payload->>'nonce')::uuid
      for update;
    if not found or challenge.started_at < now()-interval '2 minutes' or sid=challenge.original_session
      or not exists (
        select 1 from auth.sessions proof
        join auth.mfa_amr_claims amr on amr.session_id=proof.id and amr.authentication_method='password'
        join auth.sessions original on original.id=challenge.original_session and original.user_id=actor
        where proof.id=sid and proof.user_id=actor and proof.created_at >= challenge.started_at
          and (original.not_after is null or original.not_after>now())
          and (original.aal::text='aal2' or not exists
            (select 1 from auth.mfa_factors f where f.user_id=actor and f.status='verified'))
      ) then raise exception 'Fresh password confirmation required'; end if;
    if jsonb_typeof(requested) is distinct from 'array' or jsonb_array_length(requested) not between 1 and 100
      then raise exception 'Select 1 to 100 receipts'; end if;
    select u.email into origin_email from auth.users u where u.id=actor and u.email_confirmed_at is not null;
    select u.id,u.email into destination,destination_email from auth.users u
      where lower(u.email)=lower(btrim(payload->>'email')) and u.id<>actor and u.email_confirmed_at is not null
        and u.deleted_at is null and coalesce(u.banned_until,'-infinity')<=now() and not u.is_anonymous and not u.is_sso_user;
    if destination is null or origin_email is null then raise exception 'Recipient unavailable'; end if;
    if challenge.preview_recipient is not null and challenge.preview_recipient<>destination
      then raise exception 'Recipient unavailable'; end if;
    if action='preview' then
      update receipt_transfer.challenges set preview_recipient=destination where sender=actor;
      return (select jsonb_build_object('email',destination_email,
        'peerName',nullif(left(btrim(u.raw_user_meta_data->>'display_name'),50),'')) from auth.users u where u.id=destination);
    end if;
    delete from receipt_transfer.challenges where sender=actor;
    -- Match the exact distinct set and lock in UUID order. Save a limited, immutable history.
    with wanted as (
      select (i->>'id')::uuid id,(i->>'updatedAt')::timestamptz stamp,ord
      from jsonb_array_elements(requested) with ordinality as src(i,ord)
    ), locked as (
      select r.id,r.store_name,r.receipt_date,r.invoice_number,r.amount,w.ord
      from public.receipts r join wanted w on w.id=r.id and w.stamp=r.updated_at
      where r.user_id=actor and r.status='available' and not r.is_on_hold and r.pending_transfer_id is null
      order by r.id for update of r
    )
    select count(distinct id), jsonb_agg(jsonb_build_object('id',id,'store',store_name,
      'date',receipt_date,'invoice',invoice_number,'amount',amount) order by ord),coalesce(sum(amount),0)
      into changed,snapshot,total from locked;
    if changed<>jsonb_array_length(requested) then raise exception 'Selection changed or unavailable'; end if;
    insert into receipt_transfer.batches(sender,recipient,sender_email,recipient_email,proof_session,items,amount)
      values(actor,destination,origin_email,destination_email,sid,snapshot,total) returning * into batch;
    update public.receipts r set pending_transfer_id=batch.id where r.user_id=actor and
      r.id in (select (i->>'id')::uuid from jsonb_array_elements(snapshot) i);
  elsif action in ('accept','decline','cancel') then
    select * into batch from receipt_transfer.batches b where b.id=(payload->>'id')::uuid and b.state='pending'
      and ((action='cancel' and actor=b.sender) or (action in ('accept','decline') and actor=b.recipient))
      for update;
    if not found then raise exception 'Transfer unavailable or already resolved'; end if;
    update public.receipts r set pending_transfer_id=null,
      user_id=case when action='accept' then batch.recipient else r.user_id end,
      received_transfer_id=case when action='accept' then batch.id else r.received_transfer_id end
      where r.pending_transfer_id=batch.id and r.user_id=batch.sender and r.status='available' and not r.is_on_hold
        and r.id in (select (i->>'id')::uuid from jsonb_array_elements(batch.items) i);
  else raise exception 'Unsupported transfer action';
  end if;
  get diagnostics changed = row_count;
  if changed<>jsonb_array_length(batch.items) then raise exception 'Incomplete transfer'; end if;
  if action<>'send' then
    update receipt_transfer.batches set state=case action when 'accept' then 'accepted'
      when 'decline' then 'declined' else 'cancelled' end, resolved_at=now() where id=batch.id returning * into batch;
  end if;
  return jsonb_build_object('id',batch.id,'state',batch.state,'count',changed);
end $$;

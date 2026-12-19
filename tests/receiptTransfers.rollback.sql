-- Run only against isolated UAT in an administrator SQL session. No persistent test accounts.
begin;
do $test$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  sa uuid:=gen_random_uuid(); sb uuid:=gen_random_uuid(); sc uuid:=gen_random_uuid();
  proof uuid; r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); held uuid:=gen_random_uuid();
  spent uuid:=gen_random_uuid(); foreign_id uuid:=gen_random_uuid();
  payload jsonb; response jsonb; batch_id uuid; bad jsonb; decision text; n int;
  target text:=b::text||'@example.invalid';
begin
  insert into auth.users(id,email,email_confirmed_at) select id,id::text||'@example.invalid',now() from unnest(array[a,b,c]) id;
  update auth.users set raw_user_meta_data=jsonb_build_object('display_name',case when id=a then 'Sender' else 'Receiver' end) where id in (a,b);
  insert into auth.sessions(id,user_id,created_at) values(sa,a,now()),(sb,b,now()),(sc,c,now());
  insert into public.receipts(id,user_id,store_name,amount,is_on_hold,status) values
    (r1,a,'Transfer test',100.50,false,'available'),(r2,a,'Test blank',null,false,'available'),
    (held,a,'Held',1,true,'available'),(spent,a,'Spent',1,false,'consumed'),(foreign_id,c,'Outside',1,false,'available');
  if has_function_privilege('anon','public.receipt_transfer_action(text,jsonb)','execute')
    or has_table_privilege('authenticated','receipt_transfer.batches','select') then raise exception 'unexpected grants'; end if;
  foreach decision in array array['cancel','decline','accept'] loop
    perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa,'role','authenticated')::text,true);
    set local role authenticated;
    payload:=jsonb_build_object('nonce',public.receipt_transfer_action('challenge'),'email',target,
      'items',jsonb_build_array(jsonb_build_object('id',r1,'updatedAt',now()),jsonb_build_object('id',r2,'updatedAt',now())));
    begin
      perform public.receipt_transfer_action('send',payload);
      raise exception 'original session bypassed password';
    exception when others then if sqlerrm<>'Fresh password confirmation required' then raise; end if; end;
    reset role;
    proof:=gen_random_uuid();
    insert into auth.sessions(id,user_id,created_at) values(proof,a,clock_timestamp());
    perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',proof,'role','authenticated')::text,true);
    set local role authenticated;
    begin
      perform public.receipt_transfer_action('send',payload);
      raise exception 'non-password session accepted';
    exception when others then if sqlerrm<>'Fresh password confirmation required' then raise; end if; end;
    reset role;
    insert into auth.mfa_amr_claims(id,session_id,authentication_method,created_at,updated_at) values(gen_random_uuid(),proof,'password',now(),now());
    set local role authenticated;
    response:=public.receipt_transfer_action('preview',payload);
    if response is distinct from jsonb_build_object('peerName','Receiver','email',target) then raise exception 'incorrect preview'; end if;
    begin
      perform public.receipt_transfer_action('send',jsonb_set(payload,'{email}',to_jsonb(c::text||'@example.invalid')));
      raise exception 'changed recipient accepted';
    exception when others then if sqlerrm<>'Recipient unavailable' then raise; end if; end;
    foreach bad in array array[to_jsonb(held),to_jsonb(spent),to_jsonb(foreign_id),to_jsonb(r1),to_jsonb(gen_random_uuid())] loop
      begin
        perform public.receipt_transfer_action('send',jsonb_set(payload,'{items,1,id}',bad));
        raise exception 'bad batch accepted';
      exception when others then if sqlerrm<>'Selection changed or unavailable' then raise; end if; end;
    end loop;
    begin
      perform public.receipt_transfer_action('send',jsonb_set(payload,'{items,0,updatedAt}',to_jsonb(now()-interval '1 second')));
      raise exception 'stale batch accepted';
    exception when others then if sqlerrm<>'Selection changed or unavailable' then raise; end if; end;
    begin
      perform public.receipt_transfer_action('send',jsonb_set(payload,'{email}',to_jsonb(a::text||'@example.invalid')));
      raise exception 'self transfer accepted';
    exception when others then if sqlerrm<>'Recipient unavailable' then raise; end if; end;
    response:=public.receipt_transfer_action('send',payload);
    batch_id:=(response->>'id')::uuid;
    if batch_id is null or response->>'state'<>'pending' then raise exception 'missing batch'; end if;
    if exists(select 1 from public.receipts where id in (r1,r2)) then raise exception 'sender can still see pending rows'; end if;
    begin
      perform public.receipt_transfer_action('send',payload);
      raise exception 'replayed challenge';
    exception when others then if sqlerrm<>'Fresh password confirmation required' then raise; end if; end;
    begin
      perform public.consume_receipts_available_unheld(array[r1]);
      raise exception 'reserved receipt consumed';
    exception when others then if sqlerrm not like 'Every receipt must be owned%' then raise; end if; end;
    delete from public.receipts where id=r1;
    if found then raise exception 'reserved receipt deleted'; end if;
    update public.receipts set amount=111 where id=r1;
    if found then raise exception 'reserved receipt edited'; end if;
    begin
      update public.receipts set received_transfer_id=batch_id where id=held;
      raise exception 'forged origin';
    exception when others then if sqlerrm<>'Transfer origin is read only' then raise; end if; end;
    begin
      perform public.receipt_transfer_action('accept',response);
      raise exception 'sender accepted';
    exception when others then if sqlerrm<>'Transfer unavailable or already resolved' then raise; end if; end;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',c,'session_id',sc,'role','authenticated')::text,true);
    if public.receipt_transfer_action('list')<>'[]'::jsonb then raise exception 'third-party list'; end if;
    begin
      perform public.receipt_transfer_action('details',response);
      raise exception 'third-party details';
    exception when others then if sqlerrm<>'Transfer unavailable' then raise; end if; end;
    begin
      perform public.receipt_transfer_action('accept',response);
      raise exception 'third-party accept';
    exception when others then if sqlerrm<>'Transfer unavailable or already resolved' then raise; end if; end;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',b,'session_id',sb,'role','authenticated')::text,true);
    if exists(select 1 from public.receipts where id in (r1,r2)) then raise exception 'premature receipt visibility'; end if;
    if public.receipt_transfer_action('list')->0->>'peerName' is distinct from 'Sender' then raise exception 'missing sender'; end if;
    if public.receipt_transfer_action('list')->0->>'state' is distinct from 'pending' then raise exception 'no notification'; end if;
    if decision='cancel' then perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa,'role','authenticated')::text,true); end if;
    perform public.receipt_transfer_action(decision,response);
    begin
      perform public.receipt_transfer_action(decision,response);
      raise exception 'replayed resolution';
    exception when others then if sqlerrm<>'Transfer unavailable or already resolved' then raise; end if; end;
    if decision='accept' then
      select count(*) into n from public.receipts where id in (r1,r2) and user_id=b and received_transfer_id=batch_id and status='available';
      if n<>2 then raise exception 'ownership or provenance'; end if;
      update public.receipts set store_name='Edited by recipient' where id=r1;
    end if;
    perform set_config('request.jwt.claims',jsonb_build_object('sub',a,'session_id',sa,'role','authenticated')::text,true);
    if public.receipt_transfer_action('details',response)->0->>'store' is distinct from 'Transfer test' then raise exception 'history changed'; end if;
    select count(*) into n from public.receipts where id in (r1,r2);
    if (decision='accept' and n<>0) or (decision<>'accept' and n<>2) then raise exception 'sender visibility'; end if;
    reset role;
  end loop;
end $test$;
select 'PASS' as transfer_checks;
rollback;

-- Outbound new-order alerts. Recipient addresses are configured in the private
-- schema at runtime and never sent to the browser or committed to source.
create table seiszn_notifications.order_recipients (
 slot smallint primary key check (slot in (1,2)),
 destination text unique not null check (destination ~ '^[A-Za-z0-9._+%-]+@gmail[.]com$')
);
alter table seiszn_notifications.order_recipients enable row level security;
revoke all on seiszn_notifications.order_recipients from public,anon,authenticated;

create or replace function seiszn_notifications.enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; src uuid; uid uuid; job uuid; dispatch_kind text; paymethod text;
begin
  if tg_table_schema='auth' and tg_table_name='users' then
    if new.email_confirmed_at is null or new.email is null then return null; end if;
    if tg_op='INSERT' or old.email_confirmed_at is null then
      k:='welcome';src:=new.id;uid:=new.id;
    elsif new.encrypted_password is distinct from old.encrypted_password then
      k:='password';src:=gen_random_uuid();uid:=new.id;
    end if;
  elsif tg_table_schema='auth' and tg_table_name='sessions' then
    if tg_op='INSERT' then k:='login';src:=new.id;uid:=new.user_id;
    else k:='logout';src:=old.id;uid:=old.user_id;end if;
  elsif tg_table_name='seiszn_sales' then
    src:=new.order_id;
    if tg_op='INSERT' and new.method='COD' then k:='cod';
    elsif tg_op='UPDATE' and new.method='Prepaid' and old.last_failure_at is null and new.last_failure_at is not null then k:='failed';
    elsif tg_op='UPDATE' and old.case_state is distinct from new.case_state then
      k:=case new.case_state
        when 'Requested' then case when new.case_kind='Cancellation' then 'cancel_request' else 'return_request' end
        when 'Declined' then case when new.case_kind='Cancellation' then 'cancel_declined' else 'return_declined' end
        when 'Return approved' then 'return_approved'
        when 'Received' then 'return_received'
        when 'Refund recorded' then 'refund'
        else null end;
    end if;
  elsif tg_table_name='orders' and old.status is distinct from new.status then
    src:=new.id;
    select method into paymethod from public.seiszn_sales where order_id=src;
    if paymethod is null then return null;end if;
    if new.status='paid' and paymethod='Prepaid' and new.razorpay_payment_id is not null then k:='paid';
    elsif new.status='cancelled' then
      if paymethod='Prepaid' and old.status='pending' and new.razorpay_order_id is not null then k:='expired';
      elsif paymethod='COD' or old.status='paid' then k:='cancelled';end if;
    elsif new.status in ('shipped','delivered') then k:=new.status; end if;
  end if;
  if k is null then return null; end if;
  if uid is not null and (select count(*) from seiszn_notifications.events where user_id=uid and kind=k and occurred>now()-interval '1 hour')>=8 then return null;end if;
  delete from seiszn_notifications.events where occurred<now()-interval '30 days';
  -- Always keep the original event, plus one ticket per configured recipient
  -- on confirmed orders only. Unique (kind, source_id) prevents replay.
  for dispatch_kind in
    select k
    union all
    select 'alert'||r.slot::text||'_'||k from seiszn_notifications.order_recipients r
      where uid is null and k in ('paid','cod')
  loop
  insert into seiszn_notifications.events(kind,source_id,user_id) values(dispatch_kind,src,uid)
    on conflict do nothing returning id into job;
  if job is not null then
    perform net.http_post(url:='https://kvaayidxazvepfblgpgg.supabase.co/functions/v1/seiszn-email/event',
      headers:=jsonb_build_object('Content-Type','application/json','x-seiszn-ticket',job::text),
      body:='{}'::jsonb,timeout_milliseconds:=18000);
  end if;
  end loop;
  return null;
exception when others then
  raise warning 'SEISZN mail event unavailable (%)',sqlstate;
  return null;
end $$;
create or replace function public.seiszn_mail_claim(ticket uuid) returns jsonb language plpgsql
security definer set search_path='' as $$
declare e seiszn_notifications.events%rowtype; destination text; number_text text; amount integer; k text; is_admin boolean:=false; alert_slot integer;
begin
 update seiszn_notifications.events set state='sending' where id=ticket and state='queued'
  and occurred>now()-interval '5 minutes' returning * into e;
 if not found then return null;end if;
 k:=e.kind;
 if e.user_id is not null then
   select email into destination from auth.users where id=e.user_id and email_confirmed_at is not null and deleted_at is null;
 else
   is_admin:=k ~ '^alert[12]_(cod|paid)$';
   if is_admin then
     alert_slot:=substr(k,6,1)::integer;
     k:=substr(k,8);
   end if;
   select case when is_admin then
     (select r.destination from seiszn_notifications.order_recipients r where r.slot=alert_slot)
     else o.email end,o.order_no,
     case when k='refund' then (select r.amount from public.refunds r where r.order_id=o.id and r.reference=s.refund_ref and r.amount>0 limit 1) else o.total end
     into destination,number_text,amount from public.orders o
     join public.seiszn_sales s on s.order_id=o.id where o.id=e.source_id
     and s.payment_alert is null and case k
       when 'paid' then s.method='Prepaid' and o.status='paid' and o.razorpay_payment_id is not null
       when 'failed' then o.status='pending' and s.last_failure_at is not null
       when 'expired' then o.status='cancelled'
       when 'cod' then o.status='pending' and s.method='COD'
       when 'cancel_request' then s.case_kind='Cancellation' and s.case_state='Requested'
       when 'cancel_declined' then s.case_kind='Cancellation' and s.case_state='Declined'
       when 'return_request' then s.case_kind<>'Cancellation' and s.case_state='Requested'
       when 'return_declined' then s.case_kind<>'Cancellation' and s.case_state='Declined'
       when 'return_approved' then s.case_state='Return approved'
       when 'return_received' then s.case_state='Received'
       when 'refund' then s.case_state='Refund recorded' and nullif(s.refund_ref,'') is not null
       else k in ('shipped','delivered','cancelled') and o.status::text=k end;
 end if;
 if destination is null or (e.user_id is null and amount is null) then
   update seiszn_notifications.events set state='skipped' where id=ticket;
   return null;
 end if;
 return jsonb_build_object('to',destination,'kind',k,'admin',is_admin,'alertSlot',alert_slot,'occurred',e.occurred,'no',number_text,'total',amount);
end $$;

-- Owner dashboard sees delivery status, never claim tickets or auth notices.
create or replace function public.seiszn_order_mail(target uuid,actor_id uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('kind',regexp_replace(e.kind,'^(admin|alert[12])_',''),
   'recipient',case when e.kind ~ '^alert[12]_' then 'Alert '||substr(e.kind,6,1) when left(e.kind,6)='admin_' then 'Admin' else 'Customer' end,
   'state',case when e.state in ('queued','sending') and e.occurred<now()-interval '5 minutes' then 'unconfirmed' else e.state end,
   'time',e.occurred) order by e.occurred desc,e.kind),'[]'::jsonb)
 from seiszn_notifications.events e where e.source_id=target and e.user_id is null
 and exists(select 1 from public.seiszn_owners where account_id=actor_id)
$$;
revoke all on function public.seiszn_order_mail(uuid,uuid) from public,anon,authenticated;
grant execute on function public.seiszn_order_mail(uuid,uuid) to service_role;

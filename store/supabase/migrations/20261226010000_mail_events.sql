-- No historical backfill. pg_net delivers a one-time ticket after commit.
create extension if not exists pg_net with schema extensions;
create schema seiszn_notifications;
revoke all on schema seiszn_notifications from public, anon, authenticated;
create table seiszn_notifications.events(
  id uuid primary key default gen_random_uuid(),
  kind text not null, source_id uuid not null, user_id uuid,
  occurred timestamptz not null default now(),
  state text not null default 'queued',
  unique(kind,source_id)
);
create index events_recent on seiszn_notifications.events(occurred);
alter table seiszn_notifications.events enable row level security;
revoke all on seiszn_notifications.events from public,anon,authenticated;
create function seiszn_notifications.enqueue() returns trigger
language plpgsql security definer set search_path='' as $$
declare k text; src uuid; uid uuid; job uuid; paymethod text;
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
    elsif tg_op='UPDATE' and new.method='Prepaid' and old.last_failure_at is null and new.last_failure_at is not null then k:='failed';end if;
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
  insert into seiszn_notifications.events(kind,source_id,user_id) values(k,src,uid)
    on conflict do nothing returning id into job;
  if job is not null then
    perform net.http_post(url:='https://kvaayidxazvepfblgpgg.supabase.co/functions/v1/seiszn-email/event',
      headers:=jsonb_build_object('Content-Type','application/json','x-seiszn-ticket',job::text),
      body:='{}'::jsonb,timeout_milliseconds:=18000);
  end if;
  return null;
exception when others then
  raise warning 'SEISZN mail event unavailable (%)',sqlstate;
  return null;
end $$;
revoke all on function seiszn_notifications.enqueue() from public,anon,authenticated;
create trigger seiszn_mail_account after insert or update of email_confirmed_at,encrypted_password on auth.users for each row execute function seiszn_notifications.enqueue();
create trigger seiszn_mail_session after insert or delete on auth.sessions for each row execute function seiszn_notifications.enqueue();
create trigger seiszn_mail_order after update of status on public.orders for each row execute function seiszn_notifications.enqueue();
create trigger seiszn_mail_sale after insert or update of last_failure_at on public.seiszn_sales for each row execute function seiszn_notifications.enqueue();

create function public.seiszn_mail_claim(ticket uuid) returns jsonb language plpgsql
security definer set search_path='' as $$
declare e seiszn_notifications.events%rowtype; destination text; number_text text; amount integer;
begin
 update seiszn_notifications.events set state='sending' where id=ticket and state='queued'
  and occurred>now()-interval '5 minutes' returning * into e;
 if not found then return null;end if;
 if e.user_id is not null then
   select email into destination from auth.users where id=e.user_id and email_confirmed_at is not null and deleted_at is null;
 else
   select o.email,o.order_no,o.total into destination,number_text,amount from public.orders o
     join public.seiszn_sales s on s.order_id=o.id where o.id=e.source_id
     and s.payment_alert is null and case e.kind
       when 'paid' then o.status='paid' and o.razorpay_payment_id is not null
       when 'failed' then o.status='pending' and s.last_failure_at is not null
       when 'expired' then o.status='cancelled'
       when 'cod' then o.status='pending' and s.method='COD'
       else o.status::text=e.kind end;
 end if;
 if destination is null then
   update seiszn_notifications.events set state='skipped' where id=ticket;
   return null;
 end if;
 return jsonb_build_object('to',destination,'kind',e.kind,'occurred',e.occurred,'no',number_text,'total',amount);
end $$;
create function public.seiszn_mail_finish(ticket uuid,ok boolean) returns void language sql
security definer set search_path='' as $$
 update seiszn_notifications.events set state=case when ok then 'accepted' else 'failed' end where id=ticket and state='sending'
$$;
revoke all on function public.seiszn_mail_claim(uuid),public.seiszn_mail_finish(uuid,boolean) from public,anon,authenticated;
grant execute on function public.seiszn_mail_claim(uuid),public.seiszn_mail_finish(uuid,boolean) to service_role;

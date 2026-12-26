-- Send each order event only to the checkout email. Keep account notices unchanged.
CREATE OR REPLACE FUNCTION seiszn_notifications.enqueue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;

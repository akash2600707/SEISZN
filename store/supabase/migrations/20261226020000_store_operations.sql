-- A verified email alone cannot re-create an owner account.
create table public.seiszn_owners(account_id uuid primary key references auth.users(id) on delete cascade);
alter table public.seiszn_owners enable row level security;
revoke all on public.seiszn_owners from public,anon,authenticated;
grant select on public.seiszn_owners to service_role;
insert into public.seiszn_owners select id from auth.users where lower(email)='admin@seiszn.in' and email_confirmed_at is not null and deleted_at is null and not is_anonymous;
do $$begin if (select count(*) from public.seiszn_owners)<>1 then raise exception 'Verify the owner account before installing';end if;end$$;

-- Only called by the backend after Auth validates the token.
create function public.seiszn_access(uid uuid,sid uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('owner',exists(select from public.seiszn_owners where account_id=uid),
 'mfa',exists(select from auth.mfa_factors f where f.user_id=uid and f.status='verified'),
 'strong',s.aal::text='aal2') from auth.sessions s where s.id=sid and s.user_id=uid and (s.not_after is null or s.not_after>now())
$$;
revoke all on function public.seiszn_access(uuid,uuid) from public,anon,authenticated;
grant execute on function public.seiszn_access(uuid,uuid) to service_role;

alter table public.seiszn_sales
 add column sent_at timestamptz, add column delivered_at timestamptz,
 add column case_kind text, add column case_state text, add column case_at timestamptz,
 add column case_reply text,add column refund_ref text,add column admin_note text,
 add column selection_at timestamptz;
alter table public.variants add column meesho_url text;
revoke all on public.orders,public.order_items,public.stock_log,public.admin_activity,public.refunds,public.customer_notes,public.seiszn_sales,public.coupons,public.settings from anon,authenticated;
revoke insert,update,delete,truncate,trigger,references on public.products,public.variants,public.product_images from anon,authenticated;
grant select,insert on public.admin_activity to service_role;
create function public.seiszn_selection(b jsonb,source_key text) returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
 if b->'selectionConfirmed' is distinct from 'true'::jsonb then raise exception 'choice';end if;
 result:=public.seiszn_checkout(b,source_key);
 if not coalesce((result->>'repeat')::boolean,false) then
   if exists(select from public.order_items i join jsonb_array_elements(b->'items') l on i.variant_id=(l->>'id')::uuid where i.order_id=(result->>'id')::uuid
       and (upper(trim(i.size)) is distinct from l->>'size' or coalesce(nullif(i.color,''),'As shown') is distinct from l->>'color')) then raise exception 'choice';end if;
   update public.seiszn_sales set selection_at=now() where order_id=(result->>'id')::uuid;
 end if;
 return result;
end $$;

-- Customer requests are private to the owner or the device that checked out.
create function public.seiszn_request_case(target uuid,uid uuid,receipt uuid,kind text) returns boolean
language plpgsql security invoker set search_path=public,pg_temp as $$
declare o record;
begin
 select ord.status,s.* into o from public.orders ord join public.seiszn_sales s on s.order_id=ord.id
 where ord.id=target and ((s.account_id=uid and uid is not null) or (s.account_id is null and s.request_id=receipt)) for update of ord,s;
 if not found or kind is null then return false;end if;
 if o.case_state is not null and not (o.case_kind='Cancellation' and o.case_state='Declined' and o.status='delivered') then return false;end if;
 if kind='Cancellation' then
   if o.status not in ('paid','pending') or o.fulfillment<>'unpacked' or (o.method='Prepaid' and o.status<>'paid') then return false;end if;
 elsif kind in ('Wrong item','Damaged item','Defective item') then
   if o.status<>'delivered' or o.delivered_at is null or o.delivered_at < now()-interval '7 days' then return false;end if;
 else return false;end if;
 update public.seiszn_sales set case_kind=kind,case_reply=null,case_state='Requested',case_at=now() where order_id=target;
 return true;
end $$;

create function public.seiszn_operate(actor_id uuid,b jsonb) returns boolean
language plpgsql security invoker set search_path=public,pg_temp as $$
declare op text:=b->>'action'; target uuid:=(b->>'id')::uuid; v record; o record; summary_text text; entity_type text:='order'; pid uuid;
begin
 if not exists(select from public.seiszn_owners where account_id=actor_id) then raise exception 'access'; end if;
 if op='inventory' then
   select a.*,p.title into strict v from public.variants a join public.products p on p.id=a.product_id where a.id=target for update of a;
   if v.price is distinct from (b->>'oldPrice')::int or v.stock is distinct from (b->>'oldStock')::int or coalesce(v.meesho_url,'') is distinct from b->>'oldLink' then return false;end if;
   if v.stock is distinct from (b->>'stock')::int then perform public.set_stock(target,(b->>'stock')::int,'SEISZN admin correction');end if;
   update public.variants set price=(b->>'price')::int,meesho_url=nullif(b->>'link','') where id=target;
   entity_type:='variant';
   summary_text:=concat(v.title,' · ',v.color,' / ',v.size,' · stock ',v.stock,' → ',b->>'stock',' · ₹',v.price,' → ₹',b->>'price',case when b->>'oldLink'<>b->>'link' then ' · link changed' else '' end);
 elsif op='product' then
   update public.products set title=b->>'title',description=b->>'description',active=(b->>'active')::boolean
    where id=target and title=b->>'oldTitle' and active=(b->>'oldActive')::boolean and coalesce(description,'')=b->>'oldDescription';
   if not found then return false;end if;
   entity_type:='product';summary_text:=concat(b->>'title',case when (b->>'active')::boolean then ' · listed' else ' · hidden' end);
 elsif op='newStyle' then
   insert into public.products(handle,title,type,description,active,size_chart)
    values('seiszn-'||target,b->>'title',b->>'category',b->>'description',false,
      jsonb_build_object('unit','inch','headers',jsonb_build_array('Size','Bust','Waist','Length'),'rows',jsonb_build_array(jsonb_build_object('Size',b->>'size','Bust',b->>'bust','Waist',b->>'waist','Length',b->>'length'))))
    returning id into pid;
   insert into public.variants(product_id,color,size,price,stock,image_file,sku) values(pid,b->>'color',b->>'size',(b->>'price')::int,(b->>'stock')::int,b->>'file',b->>'sku');
   target:=pid;entity_type:='product';summary_text:=concat(b->>'title',' · draft');
 else
   select ord.status,ord.order_no,ord.total,ord.razorpay_payment_id,s.* into strict o from public.orders ord join public.seiszn_sales s on s.order_id=ord.id where ord.id=target for update of ord,s;
   summary_text:=o.order_no;
   if op='dispatch' then
     if o.payment_alert is not null or o.fulfillment not in ('unpacked','submitted') or o.case_state='Requested' or
       not ((o.method='COD' and o.status='pending') or (o.method='Prepaid' and o.status='paid' and o.razorpay_payment_id is not null)) then return false;end if;
     update public.orders set status='shipped',awb=b->>'awb',courier=b->>'courier' where id=target;
     update public.seiszn_sales set fulfillment='shipped',sent_at=now() where order_id=target;
   elsif op='deliver' then
     if o.status<>'shipped' or o.payment_alert is not null then return false;end if;
     update public.orders set status='delivered' where id=target;
     update public.seiszn_sales set fulfillment='delivered',delivered_at=now() where order_id=target;
   elsif op='cancel' then
     if o.method<>'COD' or o.status<>'pending' or o.fulfillment<>'unpacked' or o.payment_alert is not null then return false;end if;
     if public.seiszn_release(target)<>1 then return false;end if;
     if o.case_kind='Cancellation' then update public.seiszn_sales set case_state='Cancelled' where order_id=target; end if;
   elsif op='note' then
     update public.seiszn_sales set admin_note=nullif(b->>'note','') where order_id=target and coalesce(admin_note,'')=b->>'oldNote';
     if not found then return false;end if;
   elsif op='caseUpdate' then
     if o.case_state is null or o.case_state is distinct from b->>'previous' or not (
         (o.case_state='Requested' and b->>'next'='Declined')
         or (o.case_kind<>'Cancellation' and o.case_state='Requested' and b->>'next'='Return approved')
         or (o.case_state='Return approved' and b->>'next'='Received')
         or (o.case_state='Received' and b->>'next'='Refund recorded')
         or (o.case_kind='Cancellation' and o.method='Prepaid' and o.status='paid' and o.case_state='Requested' and o.fulfillment='unpacked' and b->>'next'='Refund recorded')
     ) then return false;end if;
     if b->>'next'='Refund recorded' then
       if o.payment_alert is not null or nullif(b->>'reference','') is null then return false;end if;
       if o.case_kind='Cancellation' then
         for v in select * from public.order_items where order_id=target order by variant_id loop
           perform public.adjust_stock(v.variant_id,v.qty,'Release',o.order_no);
         end loop;
         update public.orders set status='cancelled' where id=target;
       end if;
       insert into public.refunds(order_id,amount,reason,reference,actor) values(target,o.total,o.case_kind,b->>'reference',actor_id::text);
     end if;
     update public.seiszn_sales set case_state=b->>'next',case_reply=b->>'reply',refund_ref=case when b->>'next'='Refund recorded' then b->>'reference' end where order_id=target;
     summary_text:=concat(o.order_no,' · ',b->>'next');
   else raise exception 'operation';end if;
 end if;
 insert into public.admin_activity(actor,action,entity,entity_id,summary) values(actor_id::text,'store.'||op,entity_type,target::text,summary_text);
 return true;
end $$;
revoke all on function public.seiszn_selection(jsonb,text),public.seiszn_request_case(uuid,uuid,uuid,text),public.seiszn_operate(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.seiszn_selection(jsonb,text),public.seiszn_request_case(uuid,uuid,uuid,text),public.seiszn_operate(uuid,jsonb) to service_role;

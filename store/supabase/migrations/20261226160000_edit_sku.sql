-- These existing display codes come from lib/photos.json. Reserve them without
-- writing to any inventory rows. An owner's explicit SKU takes precedence.
create function public.seiszn_display_sku(variant uuid, assigned text) returns text
language sql immutable security invoker set search_path='' as $$
 select coalesce(nullif(trim(assigned),''),case variant
  when 'f1758ad9-7e31-44d5-80ea-351784972c23'::uuid then 'SZ-S031-BPK-XL'
  when '3a3cf698-e64c-4bef-87e0-2b67bddf157d'::uuid then 'SZ-S018-KHB-M'
  when '80e4f005-0ae2-4032-a434-700242239b8e'::uuid then 'SZ-S023-BLK-XL'
  when '52468009-7a73-424a-a729-bd46e5338973'::uuid then 'SZ-S030-CRR-XXL'
  when 'a7ad1c55-f4d2-4c64-964b-b4ffb679daf9'::uuid then 'SZ-S022-DWN-L'
  when 'f029cc31-815a-47ba-8cfe-cad62addb30a'::uuid then 'SZ-S025-MIX-XL'
  when 'f79c01ca-0d1a-4542-abcc-dde09e60a63e'::uuid then 'SZ-S028-DLA-XL'
  when 'dbcc24d4-fc19-4019-a04c-6420f1c479d0'::uuid then 'SZ-S029-DPL-XL'
  when '799052c5-e760-423c-b5d9-daf40a02283a'::uuid then 'SZ-S019-PWH-M'
  when '90bfab6e-ae14-41e0-a7c6-7017942a4c41'::uuid then 'SZ-S024-DCR-XL'
  when '24ca1901-82ca-46e5-a019-b08c523a9393'::uuid then 'SZ-S027-WAG-XL'
  when 'de01a677-cfb4-4863-b156-8ba4174beca8'::uuid then 'SZ-S026-FRG-XL'
  when 'ae64354e-ea25-49e3-83bd-c780db8a5b62'::uuid then 'SZ-S032-DMR-XL'
  when 'dc608282-57a2-47d3-95db-b5edda796ad1'::uuid then 'SZ-S029-PSG-XL'
  when '1c888f61-e542-48ce-9f9b-9aa449e34058'::uuid then 'SZ-S016-DUB-M'
  when '00180553-4553-4369-9989-58d452349308'::uuid then 'SZ-S033-DUB-XL'
  when 'd60748d1-d008-4fc2-a9fb-511c8c74bf41'::uuid then 'SZ-S017-IVY-M'
  else null end)
$$;
revoke all on function public.seiszn_display_sku(uuid,text) from public,anon,authenticated;
grant execute on function public.seiszn_display_sku(uuid,text) to service_role;
create unique index seiszn_unique_variant_sku on public.variants
 (lower(public.seiszn_display_sku(id,sku)));

-- Keep the code used at checkout even when the variant is edited later.
alter table public.order_items add column sku text;
create function public.seiszn_item_sku() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 select public.seiszn_display_sku(v.id,v.sku) into new.sku from public.variants v where v.id=new.variant_id;
 return new;
end $$;
revoke all on function public.seiszn_item_sku() from public,anon,authenticated;
create trigger seiszn_item_code before insert on public.order_items
 for each row execute function public.seiszn_item_sku();

create or replace function public.seiszn_operate(actor_id uuid,b jsonb) returns boolean
language plpgsql security invoker set search_path=public,pg_temp as $$
declare op text:=b->>'action'; target uuid:=(b->>'id')::uuid; v record; o record; summary_text text; entity_type text:='order'; pid uuid;
begin
 if not exists(select from public.seiszn_owners where account_id=actor_id) then raise exception 'access'; end if;
 if op='inventory' then
   select a.*,p.title into strict v from public.variants a join public.products p on p.id=a.product_id where a.id=target for update of a;
   if v.price is distinct from (b->>'oldPrice')::int or v.stock is distinct from (b->>'oldStock')::int or coalesce(v.meesho_url,'') is distinct from b->>'oldLink' then return false;end if;
   if b ? 'sku' and (coalesce(b->>'sku','') !~ '^[A-Za-z0-9_-]{1,48}$'
        or coalesce(public.seiszn_display_sku(v.id,v.sku),'') is distinct from b->>'oldSku') then return false; end if;
   if v.stock is distinct from (b->>'stock')::int then perform public.set_stock(target,(b->>'stock')::int,'SEISZN admin correction');end if;
   update public.variants set sku=case when b ? 'sku' then b->>'sku' else sku end,
     price=(b->>'price')::int,meesho_url=nullif(b->>'link','') where id=target;
   entity_type:='variant';
   summary_text:=concat(v.title,' · ',v.color,' / ',v.size,' · stock ',v.stock,' → ',b->>'stock',' · ₹',v.price,' → ₹',b->>'price',case when b->>'oldLink'<>b->>'link' then ' · link changed' else '' end);
   if b ? 'sku' and b->>'sku' is distinct from b->>'oldSku' then
     summary_text:=concat(summary_text,' · SKU ',coalesce(nullif(b->>'oldSku',''),'none'),' → ',b->>'sku');
   end if;
 elsif op='product' then
   update public.products set title=b->>'title',description=b->>'description',active=(b->>'active')::boolean
    where id=target and title=b->>'oldTitle' and active=(b->>'oldActive')::boolean and coalesce(description,'')=b->>'oldDescription';
   if not found then return false;end if;
   entity_type:='product';summary_text:=concat(b->>'title',case when (b->>'active')::boolean then ' · listed' else ' · hidden' end);
 elsif op='newStyle' then
   if coalesce(b->>'sku','') !~ '^[A-Za-z0-9_-]{1,48}$' then return false; end if;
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

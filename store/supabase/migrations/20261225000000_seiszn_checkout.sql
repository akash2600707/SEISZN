create table public.seiszn_sales(
 order_id uuid primary key references public.orders(id) on delete cascade,
 request_id uuid unique not null, method text not null check(method in ('COD','Prepaid')),
 cod_fee integer not null, source_hash text not null, created_at timestamptz not null default now(),
 fulfillment text not null default 'unpacked', payment_ref text unique, payment_alert text
);
alter table public.seiszn_sales enable row level security;
revoke all on public.seiszn_sales from public,anon,authenticated;
grant select,insert,update on public.seiszn_sales to service_role;
create index seiszn_sales_recent on public.seiszn_sales(created_at);
create function public.seiszn_checkout(b jsonb,source_key text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
 c jsonb:=b->'customer'; lines jsonb:=b->'items'; m text:=b->>'method';
 req uuid:=(b->>'id')::uuid; o public.orders%rowtype; v record;
 amount int:=0; fee int; delivery int; seen int:=0;
begin
 if m is null or m not in ('COD','Prepaid') or req is null or
 coalesce(c->>'phone','') !~ '^[6-9][0-9]{9}$' or coalesce(c->>'pincode','') !~ '^[1-9][0-9]{5}$' or
 exists(select from unnest(array['name','city','address','state','email']) k where length(trim(coalesce(c->>k,''))) not between 2 and 180)
 or lines is null or jsonb_typeof(lines)<>'array' or jsonb_array_length(lines) not between 1 and 20
 then raise exception 'invalid'; end if;
 perform pg_advisory_xact_lock(46250108);
 select ord.* into o from public.orders ord join public.seiszn_sales s on s.order_id=ord.id
 where s.request_id=req and ord.phone=c->>'phone' and s.method=m;
 if found then return jsonb_build_object('id',o.id,'no',o.order_no,'total',o.total,'status',o.status,'gateway',o.razorpay_order_id,'repeat',true); end if;
 if (select count(*) from public.seiszn_sales s join public.orders ord on ord.id=s.order_id
 where s.created_at>now()-interval '30 minutes' and (ord.phone=c->>'phone' or s.source_hash=source_key))>=5 then raise exception 'rate'; end if;
 fee:=case when m='COD' then 30 else 0 end;
 for v in select a.*,i.qty,i.price as quoted from jsonb_to_recordset(lines) i(id uuid,qty integer,price integer)
 join public.variants a on a.id=i.id join public.products p on p.id=a.product_id
 where p.active order by a.id for update of a for share of p loop
 if v.qty is null or v.qty not between 1 and 10 or coalesce(v.stock,0)<v.qty or coalesce(v.price,0)<1 or v.price is distinct from v.quoted or nullif(trim(v.size),'') is null then raise exception 'stock';end if;
 amount:=amount+v.price*v.qty;seen:=seen+1;
 end loop;
 if seen<>jsonb_array_length(lines) or seen<>(select count(distinct (x->>'id')::uuid) from jsonb_array_elements(lines) x) then raise exception 'stock';end if;
 delivery:=case when amount>=999 then 0 else 59 end;
 if (b->>'total')::integer is distinct from amount+delivery+fee then raise exception 'price';end if;
 insert into public.orders(customer_name,phone,email,address,city,state,pincode,subtotal,shipping,total)
 values(c->>'name',c->>'phone',c->>'email',c->>'address',c->>'city',c->>'state',c->>'pincode',amount,delivery+fee,amount+delivery+fee) returning * into o;
 insert into public.seiszn_sales(order_id,request_id,method,cod_fee,source_hash) values(o.id,req,m,fee,source_key);
 for v in select a.*,p.title,i.qty from jsonb_to_recordset(lines) i(id uuid,qty integer) join public.variants a on a.id=i.id join public.products p on p.id=a.product_id order by a.id loop
 insert into public.order_items(order_id,variant_id,product_title,color,size,price,qty) values(o.id,v.id,v.title,v.color,v.size,v.price,v.qty);
 perform public.adjust_stock(v.id,-v.qty,m,o.order_no);
 end loop;
 return jsonb_build_object('id',o.id,'no',o.order_no,'total',o.total,'status',o.status);
end $$;
create function public.seiszn_release(target uuid default null)
returns integer language plpgsql security invoker set search_path=public,pg_temp as $$
declare o record; i record; n integer:=0;
begin
 for o in select ord.id,ord.order_no from public.orders ord join public.seiszn_sales s on s.order_id=ord.id
 where ord.status='pending' and s.fulfillment='unpacked' and ((target is null and s.method='Prepaid' and s.created_at<now()-interval '30 minutes') or ord.id=target)
 order by ord.id for update of ord,s skip locked loop
 for i in select * from public.order_items where order_id=o.id order by variant_id loop
 perform public.adjust_stock(i.variant_id,i.qty,'Release',o.order_no); end loop;
 update public.orders set status='cancelled' where id=o.id;n:=n+1;
 end loop;return n;
end $$;
create function public.seiszn_capture(gateway text,pay_id text,paise integer)
returns text language plpgsql security invoker set search_path=public,pg_temp as $$
declare o public.orders%rowtype;
begin
 select ord.* into o from public.orders ord join public.seiszn_sales s on s.order_id=ord.id where s.method='Prepaid' and ord.razorpay_order_id=gateway for update of ord,s;
 if not found then raise exception 'not_found';end if;
 if o.total*100 is distinct from paise then raise exception 'amount';end if;
 if o.razorpay_payment_id=pay_id then return 'paid'; end if;
 if o.status<>'pending' then
 update public.seiszn_sales set payment_alert='Captured after closure. Review and refund: '||pay_id where order_id=o.id;
 return 'review';end if;
 update public.orders set status='paid',paid_at=now(),razorpay_payment_id=pay_id where id=o.id;
 update public.seiszn_sales set payment_ref=pay_id where order_id=o.id;
 return 'paid';
end $$;
revoke execute on function public.seiszn_checkout(jsonb,text),public.seiszn_release(uuid),public.seiszn_capture(text,text,integer) from public,anon,authenticated;
grant execute on function public.seiszn_checkout(jsonb,text),public.seiszn_release(uuid),public.seiszn_capture(text,text,integer) to service_role;

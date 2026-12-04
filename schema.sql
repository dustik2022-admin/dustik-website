-- RYDE_TJ: run in Supabase Dashboard -> SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'customer' check (role in ('customer','admin')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public
as $$ begin
  insert into public.profiles(id, role) values(new.id, 'customer')
  on conflict(id) do nothing;
  return new;
end; $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(), name text not null, category text not null,
  price numeric(12,2) not null check(price >= 0), sizes text, color text, image_url text,
  description text, is_active boolean not null default true, created_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(), user_id uuid references auth.users(id) on delete set null,
  customer_name text not null, phone text not null, address text not null,
  payment_method text not null default 'cash' check(payment_method in ('cash','online')),
  total numeric(12,2) not null check(total >= 0),
  status text not null default 'new' check(status in ('new','confirmed','shipping','delivered','cancelled')),
  created_at timestamptz not null default now()
);
alter table public.orders alter column user_id drop not null;

create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id), product_name text not null,
  quantity integer not null check(quantity > 0), unit_price numeric(12,2) not null check(unit_price >= 0)
);

alter table public.profiles enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public
as $$ select exists(select 1 from public.profiles where id = auth.uid() and role = 'admin'); $$;

drop policy if exists "Profiles: own or admin read" on public.profiles;
create policy "Profiles: own or admin read" on public.profiles for select to authenticated using(id=auth.uid() or public.is_admin());
drop policy if exists "Public can read active products" on public.products;
create policy "Public can read active products" on public.products for select to anon, authenticated using(is_active=true or public.is_admin());
drop policy if exists "Admins manage products" on public.products;
create policy "Admins manage products" on public.products for all to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Customers create own orders" on public.orders;
drop policy if exists "Customers read own orders or admin reads all" on public.orders;
create policy "Admin reads all orders" on public.orders for select to authenticated using(public.is_admin());
drop policy if exists "Admins update orders" on public.orders;
create policy "Admins update orders" on public.orders for update to authenticated using(public.is_admin()) with check(public.is_admin());
drop policy if exists "Customer inserts items in own order" on public.order_items;
drop policy if exists "Customer reads own order items or admin" on public.order_items;
create policy "Admin reads order items" on public.order_items for select to authenticated using(public.is_admin());

-- Guest checkout: server fetches current prices and calculates the total.
-- The browser cannot choose its own price or insert arbitrary order rows.
create or replace function public.create_guest_order(
  p_customer_name text, p_phone text, p_address text, p_items jsonb
) returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_order_id uuid;
  v_total numeric(12,2);
  v_item record;
  v_count integer := 0;
begin
  if length(trim(coalesce(p_customer_name,''))) < 2 or length(trim(coalesce(p_phone,''))) < 6
     or length(trim(coalesce(p_address,''))) < 3 then
    raise exception 'Please provide valid contact details';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 30 then
    raise exception 'Invalid cart';
  end if;
  select coalesce(sum(p.price * x.quantity),0) into v_total
  from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
  join public.products p on p.id=x.product_id and p.is_active=true
  where x.quantity between 1 and 20;
  select count(*) into v_count from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
  join public.products p on p.id=x.product_id and p.is_active=true where x.quantity between 1 and 20;
  if v_count < 1 or v_count <> jsonb_array_length(p_items) then raise exception 'One or more products are unavailable'; end if;
  insert into public.orders(user_id,customer_name,phone,address,payment_method,total)
  values(null,trim(p_customer_name),trim(p_phone),trim(p_address),'cash',v_total) returning id into v_order_id;
  for v_item in
    select p.id as product_id,p.name,p.price,sum(x.quantity)::integer as quantity
    from jsonb_to_recordset(p_items) as x(product_id uuid, quantity integer)
    join public.products p on p.id=x.product_id and p.is_active=true
    where x.quantity between 1 and 20 group by p.id,p.name,p.price
  loop
    insert into public.order_items(order_id,product_id,product_name,quantity,unit_price)
    values(v_order_id,v_item.product_id,v_item.name,v_item.quantity,v_item.price);
  end loop;
  return v_order_id;
end; $$;
revoke all on function public.create_guest_order(text,text,text,jsonb) from public;
grant execute on function public.create_guest_order(text,text,text,jsonb) to anon, authenticated;

-- After creating your admin user in Supabase Authentication, run:
-- update public.profiles set role='admin' where id='ADMIN-USER-UUID';
-- Never expose the service_role key. Disable public sign-ups in Supabase Auth after creating the admin account.

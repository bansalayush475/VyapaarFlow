-- Single shared Supabase database for VyapaarFlow with strict per-shop isolation (RLS).
-- Run this in your central Supabase project's SQL Editor (safe to re-run to apply new columns).
-- Enable Email/Password auth under Authentication -> Providers.

create table if not exists public.shops (
  shop_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  owner_email text not null default '',
  business_name text not null default '',
  address text not null default '',
  phone text not null default '',
  gstin text not null default '',
  bank_name text not null default '',
  upi_id text not null default '',
  account_no text not null default '',
  ifsc text not null default '',
  pan text not null default '',
  updated_at timestamptz not null default now()
);
alter table public.shops add column if not exists owner_email text not null default '';
alter table public.shops add column if not exists subscription_plan text not null default 'Free Plan';
alter table public.shops add column if not exists subscription_valid_till text not null default '';
alter table public.shops enable row level security;
drop policy if exists "Shops manage own profile" on public.shops;
create policy "Shops manage own profile" on public.shops
  for all using (auth.uid() = shop_id) with check (auth.uid() = shop_id);

create table if not exists public.products (
  id text primary key,
  shop_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  sku text not null,
  category text not null default 'General',
  purchase_price double precision not null default 0,
  selling_price double precision not null default 0,
  stock double precision not null default 0,
  low_stock_at double precision not null default 5,
  unit text not null default 'pcs',
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);
create unique index if not exists idx_products_shop_sku on public.products(shop_id, sku);
create index if not exists idx_products_shop_name on public.products(shop_id, name);
alter table public.products enable row level security;
drop policy if exists "Shops manage own products" on public.products;
create policy "Shops manage own products" on public.products
  for all using (auth.uid() = shop_id) with check (auth.uid() = shop_id);

create table if not exists public.customers (
  id text primary key,
  shop_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name text not null,
  phone text not null default '',
  address text not null default '',
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
alter table public.customers add column if not exists address text not null default '';
create index if not exists idx_customers_shop on public.customers(shop_id, name);
alter table public.customers enable row level security;
drop policy if exists "Shops manage own customers" on public.customers;
create policy "Shops manage own customers" on public.customers
  for all using (auth.uid() = shop_id) with check (auth.uid() = shop_id);

create table if not exists public.sales (
  id text primary key,
  shop_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  invoice_no text not null,
  customer_id text,
  customer_name text not null,
  customer_address text not null default '',
  subtotal double precision not null,
  discount double precision not null default 0,
  tax double precision not null default 0,
  total double precision not null,
  payment_mode text not null check (payment_mode in ('cash','upi','card','credit')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.sales add column if not exists customer_address text not null default '';
alter table public.sales add column if not exists updated_at timestamptz not null default now();
create unique index if not exists idx_sales_shop_invoice on public.sales(shop_id, invoice_no);
create index if not exists idx_sales_shop_created on public.sales(shop_id, created_at desc);
alter table public.sales enable row level security;
drop policy if exists "Shops manage own sales" on public.sales;
create policy "Shops manage own sales" on public.sales
  for all using (auth.uid() = shop_id) with check (auth.uid() = shop_id);

create table if not exists public.sale_items (
  id text primary key,
  shop_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  sale_id text not null references public.sales(id) on delete cascade,
  product_id text not null,
  product_name text not null,
  unit text not null default 'pcs',
  quantity double precision not null,
  unit_price double precision not null,
  line_total double precision not null
);
create index if not exists idx_sale_items_shop_sale on public.sale_items(shop_id, sale_id);
alter table public.sale_items enable row level security;
drop policy if exists "Shops manage own sale items" on public.sale_items;
create policy "Shops manage own sale items" on public.sale_items
  for all using (auth.uid() = shop_id) with check (auth.uid() = shop_id);

create table if not exists public.sync_events (
  id text primary key,
  shop_id uuid references auth.users(id) on delete cascade default auth.uid(),
  entity text not null check (entity in ('product','customer','sale')),
  entity_id text not null,
  operation text not null,
  payload jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists sync_events_shop_created on public.sync_events(shop_id, created_at);
alter table public.sync_events enable row level security;
drop policy if exists "Shops manage own sync events" on public.sync_events;
create policy "Shops manage own sync events" on public.sync_events
  for all using (auth.uid() = shop_id) with check (auth.uid() = shop_id);

-- Developer announcements / messages shown in the Home notification bell.
-- Insert rows from Supabase Table Editor or SQL Editor to notify all shop owners:
-- insert into public.developer_messages (id, title, body, level) values ('msg-1', 'New Update', 'Backup & PDF sharing improvements are live!', 'update');
create table if not exists public.developer_messages (
  id text primary key,
  title text not null,
  body text not null,
  level text not null default 'info' check (level in ('info','update','alert')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.developer_messages enable row level security;
drop policy if exists "Anyone can read active developer messages" on public.developer_messages;
create policy "Anyone can read active developer messages" on public.developer_messages
  for select using (active = true);

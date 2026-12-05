-- ============================================================================
-- Cue Enterprise OS Upgrade Migration (005_enterprise_os.sql)
-- Safe & additive: run in Supabase Dashboard -> SQL Editor
-- ============================================================================

-- 1. Optional barcode, weight/size, and expiry tracking on products
alter table if exists public.products
  add column if not exists barcode text,
  add column if not exists size_label text,
  add column if not exists expiry_date date;

create index if not exists idx_products_business_barcode
  on public.products (business_id, barcode)
  where barcode is not null;

-- 2. Cash Drawer / Shift Register table
create table if not exists public.shift_registers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses(id) on delete cascade,
  opened_by uuid not null,
  opening_cash numeric(12, 2) not null default 0,
  expected_cash numeric(12, 2),
  counted_cash numeric(12, 2),
  variance numeric(12, 2),
  status text not null default 'open' check (status in ('open', 'closed')),
  notes text,
  opened_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists idx_shift_registers_business_opened
  on public.shift_registers (business_id, opened_at desc);

alter table public.shift_registers enable row level security;

drop policy if exists "Members can manage own business shifts" on public.shift_registers;
create policy "Members can manage own business shifts"
  on public.shift_registers
  for all
  using (
    exists (
      select 1
      from public.business_members bm
      where bm.business_id = shift_registers.business_id
        and bm.user_id = auth.uid()
        and bm.is_active = true
    )
  )
  with check (
    exists (
      select 1
      from public.business_members bm
      where bm.business_id = shift_registers.business_id
        and bm.user_id = auth.uid()
        and bm.is_active = true
    )
  );

-- ─────────────────────────────────────────────────────────────────────────────
-- Extra revenue (one-off, punctual income for the current month) becomes real
-- itemized records instead of a single accumulated number, mirroring
-- extra_expense_items: each one has a label ("c'est quoi le revenu") so it can
-- be identified and tracked individually instead of a blind running total.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.extra_revenue_items (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  amount numeric not null default 0,
  period_start date not null,
  period_end date not null,
  created_at timestamptz not null default now()
);

alter table public.extra_revenue_items enable row level security;

create policy public_all on public.extra_revenue_items
  for all using (true) with check (true);

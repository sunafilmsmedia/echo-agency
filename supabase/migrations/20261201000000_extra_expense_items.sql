-- ─────────────────────────────────────────────────────────────────────────────
-- Extra expenses (one-off, punctual costs for the current month) become real
-- itemized records instead of a single accumulated number: each one has a
-- label ("c'est quoi la dépense") and can carry an attached bank-statement
-- PDF as proof, so revenue/expense calculations can be double-checked later.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.extra_expense_items (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  amount numeric not null default 0,
  receipt_url text,
  period_start date not null,
  period_end date not null,
  created_at timestamptz not null default now()
);

alter table public.extra_expense_items enable row level security;

create policy public_all on public.extra_expense_items
  for all using (true) with check (true);

-- Storage bucket for the attached PDFs (bank statements, receipts).
insert into storage.buckets (id, name, public)
values ('expense-receipts', 'expense-receipts', true)
on conflict (id) do nothing;

create policy "expense_receipts_public_all"
  on storage.objects for all
  using (bucket_id = 'expense-receipts')
  with check (bucket_id = 'expense-receipts');

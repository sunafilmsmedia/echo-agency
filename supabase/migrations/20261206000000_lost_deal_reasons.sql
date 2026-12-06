-- ─────────────────────────────────────────────────────────────────────────────
-- Raisons pour lesquelles les prospects ne signent pas, classées à partir des
-- appels de vente (revue Fathom). Affichées dans Revenus → « Voir pourquoi on
-- perd les clients ». Une ligne par raison ; `position` donne le rang.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.lost_deal_reasons (
  id uuid primary key default gen_random_uuid(),
  position integer not null,
  label text not null,
  count integer not null default 0,
  detail text,
  examples text,
  period_label text,
  total_lost integer,
  created_at timestamptz not null default now()
);

alter table public.lost_deal_reasons enable row level security;

create policy public_all on public.lost_deal_reasons
  for all using (true) with check (true);

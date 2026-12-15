-- Demandes de référence entre clients (communauté) : un client demande,
-- depuis son portail, un courtier immobilier ou hypothécaire dans un secteur.
create table if not exists public.referral_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  requested_type text not null check (requested_type in ('immobilier', 'hypothecaire')),
  sector text not null,
  details text,
  status text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);

create index if not exists referral_requests_client_idx on public.referral_requests (client_id, created_at desc);

alter table public.referral_requests enable row level security;

create policy "public_all" on public.referral_requests for all using (true) with check (true);

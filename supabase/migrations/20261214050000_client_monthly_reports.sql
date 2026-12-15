-- Journal des rapports mensuels envoyés aux clients (edge function
-- monthly-client-report). La clé primaire empêche d'envoyer deux fois le même
-- mois au même client. RLS activée sans policy : lecture/écriture réservées
-- au serveur (service role).
create table if not exists public.client_monthly_reports (
  client_id uuid not null references public.clients(id) on delete cascade,
  year integer not null,
  month integer not null check (month between 1 and 12),
  sent_to text not null,
  tip_key text,
  sent_at timestamptz not null default now(),
  primary key (client_id, year, month)
);
alter table public.client_monthly_reports enable row level security;

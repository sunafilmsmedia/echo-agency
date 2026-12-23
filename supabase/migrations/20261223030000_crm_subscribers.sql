-- Espace « CRM » d'Echo : les abonnés au CRM (SaaS), séparés des clients d'agence.
-- Un abonné peut aussi être un client d'agence (client_id), mais ce n'est pas requis.
-- Réservé au propriétaire d'Echo pour l'instant.

create table if not exists public.crm_subscribers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  email text,
  phone text,
  client_id uuid references public.clients(id) on delete set null,
  ghl_location_id text unique,
  status text not null default 'actif'
    check (status in ('essai', 'actif', 'en_pause', 'annule')),
  monthly_price numeric not null default 127,
  setup_fee numeric,
  started_at date default current_date,
  cancelled_at date,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.crm_subscribers enable row level security;

create policy crm_subscribers_owner_all on public.crm_subscribers
  for all to authenticated
  using ((select public.is_echo_owner()))
  with check ((select public.is_echo_owner()));

revoke all on public.crm_subscribers from anon;

-- Utilisation de l'analyse d'appels par abonné (ce mois-ci et au total).
-- Les appels sont rattachés par le sous-compte CRM, sinon par le client d'agence lié.
create or replace view public.crm_subscriber_usage as
 select
    s.id as subscriber_id,
    count(r.id) as calls_total,
    count(r.id) filter (where r.analysis_md is not null) as analyzed_total,
    count(r.id) filter (where r.call_date >= m.month_start) as calls_month,
    count(r.id) filter (where r.call_date >= m.month_start and r.analysis_md is not null) as analyzed_month,
    coalesce(sum(r.duration_sec) filter (where r.call_date >= m.month_start and r.analysis_md is not null), 0) as analyzed_seconds_month,
    max(r.call_date) as last_call_at
   from public.crm_subscribers s
   cross join (
     select (date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto') as month_start
   ) m
   left join public.client_call_recordings r
     on (s.ghl_location_id is not null and r.ghl_location_id = s.ghl_location_id)
     or (s.ghl_location_id is null and s.client_id is not null and r.client_id = s.client_id)
  where (select public.is_echo_owner())
  group by s.id;

revoke all on public.crm_subscriber_usage from anon;
grant select on public.crm_subscriber_usage to authenticated, service_role;

-- Centre client des abonnés CRM : chaque abonné reçoit un code d'accès par
-- courriel et lit son espace avec ce code (page /abonne). Comme pour le portail
-- des clients d'agence, tout passe par des fonctions qui vérifient le code.

alter table public.crm_subscribers
  add column if not exists access_code text unique,
  add column if not exists access_sent_at timestamptz;

-- Code → abonné. Usage interne. Un abonné annulé n'a plus accès.
create or replace function public.crm_portal_subscriber_id(p_code text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select s.id
  from public.crm_subscribers s
  where length(trim(coalesce(p_code, ''))) >= 6
    and s.access_code = upper(trim(p_code))
    and s.status <> 'annule'
  limit 1;
$$;
revoke execute on function public.crm_portal_subscriber_id(text) from public, anon, authenticated;

-- Fiche de l'abonné + identité de l'agence (rien d'interne : ni prix, ni notes).
create or replace function public.crm_portal_snapshot(p_code text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'subscriber', jsonb_build_object(
      'name', s.name,
      'status', s.status,
      'crm_linked', s.ghl_location_id is not null,
      'started_at', s.started_at
    ),
    'agency', (
      select jsonb_build_object('name', a.name, 'slug', a.slug, 'color', a.color)
      from public.agency_settings a
      order by a.created_at
      limit 1
    )
  )
  from public.crm_subscribers s
  where s.id = public.crm_portal_subscriber_id(p_code);
$$;

-- Analyses des appels de l'abonné. Pas de transcription, pas de numéro, pas d'audio.
create or replace function public.crm_portal_call_analyses(p_code text)
returns table (
  id uuid,
  client_id uuid,
  call_date timestamptz,
  direction text,
  duration_sec integer,
  contact_name text,
  call_type text,
  deal_status text,
  close_probability integer,
  score numeric,
  summary text,
  progress text,
  analysis_md text
)
language sql stable security definer set search_path = public
as $$
  select r.id, r.client_id, r.call_date, r.direction, r.duration_sec, r.contact_name,
         r.call_type, r.deal_status, r.close_probability::integer, r.score::numeric,
         r.summary, r.progress, r.analysis_md
  from public.crm_subscribers s
  join public.client_call_recordings r
    on (s.ghl_location_id is not null and r.ghl_location_id = s.ghl_location_id)
    or (s.ghl_location_id is null and s.client_id is not null and r.client_id = s.client_id)
  where s.id = public.crm_portal_subscriber_id(p_code)
    and r.analysis_md is not null
  order by r.call_date desc
  limit 200;
$$;

revoke execute on function public.crm_portal_snapshot(text) from public;
revoke execute on function public.crm_portal_call_analyses(text) from public;
grant execute on function public.crm_portal_snapshot(text) to anon, authenticated, service_role;
grant execute on function public.crm_portal_call_analyses(text) to anon, authenticated, service_role;

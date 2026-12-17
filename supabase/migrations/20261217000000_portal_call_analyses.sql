-- Centre client : un client lit l'analyse de SES appels avec son code d'accès.
-- Le code est vérifié ici ; sans code valide, rien ne sort. Pas de
-- transcription, pas de numéro de téléphone, pas d'audio.
create or replace function public.portal_call_analyses(p_code text)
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
language sql
stable
security definer
set search_path = public
as $$
  select r.id, r.client_id, r.call_date, r.direction, r.duration_sec, r.contact_name,
         r.call_type, r.deal_status, r.close_probability::integer, r.score::numeric,
         r.summary, r.progress, r.analysis_md
  from public.client_call_recordings r
  join public.client_portal_codes c on c.client_id = r.client_id
  where c.access_code = upper(trim(p_code))
    and length(trim(coalesce(p_code, ''))) >= 6
    and r.analysis_md is not null
  order by r.call_date desc
  limit 200;
$$;

revoke execute on function public.portal_call_analyses(text) from public;
grant execute on function public.portal_call_analyses(text) to anon, authenticated;

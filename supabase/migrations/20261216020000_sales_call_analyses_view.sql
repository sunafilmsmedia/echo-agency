-- Analyse de vente : ce que le tableau de bord a le droit de lire des appels
-- des clients. La table client_call_recordings (remplie par ghl-calls-sync)
-- reste fermée (transcriptions, numéros de téléphone, audio) ; cette vue
-- n'expose que l'analyse, et seulement aux utilisateurs connectés.
create or replace view public.sales_call_analyses as
select
  r.id,
  r.client_id,
  r.call_date,
  r.direction,
  r.duration_sec,
  r.summary,
  r.coaching
from public.client_call_recordings r
where r.coaching is not null and r.client_id is not null;

revoke all on public.sales_call_analyses from public, anon;
grant select on public.sales_call_analyses to authenticated;

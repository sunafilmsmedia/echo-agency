-- La fonction ghl-calls-sync écrit maintenant l'analyse dans des colonnes
-- dédiées (type d'appel, statut, probabilité, note, progression, analyse
-- complète en markdown). La vue suit ce format. Toujours sans transcription,
-- sans numéro de téléphone, et réservée aux utilisateurs connectés.
drop view if exists public.sales_call_analyses;

create view public.sales_call_analyses as
select
  r.id,
  r.client_id,
  r.call_date,
  r.direction,
  r.duration_sec,
  r.contact_name,
  r.call_type,
  r.deal_status,
  r.close_probability,
  r.score,
  r.summary,
  r.progress,
  r.analysis_md,
  r.drive_file_url
from public.client_call_recordings r
where r.analysis_md is not null and r.client_id is not null;

revoke all on public.sales_call_analyses from public, anon;
grant select on public.sales_call_analyses to authenticated;

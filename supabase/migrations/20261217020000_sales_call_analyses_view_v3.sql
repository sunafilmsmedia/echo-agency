-- La vue montre aussi les vrais appels (20 s et plus) qui n'ont pas pu être
-- analysés, avec has_audio pour dire pourquoi : sans enregistrement dans Go
-- High Level, il n'y a rien à transcrire. Le tableau de bord affiche ainsi un
-- client dès que ses appels remontent, même avant la première analyse.
create or replace view public.sales_call_analyses as
select
  r.id,
  r.client_id,
  r.call_date,
  r.direction,
  r.duration_sec,
  r.summary,
  r.coaching,
  r.contact_name,
  r.call_type,
  r.deal_status,
  r.close_probability,
  r.score,
  r.progress,
  r.analysis_md,
  r.drive_file_url,
  (r.audio_path is not null) as has_audio
from public.client_call_recordings r
where r.client_id is not null
  and (r.analysis_md is not null or r.duration_sec >= 20);

revoke all on public.sales_call_analyses from public, anon;
grant select on public.sales_call_analyses to authenticated;

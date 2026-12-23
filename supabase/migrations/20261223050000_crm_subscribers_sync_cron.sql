-- Synchronisation automatique des abonnés CRM, toutes les heures.
-- Le secret de la tâche planifiée est généré et gardé dans la base (schéma
-- « private », non exposé) : il n'apparaît dans aucun fichier.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists private.cron_secrets (
  name text primary key,
  secret text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into private.cron_secrets (name) values ('crm-subscribers-sync') on conflict do nothing;

create or replace function public.check_cron_secret(p_name text, p_secret text)
returns boolean
language sql
stable
security definer
set search_path = private, public
as $$
  select exists (
    select 1 from private.cron_secrets s
    where s.name = p_name and coalesce(p_secret, '') <> '' and s.secret = p_secret
  );
$$;
revoke all on function public.check_cron_secret(text, text) from public, anon, authenticated;
grant execute on function public.check_cron_secret(text, text) to service_role;

select cron.schedule(
  'crm-subscribers-sync',
  '7 * * * *',
  $cron$
  select net.http_post(
    url := 'https://tlnloltisfsipiaufmbk.supabase.co/functions/v1/crm-subscribers-sync',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', (select 'Bearer ' || split_part(split_part(command, 'Bearer ', 2), '''', 1) from cron.job where jobname = 'ghl-calls-sync'),
      'x-cron-secret', (select secret from private.cron_secrets where name = 'crm-subscribers-sync')
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000
  )
  $cron$
);

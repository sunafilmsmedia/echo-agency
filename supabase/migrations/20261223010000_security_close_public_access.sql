-- Sécurité, étape 2 : fermer les tables à la clé publique.
-- Avant : la plupart des tables avaient une règle « public_all » (tout le monde,
-- même sans connexion, pouvait lire et écrire). Après : seul le personnel d'Echo
-- (propriétaire ou membre d'équipe actif) y a accès. Le portail client continue
-- de passer par les fonctions portal_* (qui vérifient le code du client), et les
-- fonctions serveur utilisent la clé secrète : rien de cela n'est touché.
--
-- Retour en arrière : remettre « to public using (true) with check (true) »
-- sur les règles ci-dessous.

-- 1. Tables : règles existantes resserrées (alter, aucune suppression).
do $$
declare p record;
begin
  for p in
    select tablename, policyname, cmd
    from pg_policies
    where schemaname = 'public'
      and policyname in ('public_all', 'public_read', 'auth_channels', 'auth_meetings', 'auth_messages')
  loop
    if p.cmd = 'SELECT' then
      execute format(
        'alter policy %I on public.%I to authenticated using ((select public.is_echo_staff()))',
        p.policyname, p.tablename);
    else
      execute format(
        'alter policy %I on public.%I to authenticated using ((select public.is_echo_staff())) with check ((select public.is_echo_staff()))',
        p.policyname, p.tablename);
    end if;
  end loop;
end $$;

-- 2. Équipe : avant, tout compte connecté qui n'était pas membre d'équipe était
--    traité comme propriétaire (y compris un inconnu fraîchement inscrit).
alter policy team_members_owner_write on public.team_members
  to authenticated
  using ((select public.is_echo_owner()))
  with check ((select public.is_echo_owner()));
alter policy team_members_read on public.team_members
  to authenticated
  using ((select public.is_echo_staff()));

-- 3. Vues qui contournaient les règles des tables : réservées au personnel.
create or replace view public.sales_call_analyses as
 select id,
    client_id,
    call_date,
    direction,
    duration_sec,
    summary,
    coaching,
    contact_name,
    call_type,
    deal_status,
    close_probability,
    score,
    progress,
    analysis_md,
    drive_file_url,
    (audio_path is not null) as has_audio
   from public.client_call_recordings r
  where client_id is not null
    and (analysis_md is not null or duration_sec >= 20)
    and (select public.is_echo_staff());

create or replace view public.agency_integrations_public as
 select id,
    agency_id,
    provider,
    scope,
    metadata,
    expires_at,
    created_at,
    updated_at
   from public.agency_integrations
  where (select public.is_echo_staff());

revoke all on public.sales_call_analyses from anon;
revoke all on public.agency_integrations_public from anon;
revoke all on public.client_sales_contacts from anon;
grant select on public.sales_call_analyses to authenticated, service_role;
grant select on public.agency_integrations_public to authenticated, service_role;

-- 4. Fonctions internes : plus appelables sans connexion.
revoke all on function public.rls_auto_enable() from public, anon, authenticated;
revoke all on function public.trigger_send_client_access_code() from public, anon, authenticated;
revoke all on function public.trigger_send_client_access_code_insert() from public, anon, authenticated;
revoke all on function public.calculate_revenue_metrics() from public, anon;
revoke all on function public.is_team_member() from public, anon;
grant execute on function public.calculate_revenue_metrics() to authenticated, service_role;
grant execute on function public.is_team_member() to authenticated, service_role;

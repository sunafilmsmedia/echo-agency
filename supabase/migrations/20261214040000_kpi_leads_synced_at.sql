-- Date du dernier import de leads Go High Level, par ligne. Sert à avertir
-- dans le dashboard quand l'import quotidien ne passe plus (updated_at ne
-- suffit pas : la synchro des vues Metricool le modifie aussi).
alter table public.kpi_client_month add column if not exists leads_synced_at timestamptz;

update public.kpi_client_month set leads_synced_at = updated_at
where year = 2026 and month = 12 and leads is not null and leads_synced_at is null;

create or replace function public.record_ghl_month(
  p_location_id text, p_year integer, p_month integer, p_leads integer, p_closed integer default null
) returns text
language plpgsql
as $$
declare
  v_client uuid;
  v_name text;
begin
  if p_month < 1 or p_month > 12 or p_leads < 0 or coalesce(p_closed, 0) < 0 then
    raise exception 'Valeurs invalides (mois %, leads %, closés %)', p_month, p_leads, p_closed;
  end if;
  select id, name into v_client, v_name from public.clients where ghl_location_id = p_location_id;
  if v_client is null then
    return 'ignoré : aucun client Echo rattaché au sous-compte ' || p_location_id;
  end if;
  insert into public.kpi_client_month (client_id, year, month, leads, closed, budget, updated_at, leads_synced_at)
  values (v_client, p_year, p_month, p_leads, p_closed, 1200, now(), now())
  on conflict (client_id, year, month) do update set
    leads = excluded.leads,
    closed = coalesce(excluded.closed, public.kpi_client_month.closed),
    budget = coalesce(public.kpi_client_month.budget, 1200),
    updated_at = now(),
    leads_synced_at = now();
  return 'ok : ' || trim(v_name) || ' ' || p_year || '-' || lpad(p_month::text, 2, '0') || ' → ' || p_leads || ' leads';
end;
$$;

revoke execute on function public.record_ghl_month(text, integer, integer, integer, integer) from public, anon, authenticated;

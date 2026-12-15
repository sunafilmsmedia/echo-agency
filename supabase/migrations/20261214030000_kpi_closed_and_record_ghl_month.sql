-- Clients closés du mois (Go High Level) + point d'entrée unique pour l'import
-- quotidien des leads : record_ghl_month(sous-compte, année, mois, leads, closés).
-- La fonction retrouve le client par son sous-compte, remplace les leads du
-- mois (idempotent), ne touche ni aux vues ni aux vidéos, et met le budget
-- pub à 1 200 $ seulement s'il est vide.
alter table public.kpi_client_month add column if not exists closed integer;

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
  insert into public.kpi_client_month (client_id, year, month, leads, closed, budget, updated_at)
  values (v_client, p_year, p_month, p_leads, p_closed, 1200, now())
  on conflict (client_id, year, month) do update set
    leads = excluded.leads,
    closed = coalesce(excluded.closed, public.kpi_client_month.closed),
    budget = coalesce(public.kpi_client_month.budget, 1200),
    updated_at = now();
  return 'ok : ' || trim(v_name) || ' ' || p_year || '-' || lpad(p_month::text, 2, '0') || ' → ' || p_leads || ' leads';
end;
$$;

revoke execute on function public.record_ghl_month(text, integer, integer, integer, integer) from public, anon, authenticated;

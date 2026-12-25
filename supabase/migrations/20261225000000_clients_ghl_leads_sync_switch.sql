-- Leads automatiques : un interrupteur par client.
-- La synchronisation quotidienne compte chaque nouveau contact du CRM comme un
-- lead. C'est faux pour un client qui ne fait pas de publicité et qui ajoute
-- simplement ses propres contacts. Avec ghl_leads_sync = false, la fonction
-- ignore ce client : aucun lead ni budget pub n'est écrit pour lui.
alter table public.clients add column if not exists ghl_leads_sync boolean not null default true;

create or replace function public.record_ghl_month(p_location_id text, p_year integer, p_month integer, p_leads integer, p_closed integer default null::integer)
 returns text
 language plpgsql
as $function$
declare
  v_client uuid;
  v_name text;
  v_sync boolean;
begin
  if p_month < 1 or p_month > 12 or p_leads < 0 or coalesce(p_closed, 0) < 0 then
    raise exception 'Valeurs invalides (mois %, leads %, closés %)', p_month, p_leads, p_closed;
  end if;
  select id, name, ghl_leads_sync into v_client, v_name, v_sync from public.clients where ghl_location_id = p_location_id;
  if v_client is null then
    return 'ignoré : aucun client Echo rattaché au sous-compte ' || p_location_id;
  end if;
  if not v_sync then
    return 'ignoré : ' || trim(v_name) || ' ne fait pas de publicité, ses contacts ne sont pas comptés comme des leads';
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
$function$;

-- Saran Keita : pas de publicité. Interrupteur coupé et ligne de décembre 2026 vidée.
update public.clients set ghl_leads_sync = false where ghl_location_id = 'ttfGsArMuPSjiFjprXGi';

update public.kpi_client_month k
set leads = null, closed = null, budget = null, leads_synced_at = null, updated_at = now()
from public.clients c
where c.id = k.client_id and c.ghl_location_id = 'ttfGsArMuPSjiFjprXGi'
  and k.year = 2026 and k.month = 12;

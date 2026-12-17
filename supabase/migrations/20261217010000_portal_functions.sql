-- Centre client : le portail ne lit plus les tables directement. Chaque
-- fonction reçoit le code d'accès du client, le vérifie, et ne renvoie (ou
-- n'écrit) que ce qui appartient à ce client. Ajout seulement : les tables et
-- leurs règles ne changent pas ici.

-- Code → client. Usage interne (appelée par les fonctions ci-dessous).
create or replace function public.portal_client_id(p_code text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select c.client_id
  from public.client_portal_codes c
  where length(trim(coalesce(p_code, ''))) >= 6
    and c.access_code = upper(trim(p_code))
  limit 1;
$$;
revoke execute on function public.portal_client_id(text) from public, anon, authenticated;

-- Le code existe-t-il ? (écran de connexion)
create or replace function public.portal_check_code(p_code text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.portal_client_id(p_code) is not null;
$$;

-- Fiche du client + identité de l'agence, limitées à ce que le portail affiche
-- (aucune clé d'API, aucune note interne).
create or replace function public.portal_snapshot(p_code text)
returns jsonb
language sql stable security definer set search_path = public
as $$
  select jsonb_build_object(
    'client', jsonb_build_object(
      'id', c.id, 'name', c.name, 'industry', c.industry, 'status', c.status,
      'greeting_name', c.greeting_name, 'city', c.city,
      'google_drive_url', c.google_drive_url,
      'monthly_recurring_revenue', c.monthly_recurring_revenue,
      'monthly_views', c.monthly_views, 'cost_per_lead', c.cost_per_lead,
      'videos_per_month', c.videos_per_month, 'next_shoot_date', c.next_shoot_date,
      'metricool_blog_id', c.metricool_blog_id
    ),
    'agency', (
      select jsonb_build_object(
        'id', a.id, 'name', a.name, 'slug', a.slug, 'color', a.color,
        'script_gpt_url', a.script_gpt_url, 'brand_guide_url', a.brand_guide_url
      )
      from public.agency_settings a
      order by a.created_at
      limit 1
    )
  )
  from public.clients c
  where c.id = public.portal_client_id(p_code);
$$;

-- Statistiques mois par mois du client.
create or replace function public.portal_kpi_months(p_code text)
returns table (
  year integer, month integer, views integer, leads integer, budget numeric, closed integer,
  views_breakdown jsonb, views_synced_at timestamptz
)
language sql stable security definer set search_path = public
as $$
  select k.year, k.month, k.views, k.leads, k.budget, k.closed, k.views_breakdown, k.views_synced_at
  from public.kpi_client_month k
  where k.client_id = public.portal_client_id(p_code)
  order by k.year desc, k.month desc
  limit 24;
$$;

-- Carnet partagé : lecture.
create or replace function public.portal_journal(p_code text)
returns setof public.client_journal_entries
language sql stable security definer set search_path = public
as $$
  select j.*
  from public.client_journal_entries j
  where j.client_id = public.portal_client_id(p_code)
  order by j.created_at desc;
$$;

-- Carnet partagé : le client publie une note (toujours signée « client »).
create or replace function public.portal_add_journal_entry(p_code text, p_content text)
returns uuid
language plpgsql security definer set search_path = public
as $$
declare
  v_client uuid := public.portal_client_id(p_code);
  v_content text := trim(coalesce(p_content, ''));
begin
  if v_client is null then
    raise exception 'Code d''accès invalide';
  end if;
  if length(v_content) = 0 or length(v_content) > 5000 then
    raise exception 'Message vide ou trop long';
  end if;
  insert into public.client_journal_entries (client_id, content, author)
  values (v_client, v_content, 'client');
  return v_client;
end;
$$;

-- Demandes de référence : lecture des demandes du client.
create or replace function public.portal_referral_requests(p_code text)
returns setof public.referral_requests
language sql stable security definer set search_path = public
as $$
  select r.*
  from public.referral_requests r
  where r.client_id = public.portal_client_id(p_code)
  order by r.created_at desc;
$$;

-- Demandes de référence : création + trace dans le carnet partagé.
-- Renvoie le client et le texte de la note (pour le courriel à l'agence).
create or replace function public.portal_create_referral_request(
  p_code text, p_type text, p_sector text, p_details text default null
) returns jsonb
language plpgsql security definer set search_path = public
as $$
declare
  v_client uuid := public.portal_client_id(p_code);
  v_sector text := trim(coalesce(p_sector, ''));
  v_details text := nullif(trim(coalesce(p_details, '')), '');
  v_content text;
begin
  if v_client is null then
    raise exception 'Code d''accès invalide';
  end if;
  if p_type not in ('immobilier', 'hypothecaire') then
    raise exception 'Type de référence invalide';
  end if;
  if length(v_sector) = 0 or length(v_sector) > 200 or length(coalesce(v_details, '')) > 2000 then
    raise exception 'Secteur manquant ou texte trop long';
  end if;
  insert into public.referral_requests (client_id, requested_type, sector, details)
  values (v_client, p_type, v_sector, v_details);
  v_content := '🤝 Demande de référence : '
    || case p_type when 'immobilier' then 'courtier immobilier' else 'courtier hypothécaire' end
    || E'\nSecteur : ' || v_sector
    || coalesce(E'\nDétails : ' || v_details, '');
  insert into public.client_journal_entries (client_id, content, author)
  values (v_client, v_content, 'client');
  return jsonb_build_object('client_id', v_client, 'content', v_content);
end;
$$;

revoke execute on function
  public.portal_check_code(text),
  public.portal_snapshot(text),
  public.portal_kpi_months(text),
  public.portal_journal(text),
  public.portal_add_journal_entry(text, text),
  public.portal_referral_requests(text),
  public.portal_create_referral_request(text, text, text, text)
from public;

grant execute on function
  public.portal_check_code(text),
  public.portal_snapshot(text),
  public.portal_kpi_months(text),
  public.portal_journal(text),
  public.portal_add_journal_entry(text, text),
  public.portal_referral_requests(text),
  public.portal_create_referral_request(text, text, text, text)
to anon, authenticated;

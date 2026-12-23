-- Sécurité, étape 1 (ajout seulement, rien n'est fermé ici).
-- Prépare la fermeture des tables à la clé publique :
--   1. echo_owners : qui est propriétaire d'Echo (accès complet)
--   2. is_echo_owner() / is_echo_staff() : utilisés par les règles d'accès
--   3. deux fonctions publiques minimales pour les pages hors connexion
--      (inscription avec code d'invitation, page d'accès client par slug),
--      qui lisaient agency_settings directement avec la clé publique.

create table if not exists public.echo_owners (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.echo_owners enable row level security;
-- Aucune règle : seules les fonctions ci-dessous (security definer) la lisent.
revoke all on public.echo_owners from anon, authenticated;

-- Propriétaire actuel = compte connecté qui n'est pas un membre d'équipe
-- (c'est la règle que l'app appliquait déjà).
insert into public.echo_owners (user_id)
select u.id
from auth.users u
where not exists (
  select 1 from public.team_members t where lower(t.email) = lower(u.email)
)
on conflict do nothing;

create or replace function public.is_echo_owner()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.echo_owners o where o.user_id = auth.uid());
$$;

-- Personnel d'Echo : propriétaire, membre d'équipe actif, ou fonction serveur.
create or replace function public.is_echo_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce(auth.role(), '') = 'service_role'
    or exists (select 1 from public.echo_owners o where o.user_id = auth.uid())
    or exists (
      select 1 from public.team_members t
      where t.active
        and lower(t.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
        and coalesce(auth.jwt() ->> 'email', '') <> ''
    );
$$;

revoke all on function public.is_echo_owner() from public;
revoke all on function public.is_echo_staff() from public;
grant execute on function public.is_echo_owner() to authenticated, service_role;
grant execute on function public.is_echo_staff() to authenticated, service_role;

-- Inscription : vérifie le code d'invitation sans exposer agency_settings.
create or replace function public.public_check_invite_code(p_code text)
returns table (id uuid, name text)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.name
  from public.agency_settings s
  where coalesce(trim(p_code), '') <> ''
    and upper(s.invite_code) = upper(trim(p_code))
  limit 1;
$$;

-- Page /clients/:slug : seulement le nom et la couleur de l'agence.
create or replace function public.public_agency_by_slug(p_slug text)
returns table (id uuid, name text, slug text, color text)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.name, s.slug, s.color
  from public.agency_settings s
  where s.slug = p_slug
  limit 1;
$$;

revoke all on function public.public_check_invite_code(text) from public;
revoke all on function public.public_agency_by_slug(text) from public;
grant execute on function public.public_check_invite_code(text) to anon, authenticated, service_role;
grant execute on function public.public_agency_by_slug(text) to anon, authenticated, service_role;

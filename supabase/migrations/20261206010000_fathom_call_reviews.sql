-- ─────────────────────────────────────────────────────────────────────────────
-- Synchronisation Fathom → taux de closing (edge function fathom-closing-sync).
-- fathom_call_reviews garde le classement de chaque enregistrement pour ne
-- l'analyser qu'une fois. Aucune policy : seule la fonction (service role) y
-- accède. Le passage hebdomadaire (pg_cron, lundi 11 h UTC) est créé à la main
-- dans le projet, hors migration, parce qu'il contient l'URL et la clé du projet.
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.fathom_call_reviews (
  recording_id bigint primary key,
  title text,
  call_date timestamptz,
  is_sales_call boolean not null default false,
  prospect text,
  outcome text,
  reason text,
  reviewed_at timestamptz not null default now()
);
alter table public.fathom_call_reviews enable row level security;

alter table public.lost_deal_reasons add column if not exists total_prospects integer;
alter table public.lost_deal_reasons add column if not exists synced_at timestamptz;

create extension if not exists pg_cron;

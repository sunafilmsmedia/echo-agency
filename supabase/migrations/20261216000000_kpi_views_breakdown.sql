-- Détail des vues par réseau (Instagram / TikTok / Facebook) et date de la
-- dernière lecture Metricool, pour le bouton « Mettre à jour mes vues ».
alter table public.kpi_client_month add column if not exists views_breakdown jsonb;
alter table public.kpi_client_month add column if not exists views_synced_at timestamptz;

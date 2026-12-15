-- Marque Metricool rattachée au client : sert à la synchro mensuelle des vues
-- (edge function metricool-views-sync).
alter table public.clients add column if not exists metricool_blog_id bigint;

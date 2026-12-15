-- Sous-compte Go High Level rattaché au client : servira à la synchro des
-- leads et des clients closés. Le rattachement lui-même est fait en données.
alter table public.clients add column if not exists ghl_location_id text;

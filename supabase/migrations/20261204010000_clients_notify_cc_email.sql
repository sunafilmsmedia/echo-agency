-- Copie conforme additionnelle pour les courriels automatiques ClickUp
-- (notify-ideas-review, notify-videos-ready) : le gestionnaire du client,
-- en plus de l'adresse de l'agence. Nullable — vide = agence seulement.
alter table public.clients add column if not exists notify_cc_email text;

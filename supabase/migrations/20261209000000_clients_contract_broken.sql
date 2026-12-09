-- ─────────────────────────────────────────────────────────────────────────────
-- Statut « Bris de contrat » : le client a arrêté son contrat avant la fin.
-- On garde la raison et la date de l'arrêt ; ce statut compte comme un client
-- perdu partout dans Echo (churn, graphique des signatures, KPI).
-- ─────────────────────────────────────────────────────────────────────────────

alter type public.client_status add value if not exists 'contract_broken';
alter table public.clients add column if not exists contract_break_reason text;
alter table public.clients add column if not exists contract_break_date date;

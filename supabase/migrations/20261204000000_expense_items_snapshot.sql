-- ─────────────────────────────────────────────────────────────────────────────
-- Les dépenses récurrentes (expense_items) sont une liste mutable "en cours" —
-- pas de trace par mois. On ajoute un instantané jsonb sur revenue_metrics,
-- écrit à chaque auto-sync du mois courant, pour garder le détail (catégorie,
-- label, montant) exact de ce qu'était la liste ce mois-là, consultable plus
-- tard même si les items ont changé depuis.
-- ─────────────────────────────────────────────────────────────────────────────

alter table public.revenue_metrics
  add column if not exists expense_items_snapshot jsonb not null default '[]'::jsonb;

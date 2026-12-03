-- ─────────────────────────────────────────────────────────────────────────────
-- Progression salariale — suivi par employé sur la grille 36 mois (marketing,
-- montage, vidéaste), révision aux 6 mois, % de croissance SFM selon le MRR.
-- salary_employees = fiche courante de chaque employé ; salary_revision_history
-- = journal de chaque révision appliquée (date, avant/après, raison).
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.salary_employees (
  id uuid primary key default gen_random_uuid(),
  nom text not null,
  piste text not null check (piste in ('marketing', 'montage', 'videaste')),
  echelon integer not null,
  bande integer not null default 0,
  salaire_annuel numeric not null,
  date_entree date not null,
  date_echelon date not null,
  date_bande date,
  derniere_revision date,
  ajustement_acquis numeric not null default 0,
  revision_reportee_au date,
  created_at timestamptz not null default now()
);

alter table public.salary_employees enable row level security;

create policy public_all on public.salary_employees
  for all using (true) with check (true);

create table if not exists public.salary_revision_history (
  id uuid primary key default gen_random_uuid(),
  employee_id uuid not null references public.salary_employees(id) on delete cascade,
  date date not null,
  statut text not null,
  titre text not null,
  echelon_avant integer not null,
  echelon_apres integer not null,
  bande_avant integer not null default 0,
  bande_apres integer not null default 0,
  salaire_avant numeric not null,
  salaire_apres numeric not null,
  hausse numeric not null,
  ajustement_acquis numeric not null,
  raison text not null,
  created_at timestamptz not null default now()
);

alter table public.salary_revision_history enable row level security;

create policy public_all on public.salary_revision_history
  for all using (true) with check (true);

create index if not exists salary_revision_history_employee_id_idx
  on public.salary_revision_history (employee_id, date desc);

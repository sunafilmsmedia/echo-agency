-- Objectif annuel par année : l'objectif 2027 ne doit pas écraser celui de 2026.
create table if not exists public.revenue_yearly_goals (
  year int primary key,
  goal numeric not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.revenue_yearly_goals enable row level security;

create policy "public_all" on public.revenue_yearly_goals for all using (true) with check (true);

insert into public.revenue_yearly_goals (year, goal) values (2026, 750000), (2027, 1500000)
on conflict (year) do nothing;

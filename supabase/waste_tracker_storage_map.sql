-- Shelf Control: food waste history and graphical storage compartments.
-- Run once in Supabase SQL Editor after the existing family migrations.

alter table public.items
  add column if not exists storage_section text not null default '';

create table if not exists public.waste_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  household_id uuid references public.households(id) on delete cascade,
  item_name text not null,
  category text not null default 'Sonstiges',
  amount integer not null check (amount > 0),
  outcome text not null check (outcome in ('consumed','discarded')),
  reason text,
  created_at timestamptz not null default now()
);

alter table public.waste_events enable row level security;
drop policy if exists waste_events_select_household on public.waste_events;
drop policy if exists waste_events_insert_household on public.waste_events;
create policy waste_events_select_household on public.waste_events
for select to authenticated using (
  user_id = (select auth.uid())
  or (household_id is not null and private.is_household_member(household_id))
);
create policy waste_events_insert_household on public.waste_events
for insert to authenticated with check (
  user_id = (select auth.uid())
  and (household_id is null or private.is_household_member(household_id))
);
grant select, insert on public.waste_events to authenticated;

do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='waste_events') then
    alter publication supabase_realtime add table public.waste_events;
  end if;
end $$;

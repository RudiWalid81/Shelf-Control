-- Shelf Control: individuelle Lagerorte pro Benutzer
-- Einmal im Supabase SQL Editor ausführen.

create table if not exists public.storage_locations (
    id         uuid primary key default gen_random_uuid(),
    user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name       text not null check (char_length(name) between 1 and 80),
    created_at timestamptz not null default now(),
    unique (user_id, name)
);

alter table public.storage_locations enable row level security;

drop policy if exists storage_locations_select_own on public.storage_locations;
drop policy if exists storage_locations_insert_own on public.storage_locations;
drop policy if exists storage_locations_update_own on public.storage_locations;
drop policy if exists storage_locations_delete_own on public.storage_locations;

create policy storage_locations_select_own on public.storage_locations for select to authenticated
    using (user_id = (select auth.uid()));
create policy storage_locations_insert_own on public.storage_locations for insert to authenticated
    with check (user_id = (select auth.uid()));
create policy storage_locations_update_own on public.storage_locations for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy storage_locations_delete_own on public.storage_locations for delete to authenticated
    using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.storage_locations to authenticated;

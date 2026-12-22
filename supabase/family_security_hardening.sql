-- Security hardening for household helper functions.
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create or replace function private.is_household_member(p_household_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members hm
    where hm.household_id = p_household_id
      and hm.user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_household_member(uuid) from public, anon;
grant execute on function private.is_household_member(uuid) to authenticated;

drop policy if exists items_select_household on public.items;
drop policy if exists items_insert_household on public.items;
drop policy if exists items_update_household on public.items;
drop policy if exists items_delete_household on public.items;
create policy items_select_household on public.items for select to authenticated
  using (private.is_household_member(family_id));
create policy items_insert_household on public.items for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_household_member(family_id));
create policy items_update_household on public.items for update to authenticated
  using (private.is_household_member(family_id))
  with check (private.is_household_member(family_id));
create policy items_delete_household on public.items for delete to authenticated
  using (private.is_household_member(family_id));

drop policy if exists storage_locations_select_household on public.storage_locations;
drop policy if exists storage_locations_insert_household on public.storage_locations;
drop policy if exists storage_locations_update_household on public.storage_locations;
drop policy if exists storage_locations_delete_household on public.storage_locations;
create policy storage_locations_select_household on public.storage_locations for select to authenticated
  using (private.is_household_member(family_id));
create policy storage_locations_insert_household on public.storage_locations for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_household_member(family_id));
create policy storage_locations_update_household on public.storage_locations for update to authenticated
  using (private.is_household_member(family_id))
  with check (private.is_household_member(family_id));
create policy storage_locations_delete_household on public.storage_locations for delete to authenticated
  using (private.is_household_member(family_id));

drop policy if exists households_select_member on public.households;
create policy households_select_member on public.households for select to authenticated
  using (private.is_household_member(id));
drop policy if exists household_members_select_member on public.household_members;
create policy household_members_select_member on public.household_members for select to authenticated
  using (private.is_household_member(household_id));

revoke all on function public.assign_insert_household() from public, anon, authenticated;
revoke all on function public.ensure_my_household() from public, anon, authenticated;
drop function if exists public.is_household_member(uuid);

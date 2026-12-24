-- Shared family shopping list and stock thresholds.
-- Run after family_notifications.sql and family_security_hardening.sql.

alter table public.shopping_list
  add column if not exists household_id uuid references public.households(id) on delete cascade;
alter table public.stock_thresholds
  add column if not exists household_id uuid references public.households(id) on delete cascade;

update public.shopping_list sl
set household_id = hm.household_id
from public.household_members hm
where hm.user_id = sl.user_id and sl.household_id is null;

update public.stock_thresholds st
set household_id = hm.household_id
from public.household_members hm
where hm.user_id = st.user_id and st.household_id is null;

-- Consolidate duplicate personal entries into one household entry.
with ranked as (
  select id,
    row_number() over (partition by household_id, product_key order by created_at, id) as rn,
    sum(amount) over (partition by household_id, product_key) as total_amount,
    bool_and(checked) over (partition by household_id, product_key) as all_checked,
    bool_or(source = 'manual') over (partition by household_id, product_key) as has_manual,
    min(created_at) over (partition by household_id, product_key) as first_created,
    max(updated_at) over (partition by household_id, product_key) as last_updated
  from public.shopping_list
  where household_id is not null
)
update public.shopping_list sl
set amount = least(999, ranked.total_amount)::integer,
    checked = ranked.all_checked,
    source = case when ranked.has_manual then 'manual' else 'automatic' end,
    created_at = ranked.first_created,
    updated_at = ranked.last_updated
from ranked
where sl.id = ranked.id and ranked.rn = 1;

with ranked as (
  select id,
    row_number() over (partition by household_id, product_key order by created_at, id) as rn
  from public.shopping_list
  where household_id is not null
)
delete from public.shopping_list sl
using ranked
where sl.id = ranked.id and ranked.rn > 1;

with ranked as (
  select ctid,
    row_number() over (partition by household_id, product_key order by created_at, user_id) as rn,
    max(min_amount) over (partition by household_id, product_key) as shared_min_amount
  from public.stock_thresholds
  where household_id is not null
)
update public.stock_thresholds st
set min_amount = ranked.shared_min_amount
from ranked
where st.ctid = ranked.ctid and ranked.rn = 1;

with ranked as (
  select ctid,
    row_number() over (partition by household_id, product_key order by created_at, user_id) as rn
  from public.stock_thresholds
  where household_id is not null
)
delete from public.stock_thresholds st
using ranked
where st.ctid = ranked.ctid and ranked.rn > 1;

create unique index if not exists shopping_list_household_product_uidx
  on public.shopping_list(household_id, product_key);
create unique index if not exists stock_thresholds_household_product_uidx
  on public.stock_thresholds(household_id, product_key);

drop policy if exists shopping_list_select_own on public.shopping_list;
drop policy if exists shopping_list_insert_own on public.shopping_list;
drop policy if exists shopping_list_update_own on public.shopping_list;
drop policy if exists shopping_list_delete_own on public.shopping_list;
create policy shopping_list_select_household on public.shopping_list
  for select to authenticated
  using (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  );
create policy shopping_list_insert_household on public.shopping_list
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (household_id is null or private.is_household_member(household_id))
  );
create policy shopping_list_update_household on public.shopping_list
  for update to authenticated
  using (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  )
  with check (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  );
create policy shopping_list_delete_household on public.shopping_list
  for delete to authenticated
  using (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  );

drop policy if exists stock_thresholds_select_own on public.stock_thresholds;
drop policy if exists stock_thresholds_insert_own on public.stock_thresholds;
drop policy if exists stock_thresholds_update_own on public.stock_thresholds;
drop policy if exists stock_thresholds_delete_own on public.stock_thresholds;
create policy stock_thresholds_select_household on public.stock_thresholds
  for select to authenticated
  using (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  );
create policy stock_thresholds_insert_household on public.stock_thresholds
  for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (household_id is null or private.is_household_member(household_id))
  );
create policy stock_thresholds_update_household on public.stock_thresholds
  for update to authenticated
  using (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  )
  with check (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  );
create policy stock_thresholds_delete_household on public.stock_thresholds
  for delete to authenticated
  using (
    (household_id is not null and private.is_household_member(household_id))
    or (household_id is null and user_id = (select auth.uid()))
  );

grant select, insert, update, delete on public.shopping_list, public.stock_thresholds to authenticated;

create or replace function public.join_household(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  old_hid uuid;
  target_hid uuid;
  invite_row public.household_invites%rowtype;
begin
  if uid is null then raise exception 'Anmeldung erforderlich'; end if;
  old_hid := public.ensure_my_household();

  select * into invite_row
  from public.household_invites
  where code = upper(trim(p_code)) and expires_at > now() and uses < max_uses
  for update;
  if not found then raise exception 'Einladungscode ungültig oder abgelaufen'; end if;

  target_hid := invite_row.household_id;
  if target_hid = old_hid then raise exception 'Du bist bereits Mitglied dieses Haushalts'; end if;

  delete from public.household_members where user_id = uid;
  insert into public.household_members(household_id, user_id, role)
  values (target_hid, uid, 'member');

  update public.items set family_id = target_hid where user_id = uid;
  update public.storage_locations set family_id = target_hid where user_id = uid;

  with moved as (
    delete from public.shopping_list
    where user_id = uid and household_id = old_hid
    returning user_id, product_key, product_name, amount, checked, source, created_at, updated_at
  )
  insert into public.shopping_list(user_id, household_id, product_key, product_name, amount, checked, source, created_at, updated_at)
  select user_id, target_hid, product_key, product_name, amount, checked, source, created_at, updated_at
  from moved
  on conflict (household_id, product_key) do update
    set amount = least(999, public.shopping_list.amount + excluded.amount),
        checked = public.shopping_list.checked and excluded.checked,
        source = case
          when public.shopping_list.source = 'manual' or excluded.source = 'manual' then 'manual'
          else 'automatic'
        end,
        updated_at = greatest(public.shopping_list.updated_at, excluded.updated_at);

  with moved as (
    delete from public.stock_thresholds
    where user_id = uid and household_id = old_hid
    returning user_id, product_key, product_name, category, min_amount, created_at
  )
  insert into public.stock_thresholds(user_id, household_id, product_key, product_name, category, min_amount, created_at)
  select user_id, target_hid, product_key, product_name, category, min_amount, created_at
  from moved
  on conflict (household_id, product_key) do update
    set min_amount = greatest(public.stock_thresholds.min_amount, excluded.min_amount),
        product_name = excluded.product_name,
        category = excluded.category;

  update public.household_invites set uses = uses + 1 where code = invite_row.code;
  return target_hid;
end;
$$;

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shopping_list'
  ) then
    alter publication supabase_realtime add table public.shopping_list;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'stock_thresholds'
  ) then
    alter publication supabase_realtime add table public.stock_thresholds;
  end if;
end $$;


-- Rejoin-safe household transfer: preserve a member's earlier shared entry
-- if the same account later rejoins that household.
create or replace function public.join_household(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  old_hid uuid;
  target_hid uuid;
  invite_row public.household_invites%rowtype;
begin
  if uid is null then raise exception 'Anmeldung erforderlich'; end if;
  old_hid := public.ensure_my_household();
  select * into invite_row
  from public.household_invites
  where code = upper(trim(p_code)) and expires_at > now() and uses < max_uses
  for update;
  if not found then raise exception 'Einladungscode ungültig oder abgelaufen'; end if;
  target_hid := invite_row.household_id;
  if target_hid = old_hid then raise exception 'Du bist bereits Mitglied dieses Haushalts'; end if;

  delete from public.household_members where user_id = uid;
  insert into public.household_members(household_id, user_id, role)
  values (target_hid, uid, 'member');
  update public.items set family_id = target_hid where user_id = uid;
  update public.storage_locations set family_id = target_hid where user_id = uid;

  update public.shopping_list source_row
  set amount = least(999, source_row.amount + target_row.amount),
      checked = source_row.checked and target_row.checked,
      source = case when source_row.source = 'manual' or target_row.source = 'manual' then 'manual' else 'automatic' end,
      updated_at = greatest(source_row.updated_at, target_row.updated_at)
  from public.shopping_list target_row
  where source_row.user_id = uid and source_row.household_id = old_hid
    and target_row.user_id = uid and target_row.household_id = target_hid
    and target_row.product_key = source_row.product_key;

  delete from public.shopping_list target_row
  using public.shopping_list source_row
  where source_row.user_id = uid and source_row.household_id = old_hid
    and target_row.user_id = uid and target_row.household_id = target_hid
    and target_row.product_key = source_row.product_key;

  update public.stock_thresholds source_row
  set min_amount = greatest(source_row.min_amount, target_row.min_amount)
  from public.stock_thresholds target_row
  where source_row.user_id = uid and source_row.household_id = old_hid
    and target_row.user_id = uid and target_row.household_id = target_hid
    and target_row.product_key = source_row.product_key;

  delete from public.stock_thresholds target_row
  using public.stock_thresholds source_row
  where source_row.user_id = uid and source_row.household_id = old_hid
    and target_row.user_id = uid and target_row.household_id = target_hid
    and target_row.product_key = source_row.product_key;

  with moved as (
    delete from public.shopping_list
    where user_id = uid and household_id = old_hid
    returning user_id, product_key, product_name, amount, checked, source, created_at, updated_at
  )
  insert into public.shopping_list(user_id, household_id, product_key, product_name, amount, checked, source, created_at, updated_at)
  select user_id, target_hid, product_key, product_name, amount, checked, source, created_at, updated_at
  from moved
  on conflict (household_id, product_key) do update
    set amount = least(999, public.shopping_list.amount + excluded.amount),
        checked = public.shopping_list.checked and excluded.checked,
        source = case when public.shopping_list.source = 'manual' or excluded.source = 'manual' then 'manual' else 'automatic' end,
        updated_at = greatest(public.shopping_list.updated_at, excluded.updated_at);

  with moved as (
    delete from public.stock_thresholds
    where user_id = uid and household_id = old_hid
    returning user_id, product_key, product_name, category, min_amount, created_at
  )
  insert into public.stock_thresholds(user_id, household_id, product_key, product_name, category, min_amount, created_at)
  select user_id, target_hid, product_key, product_name, category, min_amount, created_at
  from moved
  on conflict (household_id, product_key) do update
    set min_amount = greatest(public.stock_thresholds.min_amount, excluded.min_amount),
        product_name = excluded.product_name,
        category = excluded.category;

  update public.household_invites set uses = uses + 1 where code = invite_row.code;
  return target_hid;
end;
$$;


-- Preserve the old household list when a member leaves. Rows created by the
-- departing member are reassigned to a remaining member; if no one remains,
-- they follow the departing user into the new private household.
create or replace function public.leave_household()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  old_hid uuid;
  new_hid uuid;
  successor uuid;
begin
  if uid is null then raise exception 'Anmeldung erforderlich'; end if;
  old_hid := public.ensure_my_household();

  select user_id into successor
  from public.household_members
  where household_id = old_hid and user_id <> uid
  order by created_at
  limit 1;

  if exists (
    select 1 from public.household_members
    where household_id = old_hid and user_id = uid and role = 'owner'
  ) and successor is not null then
    update public.household_members set role = 'owner'
    where household_id = old_hid and user_id = successor;
  end if;

  insert into public.households(name, created_by)
  values ('Mein Haushalt', uid)
  returning id into new_hid;

  if successor is not null then
    update public.shopping_list
    set user_id = successor
    where user_id = uid and household_id = old_hid;
    update public.stock_thresholds
    set user_id = successor
    where user_id = uid and household_id = old_hid;
  else
    update public.shopping_list
    set household_id = new_hid
    where user_id = uid and household_id = old_hid;
    update public.stock_thresholds
    set household_id = new_hid
    where user_id = uid and household_id = old_hid;
  end if;

  delete from public.household_members where household_id = old_hid and user_id = uid;
  insert into public.household_members(household_id, user_id, role)
  values (new_hid, uid, 'owner');

  update public.items set family_id = new_hid where user_id = uid;
  update public.storage_locations set family_id = new_hid where user_id = uid;
  return new_hid;
end;
$$;

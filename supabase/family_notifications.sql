-- Shelf Control: Familienmodus und Push-Erinnerungen
-- Bestehende Einzelkonten bleiben erhalten und werden zu eigenen Haushalten.

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Mein Haushalt' check (char_length(name) between 1 and 80),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner','member')),
  created_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id)
);

create table if not exists public.household_invites (
  code text primary key,
  household_id uuid not null references public.households(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  expires_at timestamptz not null,
  max_uses integer not null default 5 check (max_uses between 1 and 20),
  uses integer not null default 0 check (uses >= 0),
  created_at timestamptz not null default now()
);

alter table public.items add column if not exists family_id uuid references public.households(id) on delete cascade;
alter table public.storage_locations add column if not exists family_id uuid references public.households(id) on delete cascade;

create index if not exists items_family_best_before_idx on public.items(family_id, best_before);
create index if not exists storage_locations_family_idx on public.storage_locations(family_id);

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_invites enable row level security;

create or replace function public.is_household_member(p_household_id uuid)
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

revoke all on function public.is_household_member(uuid) from public, anon;
grant execute on function public.is_household_member(uuid) to authenticated;

-- Für jedes bisherige Konto einen persönlichen Haushalt anlegen und vorhandene
-- Daten dorthin übernehmen. Dadurch wird kein bestehender Bestand zusammengelegt.
do $$
declare u record; new_household uuid;
begin
  for u in select id from auth.users loop
    if not exists (select 1 from public.household_members where user_id = u.id) then
      insert into public.households(name, created_by)
      values ('Mein Haushalt', u.id) returning id into new_household;
      insert into public.household_members(household_id, user_id, role)
      values (new_household, u.id, 'owner');
      update public.items set family_id = new_household where user_id = u.id and family_id is null;
      update public.storage_locations set family_id = new_household where user_id = u.id and family_id is null;
    end if;
  end loop;
end $$;

create or replace function public.ensure_my_household()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := (select auth.uid()); hid uuid;
begin
  if uid is null then raise exception 'Anmeldung erforderlich'; end if;
  select household_id into hid from public.household_members where user_id = uid;
  if hid is null then
    insert into public.households(name, created_by) values ('Mein Haushalt', uid) returning id into hid;
    insert into public.household_members(household_id, user_id, role) values (hid, uid, 'owner');
  end if;
  update public.items set family_id = hid where user_id = uid and family_id is null;
  update public.storage_locations set family_id = hid where user_id = uid and family_id is null;
  return hid;
end;
$$;

create or replace function public.assign_insert_household()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare hid uuid;
begin
  if new.user_id is distinct from (select auth.uid()) then
    raise exception 'user_id muss dem angemeldeten Konto entsprechen';
  end if;
  select household_id into hid from public.household_members where user_id = (select auth.uid());
  if hid is null then raise exception 'Haushalt wurde noch nicht eingerichtet'; end if;
  new.family_id := hid;
  return new;
end;
$$;

drop trigger if exists items_assign_household on public.items;
create trigger items_assign_household before insert on public.items
for each row execute function public.assign_insert_household();

drop trigger if exists storage_locations_assign_household on public.storage_locations;
create trigger storage_locations_assign_household before insert on public.storage_locations
for each row execute function public.assign_insert_household();

create or replace function public.get_my_household()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare hid uuid; hname text; hrole text; members integer;
begin
  hid := public.ensure_my_household();
  select h.name, hm.role into hname, hrole
  from public.households h join public.household_members hm on hm.household_id = h.id
  where h.id = hid and hm.user_id = (select auth.uid());
  select count(*) into members from public.household_members where household_id = hid;
  return jsonb_build_object('id', hid, 'name', hname, 'role', hrole, 'memberCount', members);
end;
$$;

create or replace function public.create_household_invite()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare hid uuid; invite_code text;
begin
  hid := public.ensure_my_household();
  invite_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
  insert into public.household_invites(code, household_id, created_by, expires_at, max_uses)
  values (invite_code, hid, (select auth.uid()), now() + interval '7 days', 5);
  return invite_code;
end;
$$;

create or replace function public.join_household(p_code text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := (select auth.uid()); old_hid uuid; target_hid uuid; invite_row public.household_invites%rowtype;
begin
  if uid is null then raise exception 'Anmeldung erforderlich'; end if;
  old_hid := public.ensure_my_household();
  select * into invite_row from public.household_invites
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
  update public.household_invites set uses = uses + 1 where code = invite_row.code;
  return target_hid;
end;
$$;

create or replace function public.leave_household()
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := (select auth.uid()); old_hid uuid; new_hid uuid; successor uuid;
begin
  if uid is null then raise exception 'Anmeldung erforderlich'; end if;
  old_hid := public.ensure_my_household();
  select user_id into successor from public.household_members
    where household_id = old_hid and user_id <> uid order by created_at limit 1;
  if exists (select 1 from public.household_members where household_id = old_hid and user_id = uid and role = 'owner')
     and successor is not null then
    update public.household_members set role = 'owner'
    where household_id = old_hid and user_id = successor;
  end if;
  insert into public.households(name, created_by) values ('Mein Haushalt', uid) returning id into new_hid;
  delete from public.household_members where household_id = old_hid and user_id = uid;
  insert into public.household_members(household_id, user_id, role) values (new_hid, uid, 'owner');
  update public.items set family_id = new_hid where user_id = uid;
  update public.storage_locations set family_id = new_hid where user_id = uid;
  return new_hid;
end;
$$;

revoke all on function public.ensure_my_household() from public, anon;
revoke all on function public.get_my_household() from public, anon;
revoke all on function public.create_household_invite() from public, anon;
revoke all on function public.join_household(text) from public, anon;
revoke all on function public.leave_household() from public, anon;
grant execute on function public.ensure_my_household() to authenticated;
grant execute on function public.get_my_household() to authenticated;
grant execute on function public.create_household_invite() to authenticated;
grant execute on function public.join_household(text) to authenticated;
grant execute on function public.leave_household() to authenticated;

drop policy if exists items_select_own on public.items;
drop policy if exists items_insert_own on public.items;
drop policy if exists items_update_own on public.items;
drop policy if exists items_delete_own on public.items;
create policy items_select_household on public.items for select to authenticated
  using (public.is_household_member(family_id));
create policy items_insert_household on public.items for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_household_member(family_id));
create policy items_update_household on public.items for update to authenticated
  using (public.is_household_member(family_id))
  with check (public.is_household_member(family_id));
create policy items_delete_household on public.items for delete to authenticated
  using (public.is_household_member(family_id));

drop policy if exists storage_locations_select_own on public.storage_locations;
drop policy if exists storage_locations_insert_own on public.storage_locations;
drop policy if exists storage_locations_update_own on public.storage_locations;
drop policy if exists storage_locations_delete_own on public.storage_locations;
create policy storage_locations_select_household on public.storage_locations for select to authenticated
  using (public.is_household_member(family_id));
create policy storage_locations_insert_household on public.storage_locations for insert to authenticated
  with check (user_id = (select auth.uid()) and public.is_household_member(family_id));
create policy storage_locations_update_household on public.storage_locations for update to authenticated
  using (public.is_household_member(family_id))
  with check (public.is_household_member(family_id));
create policy storage_locations_delete_household on public.storage_locations for delete to authenticated
  using (public.is_household_member(family_id));

create policy households_select_member on public.households for select to authenticated
  using (public.is_household_member(id));
create policy household_members_select_member on public.household_members for select to authenticated
  using (public.is_household_member(household_id));
grant select on public.households, public.household_members to authenticated;

-- Push-Abonnements und individuelle Erinnerungszeiten.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth_key text not null,
  created_at timestamptz not null default now(),
  unique(user_id, endpoint)
);
create table if not exists public.push_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  enabled boolean not null default false,
  days_before integer[] not null default array[1,3,7],
  updated_at timestamptz not null default now(),
  constraint push_days_valid check (
    cardinality(days_before) between 1 and 7
    and days_before <@ array[1,2,3,4,5,6,7,14,30]
  )
);
create table if not exists public.push_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null references public.items(id) on delete cascade,
  best_before date not null,
  days_before integer not null,
  sent_at timestamptz not null default now(),
  unique(user_id, item_id, best_before, days_before)
);
alter table public.push_subscriptions enable row level security;
alter table public.push_preferences enable row level security;
alter table public.push_deliveries enable row level security;
create policy push_subscriptions_own on public.push_subscriptions for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy push_preferences_own on public.push_preferences for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
grant select, insert, update, delete on public.push_subscriptions, public.push_preferences to authenticated;
-- push_deliveries is server-only; no client grants or policies.

create index if not exists household_members_user_idx on public.household_members(user_id);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions(user_id);
create index if not exists push_deliveries_due_idx on public.push_deliveries(user_id, best_before);


-- Push delivery muss pro Gerät protokolliert werden, damit jedes angemeldete
-- Gerät eines Familienmitglieds dieselbe Erinnerung erhalten kann.
alter table public.push_deliveries
  add column if not exists subscription_id uuid references public.push_subscriptions(id) on delete cascade;
alter table public.push_deliveries
  drop constraint if exists push_deliveries_user_id_item_id_best_before_days_before_key;
create unique index if not exists push_deliveries_subscription_item_day_uidx
  on public.push_deliveries(subscription_id, item_id, best_before, days_before);

-- Artikel und Lagerorte werden für die Live-Synchronisierung veröffentlicht.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'items') then
    alter publication supabase_realtime add table public.items;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'storage_locations') then
    alter publication supabase_realtime add table public.storage_locations;
  end if;
end $$;

-- Die folgenden beiden Vault-Secrets werden separat und niemals im Git-Repository
-- angelegt: shelf_control_vapid_private_key und shelf_control_push_cron_secret.
-- Danach den täglichen Cron-Aufruf aktivieren (07:00 UTC).
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from cron.job where jobname = 'shelf-control-expiry-push') then
    perform cron.schedule(
      'shelf-control-expiry-push',
      '0 7 * * *',
      $job$
        select net.http_post(
          url := 'https://zadkymjlwukwpxowduyz.supabase.co/functions/v1/send-expiry-notifications',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'apikey', 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InphZGt5bWpsd3Vrd3B4b3dkdXl6Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTczMjIyNzQsImV4cCI6MjExMjg5ODI3NH0.pZ6TTVxCvjpKS0N07M02JHehVRDLUfo0TZtk9Zsz2rQ',
            'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'shelf_control_push_cron_secret')
          ),
          body := '{}'::jsonb
        );
      $job$
    );
  end if;
end $$;


-- Nur die Edge Function mit service_role darf die geheimen Push-Schlüssel lesen.
create or replace function public.get_push_secrets()
returns jsonb
language sql
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'vapid_private_key',
      (select decrypted_secret from vault.decrypted_secrets where name = 'shelf_control_vapid_private_key'),
    'cron_secret_hash',
      encode(extensions.digest(
        (select decrypted_secret from vault.decrypted_secrets where name = 'shelf_control_push_cron_secret'),
        'sha256'
      ), 'hex')
  );
$$;
revoke all on function public.get_push_secrets() from public, anon, authenticated;
grant execute on function public.get_push_secrets() to service_role;

-- Edge Function nutzt service_role für den täglichen Versand. Explizite Rechte
-- sind nötig, weil die Projekt-Standardrechte für diese Tabellen eingeschränkt sind.
grant select on public.items, public.household_members, public.push_preferences, public.push_subscriptions to service_role;
grant select, insert, delete on public.push_deliveries to service_role;
grant delete on public.push_subscriptions to service_role;

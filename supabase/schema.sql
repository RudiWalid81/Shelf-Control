-- Shelf Control – Datenbank-Schema für Supabase
-- Im Supabase-Dashboard unter "SQL Editor" einfügen und einmal ausführen.

-- 1) Artikel im Lager ---------------------------------------------------------
create table if not exists public.items (
    id          uuid primary key default gen_random_uuid(),
    user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
    name        text not null check (char_length(name) between 1 and 200),
    category    text not null default 'Sonstiges',
    amount      integer not null default 1 check (amount >= 1),
    place       text not null default '',
    best_before date not null,
    barcode     text not null default '',
    created_at  timestamptz not null default now()
);

create index if not exists items_user_best_before_idx on public.items (user_id, best_before);

-- 2) Gemerkte Produkte (EAN -> Name/Kategorie) ---------------------------------
create table if not exists public.products (
    user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
    barcode      text not null,
    product_name text not null default '',
    brands       text not null default '',
    categories   text not null default '',
    quantity     text not null default '',
    primary key (user_id, barcode)
);

-- 3) Zugriffsschutz: jede Person sieht und ändert nur ihre eigenen Zeilen ----------
alter table public.items    enable row level security;
alter table public.products enable row level security;

drop policy if exists items_select_own on public.items;
drop policy if exists items_insert_own on public.items;
drop policy if exists items_update_own on public.items;
drop policy if exists items_delete_own on public.items;

create policy items_select_own on public.items for select to authenticated
    using (user_id = (select auth.uid()));
create policy items_insert_own on public.items for insert to authenticated
    with check (user_id = (select auth.uid()));
create policy items_update_own on public.items for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy items_delete_own on public.items for delete to authenticated
    using (user_id = (select auth.uid()));

drop policy if exists products_select_own on public.products;
drop policy if exists products_insert_own on public.products;
drop policy if exists products_update_own on public.products;
drop policy if exists products_delete_own on public.products;

create policy products_select_own on public.products for select to authenticated
    using (user_id = (select auth.uid()));
create policy products_insert_own on public.products for insert to authenticated
    with check (user_id = (select auth.uid()));
create policy products_update_own on public.products for update to authenticated
    using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy products_delete_own on public.products for delete to authenticated
    using (user_id = (select auth.uid()));

-- 4) Konto selbst löschen (DSGVO: Recht auf Löschung) ----------------------------
-- Löscht den Login; alle Artikel und Produkte werden per "on delete cascade" mitgelöscht.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    delete from auth.users where id = (select auth.uid());
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

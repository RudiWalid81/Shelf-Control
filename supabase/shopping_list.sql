-- Shelf Control: Einkaufsliste und automatische Mindestbestände
-- Einmal im Supabase SQL Editor ausführen.

create table if not exists public.stock_thresholds (
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    product_key text not null,
    product_name text not null check (char_length(product_name) between 1 and 200),
    category text not null default 'Sonstiges',
    min_amount integer not null check (min_amount between 1 and 999),
    created_at timestamptz not null default now(),
    primary key (user_id, product_key)
);

create table if not exists public.shopping_list (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
    product_key text not null,
    product_name text not null check (char_length(product_name) between 1 and 200),
    amount integer not null default 1 check (amount between 1 and 999),
    checked boolean not null default false,
    source text not null default 'manual' check (source in ('manual', 'automatic')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (user_id, product_key)
);

create index if not exists shopping_list_user_created_idx on public.shopping_list(user_id, created_at);
alter table public.stock_thresholds enable row level security;
alter table public.shopping_list enable row level security;

drop policy if exists stock_thresholds_select_own on public.stock_thresholds;
drop policy if exists stock_thresholds_insert_own on public.stock_thresholds;
drop policy if exists stock_thresholds_update_own on public.stock_thresholds;
drop policy if exists stock_thresholds_delete_own on public.stock_thresholds;
create policy stock_thresholds_select_own on public.stock_thresholds for select to authenticated using (user_id = (select auth.uid()));
create policy stock_thresholds_insert_own on public.stock_thresholds for insert to authenticated with check (user_id = (select auth.uid()));
create policy stock_thresholds_update_own on public.stock_thresholds for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy stock_thresholds_delete_own on public.stock_thresholds for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists shopping_list_select_own on public.shopping_list;
drop policy if exists shopping_list_insert_own on public.shopping_list;
drop policy if exists shopping_list_update_own on public.shopping_list;
drop policy if exists shopping_list_delete_own on public.shopping_list;
create policy shopping_list_select_own on public.shopping_list for select to authenticated using (user_id = (select auth.uid()));
create policy shopping_list_insert_own on public.shopping_list for insert to authenticated with check (user_id = (select auth.uid()));
create policy shopping_list_update_own on public.shopping_list for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy shopping_list_delete_own on public.shopping_list for delete to authenticated using (user_id = (select auth.uid()));

grant select, insert, update, delete on public.stock_thresholds to authenticated;
grant select, insert, update, delete on public.shopping_list to authenticated;

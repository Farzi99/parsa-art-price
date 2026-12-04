begin;
create table if not exists public.price_books (
  owner_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  revision integer not null check (revision > 0),
  book jsonb not null
);
alter table public.price_books enable row level security;
revoke all on public.price_books from public, anon, authenticated;
grant select,insert,update on public.price_books to authenticated;
drop policy if exists own_price_book on public.price_books;
create policy own_price_book on public.price_books to authenticated
using ((select auth.uid()) = owner_id) with check ((select auth.uid()) = owner_id);
commit;

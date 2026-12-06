begin;
create table public.telegram_price_access (
 owner_id uuid primary key references auth.users(id) on delete cascade,
 chat_id bigint unique,
 pair_code uuid unique,
 pair_until timestamptz,
 draft jsonb,
 last_message bigint not null default 0
);
alter table public.telegram_price_access enable row level security;
revoke all on public.telegram_price_access from public, anon, authenticated;
grant select,insert,update on public.telegram_price_access to service_role;

create function public.confirm_telegram_price(p_chat bigint, p_message bigint, p_book jsonb, p_revision integer)
returns text language plpgsql set search_path = '' as $$
declare access_row public.telegram_price_access;
begin
 select * into access_row from public.telegram_price_access where chat_id=p_chat for update;
 if not found or access_row.draft is null or access_row.last_message<>p_message then return 'stale'; end if;
 if p_revision=0 then
   insert into public.price_books(owner_id,revision,book) values(access_row.owner_id,1,p_book) on conflict do nothing;
 else
   update public.price_books set book=p_book, revision=revision+1 where owner_id=access_row.owner_id and revision=p_revision;
 end if;
 if not found then return 'conflict'; end if;
 update public.telegram_price_access set draft=null where chat_id=p_chat;
 return 'saved';
end $$;
revoke all on function public.confirm_telegram_price(bigint,bigint,jsonb,integer) from public,anon,authenticated;
grant execute on function public.confirm_telegram_price(bigint,bigint,jsonb,integer) to service_role;
commit;
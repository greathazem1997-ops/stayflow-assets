-- Hostavation Guest Saved Homes (Phase 2)
create table if not exists public.guest_saved_homes (
  id uuid primary key default gen_random_uuid(),
  guest_user_id uuid not null references auth.users(id) on delete cascade,
  listing_id uuid not null references public.marketplace_listings(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint guest_saved_homes_guest_listing_unique unique (guest_user_id, listing_id)
);
create index if not exists guest_saved_homes_guest_created_idx
  on public.guest_saved_homes (guest_user_id, created_at desc);
alter table public.guest_saved_homes enable row level security;
revoke all on table public.guest_saved_homes from anon, authenticated;
grant select, insert, delete on table public.guest_saved_homes to authenticated;
drop policy if exists guest_saved_homes_select_own on public.guest_saved_homes;
create policy guest_saved_homes_select_own on public.guest_saved_homes
for select to authenticated using (
  guest_user_id = (select auth.uid())
  and exists (select 1 from public.account_signup_requests s
    where s.user_id = (select auth.uid()) and s.account_type = 'guest' and s.status = 'registered')
);
drop policy if exists guest_saved_homes_insert_own on public.guest_saved_homes;
create policy guest_saved_homes_insert_own on public.guest_saved_homes
for insert to authenticated with check (
  guest_user_id = (select auth.uid())
  and exists (select 1 from public.account_signup_requests s
    where s.user_id = (select auth.uid()) and s.account_type = 'guest' and s.status = 'registered')
  and exists (select 1 from public.marketplace_listings l
    where l.id = listing_id and l.publication_status = 'published')
);
drop policy if exists guest_saved_homes_delete_own on public.guest_saved_homes;
create policy guest_saved_homes_delete_own on public.guest_saved_homes
for delete to authenticated using (
  guest_user_id = (select auth.uid())
  and exists (select 1 from public.account_signup_requests s
    where s.user_id = (select auth.uid()) and s.account_type = 'guest' and s.status = 'registered')
);
-- Hostavation Marketplace Mutual Reviews
-- Applied to Production on 2026-12-27.
-- Reviews are independently submitted by each booking party.
-- Visibility: both sides submit => immediate; otherwise checkout + 14 days.

create table public.marketplace_reviews (
  id uuid primary key default gen_random_uuid(),
  booking_id uuid not null references public.booking_core(id) on delete restrict,
  listing_id uuid not null references public.marketplace_listings(id) on delete restrict,
  reviewer_user_id uuid not null references auth.users(id) on delete restrict,
  reviewee_user_id uuid not null references auth.users(id) on delete restrict,
  reviewer_role text not null check (reviewer_role in ('guest','host')),
  rating smallint not null check (rating between 1 and 5),
  comment text check (comment is null or char_length(comment) <= 2000),
  moderation_status text not null default 'visible' check (moderation_status in ('visible','hidden','removed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  constraint marketplace_reviews_one_per_side unique (booking_id, reviewer_user_id),
  constraint marketplace_reviews_distinct_parties check (reviewer_user_id <> reviewee_user_id)
);
create index marketplace_reviews_listing_visible_idx on public.marketplace_reviews (listing_id, created_at desc) where moderation_status = 'visible';
create index marketplace_reviews_reviewee_visible_idx on public.marketplace_reviews (reviewee_user_id, created_at desc) where moderation_status = 'visible';
alter table public.marketplace_reviews enable row level security;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create or replace function private.marketplace_reviews_set_release()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_checkout date;
begin
  if (select auth.uid()) is null or (select auth.uid()) <> new.reviewer_user_id then
    raise exception 'Authenticated reviewer mismatch' using errcode = '42501';
  end if;
  select b.check_out into v_checkout from public.booking_core b where b.id = new.booking_id;
  if v_checkout is null then raise exception 'Booking not found' using errcode = '23503'; end if;
  if exists (select 1 from public.marketplace_reviews r where r.booking_id = new.booking_id and r.reviewer_user_id <> new.reviewer_user_id) then
    update public.marketplace_reviews set published_at = pg_catalog.now(), updated_at = pg_catalog.now() where booking_id = new.booking_id;
    new.published_at := pg_catalog.now();
  else
    new.published_at := (v_checkout::timestamptz + interval '14 days');
  end if;
  return new;
end;
$function$;
revoke all on function private.marketplace_reviews_set_release() from public, anon, authenticated;
create trigger marketplace_reviews_set_release before insert on public.marketplace_reviews for each row execute function private.marketplace_reviews_set_release();

create policy marketplace_reviews_insert_eligible_participant on public.marketplace_reviews for insert to authenticated
with check (
  reviewer_user_id = (select auth.uid()) and moderation_status = 'visible'
  and exists (
    select 1 from public.booking_core b
    where b.id = marketplace_reviews.booking_id and b.listing_id = marketplace_reviews.listing_id
      and b.booking_status in ('completed','confirmed','checked_in') and b.check_out <= current_date
      and (
        (marketplace_reviews.reviewer_role = 'guest' and b.guest_user_id = (select auth.uid())
          and b.host_user_id = marketplace_reviews.reviewee_user_id
          and exists (select 1 from public.account_signup_requests s where s.user_id = (select auth.uid()) and s.account_type = 'guest' and s.status = 'registered'))
        or
        (marketplace_reviews.reviewer_role = 'host' and b.host_user_id = (select auth.uid())
          and b.guest_user_id = marketplace_reviews.reviewee_user_id
          and exists (select 1 from public.account_signup_requests s where s.user_id = b.guest_user_id and s.account_type = 'guest' and s.status = 'registered'))
      )
  )
);
create policy marketplace_reviews_select_released_or_own on public.marketplace_reviews for select to authenticated
using (moderation_status = 'visible' and (reviewer_user_id = (select auth.uid()) or (published_at is not null and published_at <= (select now()))));
grant select, insert on public.marketplace_reviews to authenticated;
revoke update, delete, truncate, references, trigger on public.marketplace_reviews from anon, authenticated;

create table public.marketplace_review_reports (
  id uuid primary key default gen_random_uuid(),
  review_id uuid not null references public.marketplace_reviews(id) on delete restrict,
  reporter_user_id uuid not null references auth.users(id) on delete restrict,
  reason text not null check (reason in ('spam','abuse','false_information','privacy','other')),
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open','reviewing','resolved','dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  constraint marketplace_review_reports_one_per_user unique (review_id, reporter_user_id)
);
alter table public.marketplace_review_reports enable row level security;
create policy marketplace_review_reports_insert_own on public.marketplace_review_reports for insert to authenticated
with check (reporter_user_id = (select auth.uid()) and exists (select 1 from public.marketplace_reviews r where r.id = marketplace_review_reports.review_id and r.moderation_status = 'visible'));
create policy marketplace_review_reports_select_own on public.marketplace_review_reports for select to authenticated using (reporter_user_id = (select auth.uid()));
grant select, insert on public.marketplace_review_reports to authenticated;
revoke update, delete, truncate, references, trigger on public.marketplace_review_reports from anon, authenticated;

create view public.marketplace_listing_review_summary with (security_invoker = true) as
select r.listing_id, count(*)::integer as review_count, round(avg(r.rating)::numeric,2) as average_rating
from public.marketplace_reviews r
where r.moderation_status = 'visible' and r.published_at is not null and r.published_at <= (select now())
group by r.listing_id;
grant select on public.marketplace_listing_review_summary to authenticated;

comment on table public.marketplace_reviews is 'Mutual guest/host reviews for completed marketplace stays. Reviews become visible to both parties when both submit or 14 days after checkout.';
comment on table public.marketplace_review_reports is 'User-submitted reports for marketplace reviews; moderation changes are reserved for trusted platform administration.';

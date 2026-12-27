-- Hostavation public Marketplace review aggregate, Production migration 2026-12-27.
create table if not exists public.marketplace_listing_review_public_summary (
  listing_id uuid primary key references public.marketplace_listings(id) on delete cascade,
  review_count integer not null default 0 check (review_count >= 0),
  average_rating numeric(4,2),
  updated_at timestamptz not null default now(),
  constraint marketplace_listing_review_public_summary_average_check
    check (average_rating is null or (average_rating >= 1 and average_rating <= 5))
);
alter table public.marketplace_listing_review_public_summary enable row level security;
revoke all on public.marketplace_listing_review_public_summary from public, anon, authenticated;
grant select on public.marketplace_listing_review_public_summary to anon, authenticated;
create policy marketplace_listing_review_public_summary_public_read
  on public.marketplace_listing_review_public_summary for select to anon, authenticated using (true);
create or replace function private.marketplace_reviews_refresh_public_summary()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_listing_id uuid;
begin
  v_listing_id := coalesce(new.listing_id, old.listing_id);
  insert into public.marketplace_listing_review_public_summary
    (listing_id, review_count, average_rating, updated_at)
  select v_listing_id, count(*)::integer, round(avg(r.rating)::numeric, 2), pg_catalog.now()
  from public.marketplace_reviews r
  where r.listing_id = v_listing_id and r.moderation_status = 'visible'
    and r.published_at is not null and r.published_at <= pg_catalog.now()
  having count(*) > 0
  on conflict (listing_id) do update set review_count=excluded.review_count,
    average_rating=excluded.average_rating, updated_at=excluded.updated_at;
  if not found then delete from public.marketplace_listing_review_public_summary where listing_id=v_listing_id; end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$function$;
revoke all on function private.marketplace_reviews_refresh_public_summary() from public, anon, authenticated;
drop trigger if exists marketplace_reviews_refresh_public_summary on public.marketplace_reviews;
create trigger marketplace_reviews_refresh_public_summary
after insert or update of moderation_status, published_at, rating, listing_id or delete
on public.marketplace_reviews for each row execute function private.marketplace_reviews_refresh_public_summary();
insert into public.marketplace_listing_review_public_summary (listing_id,review_count,average_rating,updated_at)
select listing_id,count(*)::integer,round(avg(rating)::numeric,2),pg_catalog.now()
from public.marketplace_reviews
where moderation_status='visible' and published_at is not null and published_at<=pg_catalog.now()
group by listing_id
on conflict (listing_id) do update set review_count=excluded.review_count,
average_rating=excluded.average_rating,updated_at=excluded.updated_at;